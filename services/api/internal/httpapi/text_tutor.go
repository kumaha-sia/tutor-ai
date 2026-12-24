package httpapi

// Gelombang 3 (docs/bmad/20 §6): text tutor + writing feedback via
// the admin-configured text_generation/gemini_text provider. The API
// key lives encrypted in provider_configs (write-only via admin);
// without it these endpoints refuse honestly with 503 — no fake
// replies. Daily budget fence + per-plan daily quotas + AI-processing
// consent are all enforced server-side before any provider call.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

const (
	textCapability  = "text_generation"
	defaultTextBase = "https://generativelanguage.googleapis.com"
	aiConsentKind   = "ai_processing"
	aiPolicyVersion = "ai-processing-v1"
	aiPolicyText    = "Teks percakapan dan tulisanmu dikirim ke provider AI untuk menghasilkan balasan/feedback tutor. Transkrip disimpan terikat akunmu."
	maxTextChars    = 2000
	maxContextMsgs  = 12
)

func textQuotaLimits(premium bool) (messages, writing int) {
	if premium {
		return 300, 100
	}
	return 30, 10
}

type textProviderCfg struct {
	key, model string
	estCost    int64
	apiKey     string
}

// reserveTextBudget picks an eligible provider and reserves the
// per-request cost estimate against today's budget fence, inside tx.
func (s *Server) reserveTextBudget(ctx context.Context, tx pgx.Tx) (*textProviderCfg, error) {
	rows, err := tx.Query(ctx, `SELECT provider_key,enabled,model,
		cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded,
		api_key_ciphertext
		FROM provider_configs WHERE capability=$1 ORDER BY priority,provider_key FOR UPDATE`,
		textCapability)
	if err != nil {
		return nil, err
	}
	type prov struct {
		key, model, onBudget string
		enabled              bool
		cost, budget         int64
		ciphertext           []byte
	}
	var provs []prov
	for rows.Next() {
		var p prov
		if err := rows.Scan(&p.key, &p.enabled, &p.model, &p.cost, &p.budget, &p.onBudget, &p.ciphertext); err != nil {
			rows.Close()
			return nil, err
		}
		provs = append(provs, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	today := s.now().UTC().Truncate(24 * time.Hour)
	budgetBlocked := false
	for _, p := range provs {
		if !p.enabled || p.model == "" || p.budget <= 0 {
			continue
		}
		apiKey := ""
		if p.key == "gemini_text" && s.cfg.GeminiAPIKey != "" {
			apiKey = s.cfg.GeminiAPIKey // dev override, ignored in production
		} else if len(p.ciphertext) > 0 {
			dec, err := s.cfg.DecryptSecret(p.ciphertext)
			if err != nil {
				continue
			}
			apiKey = dec
		}
		if apiKey == "" {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO provider_daily_spend(spend_date,capability,provider_key)
			VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, today, textCapability, p.key); err != nil {
			return nil, err
		}
		var spent, reserved int64
		if err := tx.QueryRow(ctx, `SELECT spent_micro_usd,reserved_micro_usd FROM provider_daily_spend
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3 FOR UPDATE`,
			today, textCapability, p.key).Scan(&spent, &reserved); err != nil {
			return nil, err
		}
		if spent+reserved+p.cost > p.budget {
			budgetBlocked = true
			if p.onBudget == "reject" {
				break
			}
			continue
		}
		if _, err := tx.Exec(ctx, `UPDATE provider_daily_spend
			SET reserved_micro_usd=reserved_micro_usd+$4
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
			today, textCapability, p.key, p.cost); err != nil {
			return nil, err
		}
		return &textProviderCfg{key: p.key, model: p.model, estCost: p.cost, apiKey: apiKey}, nil
	}
	if budgetBlocked {
		return nil, errf(http.StatusServiceUnavailable, "PROVIDER_BUDGET_EXHAUSTED",
			"pagar biaya harian tutor teks tercapai; coba lagi besok, lesson tetap bisa jalan")
	}
	return nil, errf(http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
		"tutor teks belum tersedia (provider belum dikonfigurasi admin: API key text_generation belum dimasukkan)")
}

func (s *Server) settleTextBudget(ctx context.Context, tx pgx.Tx, cfg *textProviderCfg, success bool) error {
	today := s.now().UTC().Truncate(24 * time.Hour)
	spent := int64(0)
	if success {
		spent = cfg.estCost
	}
	_, err := tx.Exec(ctx, `UPDATE provider_daily_spend
		SET spent_micro_usd=spent_micro_usd+$4,
		    reserved_micro_usd=GREATEST(0,reserved_micro_usd-$5)
		WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
		today, textCapability, cfg.key, spent, cfg.estCost)
	return err
}

// checkAIConsentAndQuota enforces consent + daily per-plan quota.
// Returns premium flag for later use.
func (s *Server) checkAIConsentAndQuota(ctx context.Context, tx pgx.Tx, userID, kind string) (bool, error) {
	var granted bool
	err := tx.QueryRow(ctx, `SELECT granted FROM consents WHERE user_id=$1 AND kind=$2
		ORDER BY recorded_at DESC LIMIT 1`, userID, aiConsentKind).Scan(&granted)
	if isNoRows(err) {
		granted = false
	} else if err != nil {
		return false, err
	}
	if !granted {
		return false, &apiErr{http.StatusForbidden, "CONSENT_REQUIRED",
			"consent pemrosesan AI wajib sebelum tutor teks pertama",
			map[string]any{"kind": aiConsentKind, "policyVersion": aiPolicyVersion, "policyText": aiPolicyText}}
	}
	premium, err := s.isPremiumUser(ctx, tx, userID)
	if err != nil {
		return false, err
	}
	msgLimit, writingLimit := textQuotaLimits(premium)
	limit := msgLimit
	if kind == "writing_feedback" {
		limit = writingLimit
	}
	var used int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM ai_usage_events
		WHERE user_id=$1 AND kind=$2 AND created_at >= date_trunc('day', now())`,
		userID, kind).Scan(&used); err != nil {
		return false, err
	}
	if used >= limit {
		reset := s.now().UTC().Truncate(24*time.Hour).AddDate(0, 0, 1)
		return false, &apiErr{http.StatusForbidden, "QUOTA_EXHAUSTED",
			"kuota harian fitur ini habis",
			map[string]any{"feature": kind, "limit": limit, "used": used,
				"resetDate": reset.Format("2006-01-02")}}
	}
	return premium, nil
}

type chatTurn struct {
	Role string // learner | tutor
	Text string
}

// generateText calls Gemini generateContent. Errors are sanitised:
// the API key never appears in errors or logs.
func (s *Server) generateText(ctx context.Context, cfg *textProviderCfg, system string, turns []chatTurn) (string, int64, int64, error) {
	base := s.textBaseURL
	if base == "" {
		base = defaultTextBase
	}
	contents := []map[string]any{}
	for _, t := range turns {
		role := "user"
		if t.Role == "tutor" {
			role = "model"
		}
		contents = append(contents, map[string]any{
			"role": role, "parts": []map[string]any{{"text": t.Text}}})
	}
	body, _ := json.Marshal(map[string]any{
		"systemInstruction": map[string]any{"parts": []map[string]any{{"text": system}}},
		"contents":          contents,
		"generationConfig":  map[string]any{"responseMimeType": "application/json", "temperature": 0.7},
	})
	url := strings.TrimRight(base, "/") + "/v1beta/models/" + cfg.model + ":generateContent"
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return "", 0, 0, ctx.Err()
			case <-time.After(time.Duration(attempt) * 300 * time.Millisecond):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
		if err != nil {
			return "", 0, 0, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-goog-api-key", cfg.apiKey)
		resp, err := s.textHTTP.Do(req)
		if err != nil {
			lastErr = fmt.Errorf("provider teks tidak terjangkau")
			continue
		}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		resp.Body.Close()
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("provider teks error %d", resp.StatusCode)
			continue
		}
		if resp.StatusCode != http.StatusOK {
			return "", 0, 0, fmt.Errorf("provider teks menolak permintaan (%d)", resp.StatusCode)
		}
		var parsed struct {
			Candidates []struct {
				Content struct {
					Parts []struct {
						Text string `json:"text"`
					} `json:"parts"`
				} `json:"content"`
			} `json:"candidates"`
			UsageMetadata struct {
				PromptTokenCount     int64 `json:"promptTokenCount"`
				CandidatesTokenCount int64 `json:"candidatesTokenCount"`
			} `json:"usageMetadata"`
		}
		if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Candidates) == 0 {
			return "", 0, 0, fmt.Errorf("respons provider teks tidak valid")
		}
		var sb strings.Builder
		for _, part := range parsed.Candidates[0].Content.Parts {
			sb.WriteString(part.Text)
		}
		if strings.TrimSpace(sb.String()) == "" {
			return "", 0, 0, fmt.Errorf("respons provider teks kosong")
		}
		return sb.String(), parsed.UsageMetadata.PromptTokenCount,
			parsed.UsageMetadata.CandidatesTokenCount, nil
	}
	return "", 0, 0, lastErr
}

// generateJSON asks the model for JSON, validates it server-side, and
// does exactly one repair retry before failing honestly with 502.
func (s *Server) generateJSON(ctx context.Context, cfg *textProviderCfg, system string,
	turns []chatTurn, validate func([]byte) error) ([]byte, int64, int64, error) {
	raw, inTok, outTok, err := s.generateText(ctx, cfg, system, turns)
	if err != nil {
		return nil, 0, 0, errf(http.StatusBadGateway, "PROVIDER_ERROR", err.Error())
	}
	if err := validate([]byte(raw)); err == nil {
		return []byte(raw), inTok, outTok, nil
	}
	repair := append(append([]chatTurn{}, turns...),
		chatTurn{Role: "tutor", Text: raw},
		chatTurn{Role: "learner", Text: "That was not valid JSON in the required shape. Reply again with ONLY the valid JSON object, no markdown fences."})
	raw2, in2, out2, err := s.generateText(ctx, cfg, system, repair)
	if err != nil {
		return nil, 0, 0, errf(http.StatusBadGateway, "PROVIDER_ERROR", err.Error())
	}
	if err := validate([]byte(raw2)); err != nil {
		return nil, 0, 0, errf(http.StatusBadGateway, "PROVIDER_ERROR",
			"respons tutor tidak valid; coba kirim lagi")
	}
	return []byte(raw2), inTok + in2, outTok + out2, nil
}

func recordAIUsage(ctx context.Context, tx pgx.Tx, userID string, cfg *textProviderCfg,
	kind string, inTok, outTok int64, idem string, response []byte) error {
	var idemKey, resp any
	if idem != "" {
		idemKey = idem
	}
	if response != nil {
		resp = response
	}
	_, err := tx.Exec(ctx, `INSERT INTO ai_usage_events
		(id,user_id,capability,provider_key,model,kind,input_tokens,output_tokens,est_cost_micro_usd,idempotency_key,response)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
		platform.NewUUID(), userID, textCapability, cfg.key, cfg.model, kind,
		inTok, outTok, cfg.estCost, idemKey, resp)
	return err
}

// --- conversations ---

type conversationSetup struct {
	ModeID          string `json:"modeId"`
	ScenarioID      string `json:"scenarioId"`
	Difficulty      string `json:"difficulty"`
	Style           string `json:"style"`
	Voice           string `json:"voice"`
	Accent          string `json:"accent"`
	Correction      string `json:"correction"`
	DurationMinutes int    `json:"durationMinutes"`
}

func (s *Server) conversationJSON(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, id, modeSlug, scenarioSlug, title, status string, started time.Time, ended *time.Time, summary string, setup json.RawMessage) (map[string]any, error) {
	rows, err := q.Query(ctx, `SELECT id,speaker,text,correction,explanation,created_at
		FROM text_messages WHERE conversation_id=$1 ORDER BY created_at,id LIMIT 500`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	messages := []map[string]any{}
	for rows.Next() {
		var mid, speaker, text, correction, explanation string
		var at time.Time
		if err := rows.Scan(&mid, &speaker, &text, &correction, &explanation, &at); err != nil {
			return nil, err
		}
		m := map[string]any{"id": mid, "speaker": speaker, "text": text, "at": iso(at)}
		if correction != "" {
			m["correction"] = correction
		}
		if explanation != "" {
			m["explanation"] = explanation
		}
		messages = append(messages, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	duration := 0.0
	if ended != nil {
		duration = ended.Sub(started).Minutes()
	}
	var setupMap map[string]any
	_ = json.Unmarshal(setup, &setupMap)
	return map[string]any{
		"id": id, "modeId": modeSlug, "scenarioId": scenarioSlug,
		"title": title, "startedAt": iso(started), "durationMinutes": duration,
		"messages": messages, "summary": summary, "status": status, "setup": setupMap,
	}, nil
}

func (s *Server) loadTextConversation(ctx context.Context, tx pgx.Tx, userID, id string, forUpdate bool) (
	modeSlug, scenarioSlug, status, summary string, setup json.RawMessage, started time.Time, ended *time.Time, err error) {
	q := `SELECT mode_slug,scenario_slug,status,summary,setup,started_at,ended_at
		FROM text_conversations WHERE id=$1 AND user_id=$2`
	if forUpdate {
		q += " FOR UPDATE"
	}
	err = tx.QueryRow(ctx, q, id, userID).Scan(&modeSlug, &scenarioSlug, &status, &summary, &setup, &started, &ended)
	if isNoRows(err) {
		err = errNotFound
	}
	return
}

func (s *Server) scenarioTitle(ctx context.Context, tx pgx.Tx, scenarioSlug, modeSlug string) string {
	var title string
	if scenarioSlug != "" {
		_ = tx.QueryRow(ctx, `SELECT title FROM tutor_scenarios WHERE slug=$1`, scenarioSlug).Scan(&title)
	}
	if title == "" && modeSlug != "" {
		_ = tx.QueryRow(ctx, `SELECT title FROM tutor_modes WHERE slug=$1`, modeSlug).Scan(&title)
	}
	if title == "" {
		title = "Text conversation"
	}
	return title
}

func (s *Server) createConversation(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Setup conversationSetup `json:"setup"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	setup := req.Setup
	if setup.Difficulty != "" && !validLevels[setup.Difficulty] {
		s.fail(w, r, validationErr(map[string]string{"difficulty": "harus level CEFR"}))
		return
	}
	if setup.Correction == "" {
		setup.Correction = "balanced"
	}
	if setup.Correction != "gentle" && setup.Correction != "balanced" && setup.Correction != "detailed" {
		s.fail(w, r, validationErr(map[string]string{"correction": "gentle|balanced|detailed"}))
		return
	}
	userID := claims(r).Subject
	idem := r.Header.Get("Idempotency-Key")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if idem != "" {
		var existingID string
		err := tx.QueryRow(ctx, `SELECT id FROM text_conversations WHERE user_id=$1 AND idempotency_key=$2`,
			userID, idem).Scan(&existingID)
		if err == nil {
			mode, scen, status, summary, setupRaw, started, ended, err := s.loadTextConversation(ctx, tx, userID, existingID, false)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			title := s.scenarioTitle(ctx, tx, scen, mode)
			out, err := s.conversationJSON(ctx, tx, existingID, mode, scen, title, status, started, ended, summary, setupRaw)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if err := tx.Commit(ctx); err != nil {
				s.fail(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, out)
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	// Validate mode/scenario and enforce Pro gating server-side.
	opening := "Hi! I'm Leri, your English tutor. What would you like to talk about today?"
	if setup.ModeID != "" {
		var proOnly bool
		err := tx.QueryRow(ctx, `SELECT pro_only FROM tutor_modes WHERE slug=$1 AND status='published'`,
			setup.ModeID).Scan(&proOnly)
		if isNoRows(err) {
			s.fail(w, r, validationErr(map[string]string{"modeId": "mode tidak dikenal"}))
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if proOnly {
			premium, err := s.isPremiumUser(ctx, tx, userID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if !premium {
				writeErr(w, r, http.StatusForbidden, "PRO_REQUIRED",
					"mode tutor ini khusus Premium", nil)
				return
			}
		}
	}
	if setup.ScenarioID != "" {
		var modeSlug, openingLine string
		err := tx.QueryRow(ctx, `SELECT mode_slug,opening_line FROM tutor_scenarios
			WHERE slug=$1 AND status='published'`, setup.ScenarioID).Scan(&modeSlug, &openingLine)
		if isNoRows(err) {
			s.fail(w, r, validationErr(map[string]string{"scenarioId": "skenario tidak dikenal"}))
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if setup.ModeID == "" {
			setup.ModeID = modeSlug
		}
		if openingLine != "" {
			opening = openingLine
		}
	}
	setupRaw, _ := json.Marshal(setup)
	convID := platform.NewUUID()
	var idemKey any
	if idem != "" {
		idemKey = idem
	}
	if _, err := tx.Exec(ctx, `INSERT INTO text_conversations
		(id,user_id,mode_slug,scenario_slug,setup,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6)`, convID, userID, setup.ModeID, setup.ScenarioID, setupRaw, idemKey); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO text_messages(id,conversation_id,speaker,text)
		VALUES($1,$2,'tutor',$3)`, platform.NewUUID(), convID, opening); err != nil {
		s.fail(w, r, err)
		return
	}
	mode, scen, status, summary, raw, started, ended, err := s.loadTextConversation(ctx, tx, userID, convID, false)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	title := s.scenarioTitle(ctx, tx, scen, mode)
	out, err := s.conversationJSON(ctx, tx, convID, mode, scen, title, status, started, ended, summary, raw)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) getConversation(w http.ResponseWriter, r *http.Request) {
	userID, id := claims(r).Subject, r.PathValue("id")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	mode, scen, status, summary, setupRaw, started, ended, err := s.loadTextConversation(ctx, tx, userID, id, false)
	if err == nil {
		title := s.scenarioTitle(ctx, tx, scen, mode)
		out, err := s.conversationJSON(ctx, tx, id, mode, scen, title, status, started, ended, summary, setupRaw)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		_ = tx.Commit(ctx)
		writeJSON(w, http.StatusOK, out)
		return
	}
	if err != errNotFound {
		s.fail(w, r, err)
		return
	}
	// Voice session detail in conversation shape.
	var setup []byte
	var seconds int
	var created time.Time
	err = tx.QueryRow(ctx, `SELECT setup,active_seconds,created_at FROM voice_sessions
		WHERE id=$1 AND user_id=$2`, id, userID).Scan(&setup, &seconds, &created)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var setupMap map[string]any
	_ = json.Unmarshal(setup, &setupMap)
	modeID, _ := setupMap["modeId"].(string)
	scenarioID, _ := setupMap["scenarioId"].(string)
	rows, err := tx.Query(ctx, `SELECT id,speaker,text,created_at FROM voice_transcript_segments
		WHERE voice_session_id=$1 ORDER BY started_offset_ms,created_at LIMIT 500`, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	messages := []map[string]any{}
	for rows.Next() {
		var mid, speaker, text string
		var at time.Time
		if err := rows.Scan(&mid, &speaker, &text, &at); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		messages = append(messages, map[string]any{
			"id": mid, "speaker": speaker, "text": text, "at": iso(at)})
	}
	rows.Close()
	title := s.scenarioTitle(ctx, tx, scenarioID, modeID)
	if scenarioID == "" && modeID == "" {
		title = "Voice conversation"
	}
	_ = tx.Commit(ctx)
	writeJSON(w, http.StatusOK, map[string]any{
		"id": id, "modeId": modeID, "scenarioId": scenarioID, "title": title,
		"startedAt": iso(created), "durationMinutes": float64(seconds) / 60.0,
		"messages": messages, "status": "ended", "setup": setupMap,
	})
}

type tutorReplyJSON struct {
	Reply       string `json:"reply"`
	Correction  string `json:"correction"`
	Explanation string `json:"explanation"`
}

func (s *Server) postConversationMessage(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Text       string `json:"text"`
		Regenerate bool   `json:"regenerate"`
	}
	if !decode(w, r, &req) {
		return
	}
	req.Text = strings.TrimSpace(req.Text)
	if !req.Regenerate && (req.Text == "" || len(req.Text) > maxTextChars) {
		s.fail(w, r, validationErr(map[string]string{"text": "teks wajib, maks 2000 karakter"}))
		return
	}
	userID, convID := claims(r).Subject, r.PathValue("id")
	if !s.rl.allow("text-msg:"+userID, 20, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "maks 20 pesan per menit", nil)
		return
	}
	idem := r.Header.Get("Idempotency-Key")
	ctx := r.Context()
	// Phase 1 (tx): ownership, idempotent replay, consent, quota, budget reserve.
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	mode, scen, status, _, setupRaw, _, _, err := s.loadTextConversation(ctx, tx, userID, convID, true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if status != "active" {
		writeErr(w, r, http.StatusConflict, "CONFLICT", "percakapan sudah diakhiri", nil)
		return
	}
	if idem != "" {
		var learnerID, learnerText string
		var learnerAt time.Time
		err := tx.QueryRow(ctx, `SELECT id,text,created_at FROM text_messages
			WHERE conversation_id=$1 AND idempotency_key=$2`, convID, idem).
			Scan(&learnerID, &learnerText, &learnerAt)
		if err == nil {
			var tid, ttext, correction, explanation string
			var tat time.Time
			err := tx.QueryRow(ctx, `SELECT id,text,correction,explanation,created_at FROM text_messages
				WHERE conversation_id=$1 AND speaker='tutor' AND created_at>=$2
				ORDER BY created_at,id LIMIT 1`, convID, learnerAt).
				Scan(&tid, &ttext, &correction, &explanation, &tat)
			if err == nil {
				_ = tx.Commit(ctx)
				writeJSON(w, http.StatusOK, messagePairJSON(learnerID, learnerText, learnerAt,
					tid, ttext, correction, explanation, tat))
				return
			}
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	// History for context (last N), plus scenario/setup for the prompt.
	rows, err := tx.Query(ctx, `SELECT speaker,text FROM text_messages
		WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2`, convID, maxContextMsgs)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var history []chatTurn
	for rows.Next() {
		var turn chatTurn
		if err := rows.Scan(&turn.Role, &turn.Text); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		history = append([]chatTurn{turn}, history...)
	}
	rows.Close()
	learnerText := req.Text
	if req.Regenerate {
		learnerText = ""
		for i := len(history) - 1; i >= 0; i-- {
			if history[i].Role == "learner" {
				learnerText = history[i].Text
				history = history[:i] // context before that learner turn
				break
			}
		}
		if learnerText == "" {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"belum ada pesan learner untuk di-regenerate", nil)
			return
		}
	}
	if _, err := s.checkAIConsentAndQuota(ctx, tx, userID, "text_message"); err != nil {
		s.fail(w, r, err)
		return
	}
	cfg, err := s.reserveTextBudget(ctx, tx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var setup conversationSetup
	_ = json.Unmarshal(setupRaw, &setup)
	var scenContext, learnerRole, tutorRole, objective string
	if scen != "" {
		_ = tx.QueryRow(ctx, `SELECT context,learner_role,tutor_role,objective
			FROM tutor_scenarios WHERE slug=$1`, scen).
			Scan(&scenContext, &learnerRole, &tutorRole, &objective)
	}
	var estimated string
	_ = tx.QueryRow(ctx, `SELECT estimated_level FROM learner_profiles WHERE user_id=$1`, userID).Scan(&estimated)
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	// Phase 2: provider call outside any transaction.
	level := setup.Difficulty
	if level == "" {
		level = estimated
	}
	if level == "" {
		level = "A1"
	}
	correctionStyle := map[string]string{
		"gentle":   "Correct only mistakes that block meaning, kindly.",
		"balanced": "Correct important mistakes briefly in the correction field.",
		"detailed": "Correct every mistake in the correction field and explain the rule.",
	}[setup.Correction]
	system := fmt.Sprintf("You are Leri, a friendly English tutor for an Indonesian learner at CEFR %s. "+
		"Mode: %s. Scenario context: %s Learner role: %s. Your role: %s. Objective: %s. "+
		"Style: %s. Accent preference: %s. %s "+
		"Reply in English at the learner's level, 1-3 short sentences, ending with one question when natural. "+
		"Respond with ONLY a JSON object: {\"reply\": string, \"correction\": string, \"explanation\": string}. "+
		"correction is the learner's last sentence corrected (empty string if already correct); "+
		"explanation briefly says why (empty if no correction).",
		level, mode, scenContext, learnerRole, tutorRole, objective,
		setup.Style, setup.Accent, correctionStyle)
	turns := append(append([]chatTurn{}, history...), chatTurn{Role: "learner", Text: learnerText})
	var reply tutorReplyJSON
	raw, inTok, outTok, genErr := s.generateJSON(ctx, cfg, system, turns, func(b []byte) error {
		var v tutorReplyJSON
		if err := json.Unmarshal(b, &v); err != nil {
			return err
		}
		if strings.TrimSpace(v.Reply) == "" {
			return fmt.Errorf("reply kosong")
		}
		reply = v
		return nil
	})
	_ = raw
	// Phase 3 (tx): settle budget; on success persist both messages + usage.
	tx2, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx2.Rollback(ctx)
	if genErr != nil {
		_ = s.settleTextBudget(ctx, tx2, cfg, false)
		_ = tx2.Commit(ctx)
		s.fail(w, r, genErr)
		return
	}
	if err := s.settleTextBudget(ctx, tx2, cfg, true); err != nil {
		s.fail(w, r, err)
		return
	}
	learnerID := platform.NewUUID()
	learnerAt := s.now()
	if !req.Regenerate {
		var idemKey any
		if idem != "" {
			idemKey = idem
		}
		if _, err := tx2.Exec(ctx, `INSERT INTO text_messages(id,conversation_id,speaker,text,idempotency_key,created_at)
			VALUES($1,$2,'learner',$3,$4,$5)`, learnerID, convID, learnerText, idemKey, learnerAt); err != nil {
			s.fail(w, r, err)
			return
		}
	} else {
		// Regenerate never duplicates the learner message.
		_ = tx2.QueryRow(ctx, `SELECT id,created_at FROM text_messages
			WHERE conversation_id=$1 AND speaker='learner' ORDER BY created_at DESC,id DESC LIMIT 1`,
			convID).Scan(&learnerID, &learnerAt)
	}
	tutorID := platform.NewUUID()
	tutorAt := s.now()
	if _, err := tx2.Exec(ctx, `INSERT INTO text_messages(id,conversation_id,speaker,text,correction,explanation,created_at)
		VALUES($1,$2,'tutor',$3,$4,$5,$6)`, tutorID, convID, reply.Reply, reply.Correction, reply.Explanation, tutorAt); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := recordAIUsage(ctx, tx2, userID, cfg, "text_message", inTok, outTok, "", nil); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx2.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, messagePairJSON(learnerID, learnerText, learnerAt,
		tutorID, reply.Reply, reply.Correction, reply.Explanation, tutorAt))
}

func messagePairJSON(learnerID, learnerText string, learnerAt time.Time,
	tutorID, tutorText, correction, explanation string, tutorAt time.Time) map[string]any {
	reply := map[string]any{"id": tutorID, "speaker": "tutor", "text": tutorText, "at": iso(tutorAt)}
	if correction != "" {
		reply["correction"] = correction
	}
	if explanation != "" {
		reply["explanation"] = explanation
	}
	return map[string]any{
		"learnerMessage": map[string]any{
			"id": learnerID, "speaker": "learner", "text": learnerText, "at": iso(learnerAt)},
		"tutorReply": reply,
	}
}

func (s *Server) endConversation(w http.ResponseWriter, r *http.Request) {
	userID, convID := claims(r).Subject, r.PathValue("id")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	mode, scen, status, summary, _, started, ended, err := s.loadTextConversation(ctx, tx, userID, convID, true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var learnerTurns, corrections, xpAwarded int
	if err := tx.QueryRow(ctx, `SELECT
		(SELECT COUNT(*) FROM text_messages WHERE conversation_id=$1 AND speaker='learner'),
		(SELECT COUNT(*) FROM text_messages WHERE conversation_id=$1 AND speaker='tutor' AND correction<>''),
		(SELECT xp_awarded FROM text_conversations WHERE id=$1)`, convID).
		Scan(&learnerTurns, &corrections, &xpAwarded); err != nil {
		s.fail(w, r, err)
		return
	}
	if status != "ended" {
		now := s.now()
		ended = &now
		summary = fmt.Sprintf("You exchanged %d learner turns and received %d corrections. Keep practising!",
			learnerTurns, corrections)
		xp := 0
		if learnerTurns >= 3 {
			awarded, err := awardXP(ctx, tx, userID, 20, "conversation", convID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			xp = awarded
		}
		xpAwarded = xp
		if _, err := tx.Exec(ctx, `UPDATE text_conversations
			SET status='ended',ended_at=$2,summary=$3,xp_awarded=$4 WHERE id=$1`,
			convID, now, summary, xp); err != nil {
			s.fail(w, r, err)
			return
		}
		title := s.scenarioTitle(ctx, tx, scen, mode)
		if err := s.recordActivity(ctx, tx, userID, "conversation", convID,
			"Text conversation — "+title, int(now.Sub(started).Seconds()),
			nil, "speaking", xp, ""); err != nil {
			s.fail(w, r, err)
			return
		}
		if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	duration := 0.0
	if ended != nil {
		duration = ended.Sub(started).Minutes()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": convID, "status": "ended", "summary": summary,
		"xpEarned": xpAwarded, "learnerTurns": learnerTurns,
		"corrections": corrections, "durationMinutes": duration,
	})
}

// --- writing feedback ---

type writingFeedbackJSON struct {
	Summary     string   `json:"summary"`
	Strengths   []string `json:"strengths"`
	Suggestions []string `json:"suggestions"`
}

func (s *Server) writingFeedback(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Text     string `json:"text"`
		Prompt   string `json:"prompt"`
		LessonID string `json:"lessonId"`
	}
	if !decode(w, r, &req) {
		return
	}
	words := len(strings.Fields(req.Text))
	if words < 10 || words > 500 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"teks harus 10–500 kata untuk feedback",
			map[string]any{"fields": map[string]any{"text": "10–500 kata"}})
		return
	}
	userID := claims(r).Subject
	if !s.rl.allow("writing:"+userID, 20, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "terlalu banyak permintaan", nil)
		return
	}
	idem := r.Header.Get("Idempotency-Key")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if req.LessonID != "" {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM lessons WHERE slug=$1 AND status='published')`,
			req.LessonID).Scan(&exists); err != nil {
			s.fail(w, r, err)
			return
		}
		if !exists {
			s.fail(w, r, errNotFound)
			return
		}
	}
	if idem != "" {
		var stored []byte
		err := tx.QueryRow(ctx, `SELECT response FROM ai_usage_events
			WHERE user_id=$1 AND kind='writing_feedback' AND idempotency_key=$2 AND response IS NOT NULL`,
			userID, idem).Scan(&stored)
		if err == nil {
			var out map[string]any
			_ = json.Unmarshal(stored, &out)
			_ = tx.Commit(ctx)
			writeJSON(w, http.StatusOK, out)
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	if _, err := s.checkAIConsentAndQuota(ctx, tx, userID, "writing_feedback"); err != nil {
		s.fail(w, r, err)
		return
	}
	cfg, err := s.reserveTextBudget(ctx, tx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var estimated string
	_ = tx.QueryRow(ctx, `SELECT estimated_level FROM learner_profiles WHERE user_id=$1`, userID).Scan(&estimated)
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	system := fmt.Sprintf("You are Leri, an English writing tutor for an Indonesian learner at CEFR %s. "+
		"Give kind, specific feedback on the learner's writing for the prompt. "+
		"Respond with ONLY a JSON object: {\"summary\": string, \"strengths\": [string], \"suggestions\": [string]}. "+
		"2-3 strengths and 2-3 concrete suggestions with corrected examples.", estimated)
	turns := []chatTurn{{Role: "learner",
		Text: "Prompt: " + req.Prompt + "\n\nMy writing:\n" + req.Text}}
	var feedback writingFeedbackJSON
	_, inTok, outTok, genErr := s.generateJSON(ctx, cfg, system, turns, func(b []byte) error {
		var v writingFeedbackJSON
		if err := json.Unmarshal(b, &v); err != nil {
			return err
		}
		if strings.TrimSpace(v.Summary) == "" {
			return fmt.Errorf("summary kosong")
		}
		feedback = v
		return nil
	})
	tx2, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx2.Rollback(ctx)
	if genErr != nil {
		_ = s.settleTextBudget(ctx, tx2, cfg, false)
		_ = tx2.Commit(ctx)
		s.fail(w, r, genErr)
		return
	}
	if err := s.settleTextBudget(ctx, tx2, cfg, true); err != nil {
		s.fail(w, r, err)
		return
	}
	if feedback.Strengths == nil {
		feedback.Strengths = []string{}
	}
	if feedback.Suggestions == nil {
		feedback.Suggestions = []string{}
	}
	out := map[string]any{
		"summary": feedback.Summary, "strengths": feedback.Strengths,
		"suggestions": feedback.Suggestions, "wordCount": words,
	}
	outRaw, _ := json.Marshal(out)
	if err := recordAIUsage(ctx, tx2, userID, cfg, "writing_feedback", inTok, outTok, idem, outRaw); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx2.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
