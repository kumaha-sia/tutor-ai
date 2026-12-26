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
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

const (
	textCapability  = "text_generation"
	defaultTextBase = "https://generativelanguage.googleapis.com"
	aiConsentKind   = "ai_processing"
	aiPolicyVersion = "ai-processing-v2"
	aiPolicyText    = "Your conversation text, writing, pronunciation audio and the text you ask LERIVO to read aloud are sent to the AI provider to generate tutor replies, writing feedback, pronunciation scores and speech audio. Transcripts, feedback and scores are stored with your account until you delete them. The audio itself is not stored."
	aiPolicyTextID  = "Teks percakapan, tulisan, audio pengucapan, dan teks yang kamu minta dibacakan LERIVO dikirim ke penyedia AI untuk membuat balasan tutor, umpan balik tulisan, skor pengucapan, dan audio suara. Transkrip, umpan balik, dan skor disimpan di akunmu sampai kamu menghapusnya. Audionya sendiri tidak disimpan."
	maxTextChars    = 2000
	maxContextMsgs  = 12
	// One user request may make at most two billed provider calls
	// (initial + one JSON repair). The budget reservation covers
	// both up front; 429 retries are not billed and do not count.
	maxTextProviderCalls = 2
	// Hard output cap so per-request cost is bounded (audit C-2).
	maxTextOutputTokens = 1024
	// Pending text reservations older than this are reaped: budget
	// released, quota claim marked failed (audit H-3).
	textReservationTTL = 10 * time.Minute
)

func aiPolicyTextFor(lang string) string {
	return pick(lang, aiPolicyTextID, aiPolicyText)
}

func textQuotaLimits(premium bool) (messages, writing int) {
	if premium {
		return 300, 100
	}
	return 30, 10
}

// plural picks the singular form only for exactly 1 (PF09: the end
// summary said "1 corrections").
func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

type textProviderCfg struct {
	key, model string
	estCost    int64 // per billed provider call
	// reservedCost is what was actually fenced in
	// provider_daily_spend (maxTextProviderCalls x estCost) on
	// spendDate; settle releases exactly this, whenever it happens.
	reservedCost int64
	spendDate    time.Time
	usageID      string // pending ai_usage_events row = reservation record
	apiKey       string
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
		// Only the Gemini text adapter is compiled in (audit 47 H7):
		// a non-Gemini row's key must never be sent to the Gemini
		// endpoint. Unknown provider keys are skipped, not routed.
		if p.key != "gemini_text" {
			continue
		}
		if !p.enabled || p.model == "" || p.budget <= 0 || p.cost <= 0 {
			continue // zero cost/budget is misconfiguration, not free/unlimited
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
		reserveAmount := p.cost * maxTextProviderCalls
		if spent+reserved+reserveAmount > p.budget {
			budgetBlocked = true
			if p.onBudget == "reject" {
				break
			}
			continue
		}
		if _, err := tx.Exec(ctx, `UPDATE provider_daily_spend
			SET reserved_micro_usd=reserved_micro_usd+$4
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
			today, textCapability, p.key, reserveAmount); err != nil {
			return nil, err
		}
		return &textProviderCfg{key: p.key, model: p.model, estCost: p.cost,
			reservedCost: reserveAmount, spendDate: today, apiKey: apiKey}, nil
	}
	if budgetBlocked {
		return nil, errf(http.StatusServiceUnavailable, "PROVIDER_BUDGET_EXHAUSTED",
			"The daily AI text budget is reached; try again tomorrow — lessons stay available")
	}
	return nil, errf(http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
		"AI text features are not available yet (provider not configured)")
}

// settleTextBudget converts the reservation into actual spend for
// the billed calls made, releasing the rest. It always settles
// against the reservation's own spend_date, so a request straddling
// UTC midnight cannot leak yesterday's reservation (audit H-3).
func (s *Server) settleTextBudget(ctx context.Context, tx pgx.Tx, cfg *textProviderCfg, billedCalls int) error {
	if billedCalls < 0 {
		billedCalls = 0
	}
	if billedCalls > maxTextProviderCalls {
		billedCalls = maxTextProviderCalls
	}
	spent := int64(billedCalls) * cfg.estCost
	_, err := tx.Exec(ctx, `UPDATE provider_daily_spend
		SET spent_micro_usd=spent_micro_usd+$4,
		    reserved_micro_usd=GREATEST(0,reserved_micro_usd-$5)
		WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
		cfg.spendDate, textCapability, cfg.key, spent, cfg.reservedCost)
	return err
}

// beginTextUsage writes the pending usage row inside the phase-1
// transaction. It is the quota claim (parallel requests count it
// immediately, audit H-2) and the budget-reservation record the
// reaper uses if the process dies before settle (audit H-3).
func (s *Server) beginTextUsage(ctx context.Context, tx pgx.Tx, userID string,
	cfg *textProviderCfg, kind, idem string) error {
	cfg.usageID = platform.NewUUID()
	var idemKey any
	if idem != "" {
		idemKey = idem
	}
	_, err := tx.Exec(ctx, `INSERT INTO ai_usage_events
		(id,user_id,capability,provider_key,model,kind,status,reserved_micro_usd,spend_date,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9)`,
		cfg.usageID, userID, textCapability, cfg.key, cfg.model, kind,
		cfg.reservedCost, cfg.spendDate, idemKey)
	return err
}

// finalizeTextUsage closes the pending row exactly once.
func finalizeTextUsage(ctx context.Context, tx pgx.Tx, cfg *textProviderCfg,
	status string, inTok, outTok int64, billedCalls int, response []byte) error {
	var resp any
	if response != nil {
		resp = response
	}
	_, err := tx.Exec(ctx, `UPDATE ai_usage_events SET status=$2,input_tokens=$3,
		output_tokens=$4,est_cost_micro_usd=$5,response=COALESCE($6,response)
		WHERE id=$1 AND status='pending'`,
		cfg.usageID, status, inTok, outTok, int64(billedCalls)*cfg.estCost, resp)
	return err
}

// lookupTextUsageIdem resolves an idempotency key before reserving:
// completed returns the stored response for replay, pending is a
// 409 (the original is still in flight), failed rows are cleared so
// the retry can proceed. Returns (response, handled, error); handled
// means the caller should write response/409 and stop. A nil response
// with handled=true is the 409 case.
func (s *Server) lookupTextUsageIdem(ctx context.Context, tx pgx.Tx,
	userID, kind, idem string) ([]byte, bool, error) {
	if idem == "" {
		return nil, false, nil
	}
	var id, status string
	var response []byte
	err := tx.QueryRow(ctx, `SELECT id,status,response FROM ai_usage_events
		WHERE user_id=$1 AND kind=$2 AND idempotency_key=$3 FOR UPDATE`,
		userID, kind, idem).Scan(&id, &status, &response)
	if isNoRows(err) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	switch status {
	case "completed":
		if response != nil {
			return response, true, nil
		}
		return nil, true, nil
	case "pending":
		return nil, true, nil
	default: // failed: clear and let the retry reserve afresh
		if _, err := tx.Exec(ctx, `DELETE FROM ai_usage_events WHERE id=$1`, id); err != nil {
			return nil, false, err
		}
		return nil, false, nil
	}
}

// reapTextReservations releases budget + quota claims from pending
// AI reservations (text, pronunciation, TTS) that never settled
// (crash, phase-3 failure). The budget fence is released back to
// the reservation's OWN capability, never assumed to be text.
func (s *Server) reapTextReservations(ctx context.Context) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `SELECT id,capability,provider_key,reserved_micro_usd,spend_date
		FROM ai_usage_events WHERE status='pending' AND created_at < $1
		ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED`,
		s.now().Add(-textReservationTTL))
	if err != nil {
		s.log.Error("reap text reservations query", "err", err.Error())
		return
	}
	type pending struct {
		id, capability, provider string
		reserved                 int64
		spendDate                *time.Time
	}
	var items []pending
	for rows.Next() {
		var it pending
		if err := rows.Scan(&it.id, &it.capability, &it.provider, &it.reserved, &it.spendDate); err == nil {
			items = append(items, it)
		}
	}
	rows.Close()
	for _, it := range items {
		if it.spendDate != nil && it.reserved > 0 {
			if _, err := tx.Exec(ctx, `UPDATE provider_daily_spend
				SET reserved_micro_usd=GREATEST(0,reserved_micro_usd-$4)
				WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
				*it.spendDate, it.capability, it.provider, it.reserved); err != nil {
				s.log.Error("reap text reservation release", "err", err.Error())
				return
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE ai_usage_events SET status='failed'
			WHERE id=$1 AND status='pending'`, it.id); err != nil {
			s.log.Error("reap text reservation mark", "err", err.Error())
			return
		}
	}
	if len(items) > 0 {
		s.log.Warn("reaped stale text reservations", "count", len(items))
	}
	if err := tx.Commit(ctx); err != nil {
		s.log.Error("reap text reservations commit", "err", err.Error())
	}
}

// checkAIConsentAndQuota enforces consent + daily per-plan quota.
// Returns premium flag for later use.
func (s *Server) checkAIConsentAndQuota(ctx context.Context, tx pgx.Tx, userID, kind, lang string) (bool, error) {
	// Serialize per-user quota claims: the pending usage row written
	// later in this same transaction is the claim, and this lock
	// makes check-then-claim atomic against parallel requests.
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		return false, err
	}
	var granted bool
	var version string
	err := tx.QueryRow(ctx, `SELECT granted,policy_version FROM consents WHERE user_id=$1 AND kind=$2
		ORDER BY recorded_at DESC LIMIT 1`, userID, aiConsentKind).Scan(&granted, &version)
	if isNoRows(err) {
		granted = false
	} else if err != nil {
		return false, err
	}
	if version != aiPolicyVersion {
		granted = false
	}
	if !granted {
		return false, &apiErr{http.StatusForbidden, "CONSENT_REQUIRED",
			"AI processing consent is required before your first text tutor session",
			map[string]any{"kind": aiConsentKind, "policyVersion": aiPolicyVersion, "policyText": aiPolicyTextFor(lang)}}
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
		WHERE user_id=$1 AND kind=$2 AND status IN ('pending','completed')
		AND created_at >= date_trunc('day', now())`,
		userID, kind).Scan(&used); err != nil {
		return false, err
	}
	if used >= limit {
		reset := s.now().UTC().Truncate(24*time.Hour).AddDate(0, 0, 1)
		return false, &apiErr{http.StatusForbidden, "QUOTA_EXHAUSTED",
			"Today's quota for this feature is used up",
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
// the API key never appears in errors or logs. It returns the number
// of billed calls made: only 429 (rejected before processing) is
// retried, up to 3 attempts; 5xx/network failures may already have
// been billed, so they are counted once and never retried blindly
// (audit C-2).
func (s *Server) generateText(ctx context.Context, cfg *textProviderCfg, system string, turns []chatTurn) (string, int64, int64, int, error) {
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
		"generationConfig": map[string]any{
			"responseMimeType": "application/json", "temperature": 0.7,
			"maxOutputTokens": maxTextOutputTokens,
		},
	})
	url := strings.TrimRight(base, "/") + "/v1beta/models/" + cfg.model + ":generateContent"
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return "", 0, 0, 0, ctx.Err()
			case <-time.After(time.Duration(attempt) * 300 * time.Millisecond):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
		if err != nil {
			return "", 0, 0, 0, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-goog-api-key", cfg.apiKey)
		resp, err := s.textHTTP.Do(req)
		if err != nil {
			// The request may have reached the provider: count it
			// as billed and do not retry.
			return "", 0, 0, 1, fmt.Errorf("Text provider unreachable")
		}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		resp.Body.Close()
		if resp.StatusCode == http.StatusTooManyRequests {
			if attempt == 2 {
				return "", 0, 0, 0, fmt.Errorf("text provider error %d", resp.StatusCode)
			}
			continue
		}
		if resp.StatusCode >= 500 {
			return "", 0, 0, 1, fmt.Errorf("text provider error %d", resp.StatusCode)
		}
		if resp.StatusCode != http.StatusOK {
			return "", 0, 0, 0, fmt.Errorf("text provider rejected the request (%d)", resp.StatusCode)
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
			return "", 0, 0, 1, fmt.Errorf("Invalid text provider response")
		}
		var sb strings.Builder
		for _, part := range parsed.Candidates[0].Content.Parts {
			sb.WriteString(part.Text)
		}
		if strings.TrimSpace(sb.String()) == "" {
			return "", 0, 0, 1, fmt.Errorf("empty text provider response")
		}
		return sb.String(), parsed.UsageMetadata.PromptTokenCount,
			parsed.UsageMetadata.CandidatesTokenCount, 1, nil
	}
	return "", 0, 0, 0, fmt.Errorf("text provider error")
}

// generateJSON asks the model for JSON, validates it server-side, and
// does exactly one repair retry before failing honestly with 502.
func (s *Server) generateJSON(ctx context.Context, cfg *textProviderCfg, system string,
	turns []chatTurn, validate func([]byte) error) ([]byte, int64, int64, int, error) {
	raw, inTok, outTok, billed, err := s.generateText(ctx, cfg, system, turns)
	if err != nil {
		return nil, 0, 0, billed, errf(http.StatusBadGateway, "PROVIDER_ERROR", err.Error())
	}
	if err := validate([]byte(raw)); err == nil {
		return []byte(raw), inTok, outTok, billed, nil
	}
	repair := append(append([]chatTurn{}, turns...),
		chatTurn{Role: "tutor", Text: raw},
		chatTurn{Role: "learner", Text: "That was not valid JSON in the required shape. Reply again with ONLY the valid JSON object, no markdown fences."})
	raw2, in2, out2, billed2, err := s.generateText(ctx, cfg, system, repair)
	billed += billed2
	if err != nil {
		return nil, 0, 0, billed, errf(http.StatusBadGateway, "PROVIDER_ERROR", err.Error())
	}
	if err := validate([]byte(raw2)); err != nil {
		return nil, 0, 0, billed, errf(http.StatusBadGateway, "PROVIDER_ERROR",
			"The AI response could not be read; please try again")
	}
	return []byte(raw2), inTok + in2, outTok + out2, billed, nil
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
	return s.conversationJSONLimit(ctx, q, id, modeSlug, scenarioSlug, title, status, started, ended, summary, setup, 500)
}

func (s *Server) conversationJSONLimit(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, id, modeSlug, scenarioSlug, title, status string, started time.Time, ended *time.Time, summary string, setup json.RawMessage, msgLimit int) (map[string]any, error) {
	// Latest msgLimit messages, returned oldest-first.
	rows, err := q.Query(ctx, `SELECT id,speaker,text,correction,explanation,created_at FROM (
		SELECT id,speaker,text,correction,explanation,created_at FROM text_messages
		WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2
	) recent ORDER BY created_at,id`, id, msgLimit)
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
	// QA29 S14: planned length from setup is its own field; the
	// elapsed durationMinutes is 0 until the conversation ends and
	// must not pretend the 5-minute setup never existed.
	planned := 0.0
	if v, ok := setupMap["durationMinutes"].(float64); ok {
		planned = v
	}
	return map[string]any{
		"id": id, "modeId": modeSlug, "scenarioId": scenarioSlug,
		"title": title, "startedAt": iso(started), "durationMinutes": duration,
		"plannedDurationMinutes": planned,
		"messages":               messages, "summary": summary, "status": status, "setup": setupMap,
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
		s.fail(w, r, validationErr(map[string]string{"difficulty": "Must be a CEFR level"}))
		return
	}
	if setup.Correction == "" {
		setup.Correction = "balanced"
	}
	if setup.Correction != "gentle" && setup.Correction != "balanced" && setup.Correction != "detailed" {
		s.fail(w, r, validationErr(map[string]string{"correction": "gentle|balanced|detailed"}))
		return
	}
	// Setup strings land in the system prompt: keep them short labels,
	// never free-form instructions.
	for field, v := range map[string]string{
		"style": setup.Style, "accent": setup.Accent, "voice": setup.Voice,
		"modeId": setup.ModeID, "scenarioId": setup.ScenarioID,
	} {
		if utf8.RuneCountInString(v) > 64 || strings.ContainsAny(v, "\n\r") {
			s.fail(w, r, validationErr(map[string]string{field: "Too long"}))
			return
		}
	}
	if setup.DurationMinutes < 0 || setup.DurationMinutes > 120 {
		s.fail(w, r, validationErr(map[string]string{"durationMinutes": "Must be 0-120"}))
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
			s.fail(w, r, validationErr(map[string]string{"modeId": "Unknown mode"}))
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
					"This tutor mode is Premium only", nil)
				return
			}
		}
	}
	if setup.ScenarioID != "" {
		var modeSlug, openingLine string
		err := tx.QueryRow(ctx, `SELECT mode_slug,opening_line FROM tutor_scenarios
			WHERE slug=$1 AND status='published'`, setup.ScenarioID).Scan(&modeSlug, &openingLine)
		if isNoRows(err) {
			s.fail(w, r, validationErr(map[string]string{"scenarioId": "Unknown scenario"}))
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		// Scenario-only requests derive the mode from the scenario;
		// that mode's Pro gate applies too (audit H-4).
		var scenProOnly bool
		_ = tx.QueryRow(ctx, `SELECT pro_only FROM tutor_modes WHERE slug=$1`, modeSlug).Scan(&scenProOnly)
		if scenProOnly {
			premium, err := s.isPremiumUser(ctx, tx, userID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if !premium {
				writeErr(w, r, http.StatusForbidden, "PRO_REQUIRED",
					"This tutor mode is Premium only", nil)
				return
			}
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
	var voiceStatus string
	err = tx.QueryRow(ctx, `SELECT setup,active_seconds,created_at,status FROM voice_sessions
		WHERE id=$1 AND user_id=$2`, id, userID).Scan(&setup, &seconds, &created, &voiceStatus)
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
		"messages": messages, "status": voiceStatus, "setup": setupMap,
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
	// Q36-R2 (same class): separate empty from too-long wording.
	if !req.Regenerate && req.Text == "" {
		s.fail(w, r, validationErr(map[string]string{"text": "Text is required"}))
		return
	}
	if !req.Regenerate && utf8.RuneCountInString(req.Text) > maxTextChars {
		s.fail(w, r, validationErr(map[string]string{"text": "Text is too long (max 2000 characters)"}))
		return
	}
	userID, convID := claims(r).Subject, r.PathValue("id")
	if !s.rl.allow("text-msg:"+userID, 20, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Max 20 messages per minute", nil)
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
		writeErr(w, r, http.StatusConflict, "CONFLICT", "This conversation has ended", nil)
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
	if stored, handled, err := s.lookupTextUsageIdem(ctx, tx, userID, "text_message", idem); err != nil {
		s.fail(w, r, err)
		return
	} else if handled {
		if stored != nil {
			var out map[string]any
			_ = json.Unmarshal(stored, &out)
			_ = tx.Commit(ctx)
			writeJSON(w, http.StatusOK, out)
			return
		}
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"A request with this Idempotency-Key is already in progress", nil)
		return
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
				"No learner message to regenerate yet", nil)
			return
		}
	}
	if _, err := s.checkAIConsentAndQuota(ctx, tx, userID, "text_message", requestLang(r)); err != nil {
		s.fail(w, r, err)
		return
	}
	cfg, err := s.reserveTextBudget(ctx, tx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.beginTextUsage(ctx, tx, userID, cfg, "text_message", idem); err != nil {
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
	raw, inTok, outTok, billed, genErr := s.generateJSON(ctx, cfg, system, turns, func(b []byte) error {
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
		_ = s.settleTextBudget(ctx, tx2, cfg, billed)
		_ = finalizeTextUsage(ctx, tx2, cfg, "failed", inTok, outTok, billed, nil)
		_ = tx2.Commit(ctx)
		s.fail(w, r, genErr)
		return
	}
	if err := s.settleTextBudget(ctx, tx2, cfg, billed); err != nil {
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
		// PF09: regenerate replaces the previous tutor reply to that
		// learner turn — appending left duplicate bubbles and double
		// counted corrections in the end summary. Only on success
		// (this tx), so a provider failure keeps the old reply.
		if _, err := tx2.Exec(ctx, `DELETE FROM text_messages
			WHERE conversation_id=$1 AND speaker='tutor' AND created_at >= $2`,
			convID, learnerAt); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	tutorID := platform.NewUUID()
	tutorAt := s.now()
	if _, err := tx2.Exec(ctx, `INSERT INTO text_messages(id,conversation_id,speaker,text,correction,explanation,created_at)
		VALUES($1,$2,'tutor',$3,$4,$5,$6)`, tutorID, convID, reply.Reply, reply.Correction, reply.Explanation, tutorAt); err != nil {
		s.fail(w, r, err)
		return
	}
	pair := messagePairJSON(learnerID, learnerText, learnerAt,
		tutorID, reply.Reply, reply.Correction, reply.Explanation, tutorAt)
	pairRaw, _ := json.Marshal(pair)
	if err := finalizeTextUsage(ctx, tx2, cfg, "completed", inTok, outTok, billed, pairRaw); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx2.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, pair)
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
		if requestLang(r) == langID {
			summary = fmt.Sprintf("Kamu bertukar %d giliran dan menerima %d koreksi. Terus berlatih!",
				learnerTurns, corrections)
		} else {
			summary = fmt.Sprintf("You exchanged %d learner %s and received %d %s. Keep practising!",
				learnerTurns, plural(learnerTurns, "turn", "turns"),
				corrections, plural(corrections, "correction", "corrections"))
		}
		xp := 0
		if learnerTurns >= 3 {
			// PF09: +20 per conversation let 3-turn chats farm XP up
			// to the 30-message daily quota (200 XP/day). Conversation
			// XP is once per day (ledger ref), like assessment XP.
			awarded, err := awardXP(ctx, tx, userID, 20, "conversation",
				"conversation:"+now.UTC().Format("2006-01-02"))
			if err != nil {
				s.fail(w, r, err)
				return
			}
			xp = awarded
			if xp == 0 {
				summary += pick(requestLang(r),
					" XP percakapan hari ini sudah diberikan.",
					" Today's conversation XP was already awarded.")
			}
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
	// Score is the provider's rubric score (0-100) for this text at
	// the learner's level; absent from older providers, in which
	// case no mastery evidence is recorded (never invented).
	Score *float64 `json:"score,omitempty"`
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
			"Text must be 10-500 words for feedback",
			map[string]any{"fields": map[string]any{"text": "10-500 words"}})
		return
	}
	if utf8.RuneCountInString(req.Prompt) > 2000 {
		s.fail(w, r, validationErr(map[string]string{"prompt": "Prompt is too long"}))
		return
	}
	userID := claims(r).Subject
	if !s.rl.allow("writing:"+userID, 20, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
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
		// PF10-S3: feedback tied to a lesson uses that lesson's own
		// writing prompt from the server, never a client-supplied
		// prompt, and only writing lessons take writing feedback.
		var lessonKind, blockBody string
		err := tx.QueryRow(ctx, `SELECT l.kind, COALESCE((
			SELECT b.body FROM lesson_blocks b
			WHERE b.lesson_slug=l.slug AND b.lesson_version=l.version AND b.kind='writing'
			ORDER BY b.sort_order LIMIT 1), '')
			FROM lessons l WHERE l.slug=$1 AND l.status='published'
			ORDER BY l.version DESC LIMIT 1`, req.LessonID).Scan(&lessonKind, &blockBody)
		if isNoRows(err) {
			s.fail(w, r, errNotFound)
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if lessonKind != "writing" {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"This lesson has no writing editor", nil)
			return
		}
		if strings.TrimSpace(blockBody) != "" {
			req.Prompt = blockBody
		}
	}
	if stored, handled, err := s.lookupTextUsageIdem(ctx, tx, userID, "writing_feedback", idem); err != nil {
		s.fail(w, r, err)
		return
	} else if handled {
		if stored != nil {
			var out map[string]any
			_ = json.Unmarshal(stored, &out)
			_ = tx.Commit(ctx)
			writeJSON(w, http.StatusOK, out)
			return
		}
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"A request with this Idempotency-Key is already in progress", nil)
		return
	}
	if _, err := s.checkAIConsentAndQuota(ctx, tx, userID, "writing_feedback", requestLang(r)); err != nil {
		s.fail(w, r, err)
		return
	}
	cfg, err := s.reserveTextBudget(ctx, tx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.beginTextUsage(ctx, tx, userID, cfg, "writing_feedback", idem); err != nil {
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
		"Respond with ONLY a JSON object: {\"summary\": string, \"strengths\": [string], \"suggestions\": [string], \"score\": number}. "+
		"score is your rubric score from 0 to 100 for this writing at the learner's level (task completion, grammar, vocabulary, organisation). "+
		"2-3 strengths and 2-3 concrete suggestions with corrected examples.", estimated)
	turns := []chatTurn{{Role: "learner",
		Text: "Prompt: " + req.Prompt + "\n\nMy writing:\n" + req.Text}}
	var feedback writingFeedbackJSON
	_, inTok, outTok, billed, genErr := s.generateJSON(ctx, cfg, system, turns, func(b []byte) error {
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
		_ = s.settleTextBudget(ctx, tx2, cfg, billed)
		_ = finalizeTextUsage(ctx, tx2, cfg, "failed", inTok, outTok, billed, nil)
		_ = tx2.Commit(ctx)
		s.fail(w, r, genErr)
		return
	}
	if err := s.settleTextBudget(ctx, tx2, cfg, billed); err != nil {
		s.fail(w, r, err)
		return
	}
	if feedback.Strengths == nil {
		feedback.Strengths = []string{}
	}
	if feedback.Suggestions == nil {
		feedback.Suggestions = []string{}
	}
	// Real practice event: activity + streak, scored writing
	// mastery evidence when the provider returned a rubric score,
	// +5 XP at most once per day.
	var score *int
	if feedback.Score != nil {
		v := clampScorePercent(*feedback.Score)
		score = &v
	}
	xpEarned, err := s.recordPracticeActivityTx(ctx, tx2, userID, "writing",
		"writing:"+practiceRefKey(req.LessonID+"\n"+req.Text),
		"Writing feedback", 0, score, "writing",
		"writing_feedback", 5, req.LessonID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := map[string]any{
		"summary": feedback.Summary, "strengths": feedback.Strengths,
		"suggestions": feedback.Suggestions, "wordCount": words,
		"xpEarned": xpEarned,
	}
	if score != nil {
		out["score"] = *score
	}
	outRaw, _ := json.Marshal(out)
	if err := finalizeTextUsage(ctx, tx2, cfg, "completed", inTok, outTok, billed, outRaw); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx2.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
