package httpapi

// Pronunciation assessment (Azure) + TTS material (Cartesia) behind
// the per-capability provider config: routing by priority, only
// enabled + adapter-registered + valid model + encrypted key + daily
// budget fence, kill switch = enabled=false, per-plan daily quota and
// AI/recording consent checked server-side before any provider call.
// Without configuration these endpoints refuse honestly with 503.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
	"github.com/kumaha-sia/tutor-ai/services/api/internal/voiceprovider"
)

const (
	pronCapability = "pronunciation_assessment"
	ttsCapability  = "tts_material"
	maxPronSeconds = 30 // Azure short-audio pronunciation limit
	maxTTSChars    = 1000
)

func speechQuotaLimit(kind string, premium bool) int {
	if kind == pronCapability {
		if premium {
			return 200
		}
		return 20
	}
	if premium {
		return 300
	}
	return 30
}

type speechProviderCfg struct {
	key, model, voice string
	estCost           int64 // per request estimate (cost_per_minute alias)
	spendDate         time.Time
	usageID           string
	apiKey            string
}

// reserveSpeechBudget picks an eligible provider for capability and
// fences estCost against today's budget inside tx. eligible reports
// whether the registered adapter accepts the configured model/voice.
func (s *Server) reserveSpeechBudget(ctx context.Context, tx pgx.Tx, capability string,
	eligible func(key, model, voice string) bool) (*speechProviderCfg, error) {
	rows, err := tx.Query(ctx, `SELECT provider_key,enabled,model,voice,
		cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded,
		api_key_ciphertext
		FROM provider_configs WHERE capability=$1 ORDER BY priority,provider_key FOR UPDATE`,
		capability)
	if err != nil {
		return nil, err
	}
	type prov struct {
		key, model, voice, onBudget string
		enabled                     bool
		cost, budget                int64
		ciphertext                  []byte
	}
	var provs []prov
	for rows.Next() {
		var p prov
		if err := rows.Scan(&p.key, &p.enabled, &p.model, &p.voice, &p.cost,
			&p.budget, &p.onBudget, &p.ciphertext); err != nil {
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
		if !p.enabled || p.budget <= 0 || p.cost <= 0 || !eligible(p.key, p.model, p.voice) {
			continue
		}
		if len(p.ciphertext) == 0 {
			continue
		}
		apiKey, err := s.cfg.DecryptSecret(p.ciphertext)
		if err != nil || apiKey == "" {
			continue
		}
		if _, err := tx.Exec(ctx, `INSERT INTO provider_daily_spend(spend_date,capability,provider_key)
			VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, today, capability, p.key); err != nil {
			return nil, err
		}
		var spent, reserved int64
		if err := tx.QueryRow(ctx, `SELECT spent_micro_usd,reserved_micro_usd FROM provider_daily_spend
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3 FOR UPDATE`,
			today, capability, p.key).Scan(&spent, &reserved); err != nil {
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
			today, capability, p.key, p.cost); err != nil {
			return nil, err
		}
		return &speechProviderCfg{key: p.key, model: p.model, voice: p.voice,
			estCost: p.cost, spendDate: today, apiKey: apiKey}, nil
	}
	if budgetBlocked {
		return nil, errf(http.StatusServiceUnavailable, "PROVIDER_BUDGET_EXHAUSTED",
			"The daily provider budget is reached and no fallback is within budget")
	}
	return nil, errf(http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
		"This feature is not available yet (provider disabled or not configured)")
}

// checkSpeechConsent enforces AI-processing consent (and recording
// consent for pronunciation) BEFORE any provider routing, so a
// learner without consent gets the consent prompt, never a bare
// provider 503 that hides what they must agree to.
func (s *Server) checkSpeechConsent(ctx context.Context, tx pgx.Tx, userID string,
	needRecording bool, lang string) error {
	// AI-processing consent (same registry as text tutor).
	var granted bool
	var version string
	err := tx.QueryRow(ctx, `SELECT granted,policy_version FROM consents WHERE user_id=$1 AND kind=$2
		ORDER BY recorded_at DESC LIMIT 1`, userID, aiConsentKind).Scan(&granted, &version)
	if isNoRows(err) {
		granted, err = false, nil
	}
	if err != nil {
		return err
	}
	if !granted || version != aiPolicyVersion {
		return &apiErr{http.StatusForbidden, "CONSENT_REQUIRED",
			"AI processing consent is required for this feature",
			map[string]any{"kind": aiConsentKind, "policyVersion": aiPolicyVersion, "policyText": aiPolicyTextFor(lang)}}
	}
	if needRecording {
		ok, err := hasRecordingConsent(ctx, tx, userID)
		if err != nil {
			return err
		}
		if !ok {
			return &apiErr{http.StatusForbidden, "CONSENT_REQUIRED",
				"Recording consent is required for pronunciation assessment",
				map[string]any{"kind": "recording", "policyVersion": recordingPolicyVersion, "policyText": recordingPolicyTextFor(lang)}}
		}
	}
	return nil
}

// beginSpeechUsage: daily quota claim + pending usage row, all in
// the reservation transaction (parallel requests count it). Consent
// is checked earlier by checkSpeechConsent, before provider routing.
func (s *Server) beginSpeechUsage(ctx context.Context, tx pgx.Tx, userID, capability, idem string,
	cfg *speechProviderCfg) error {
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		return err
	}
	premium, err := s.isPremiumUser(ctx, tx, userID)
	if err != nil {
		return err
	}
	limit := speechQuotaLimit(capability, premium)
	var used int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM ai_usage_events
		WHERE user_id=$1 AND kind=$2 AND status IN ('pending','completed')
		AND created_at >= date_trunc('day', now())`, userID, capability).Scan(&used); err != nil {
		return err
	}
	if used >= limit {
		reset := s.now().UTC().Truncate(24*time.Hour).AddDate(0, 0, 1)
		return &apiErr{http.StatusForbidden, "QUOTA_EXHAUSTED",
			"Today's quota for this feature is used up",
			map[string]any{"feature": capability, "limit": limit, "used": used,
				"resetDate": reset.Format("2006-01-02")}}
	}
	cfg.usageID = platform.NewUUID()
	var idemKey any
	if idem != "" {
		idemKey = idem
	}
	_, err = tx.Exec(ctx, `INSERT INTO ai_usage_events
		(id,user_id,capability,provider_key,model,kind,status,reserved_micro_usd,spend_date,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9)`,
		cfg.usageID, userID, capability, cfg.key, cfg.model, capability,
		cfg.estCost, cfg.spendDate, idemKey)
	return err
}

func (s *Server) settleSpeech(ctx context.Context, capability string, cfg *speechProviderCfg,
	success bool, response []byte) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	spent := int64(0)
	status := "failed"
	if success {
		spent = cfg.estCost
		status = "completed"
	}
	if _, err := tx.Exec(ctx, `UPDATE provider_daily_spend
		SET spent_micro_usd=spent_micro_usd+$4,
		    reserved_micro_usd=GREATEST(0,reserved_micro_usd-$5)
		WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
		cfg.spendDate, capability, cfg.key, spent, cfg.estCost); err != nil {
		return
	}
	var resp any
	if response != nil {
		resp = response
	}
	if _, err := tx.Exec(ctx, `UPDATE ai_usage_events SET status=$2,
		est_cost_micro_usd=$3,response=COALESCE($4,response)
		WHERE id=$1 AND status='pending'`, cfg.usageID, status, spent, resp); err != nil {
		return
	}
	_ = tx.Commit(ctx)
}

// lookupSpeechIdem mirrors lookupTextUsageIdem for speech kinds.
func (s *Server) lookupSpeechIdem(ctx context.Context, tx pgx.Tx, userID, kind, idem string) ([]byte, bool, error) {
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
		return response, true, nil
	case "pending":
		return nil, true, nil
	default:
		if _, err := tx.Exec(ctx, `DELETE FROM ai_usage_events WHERE id=$1`, id); err != nil {
			return nil, false, err
		}
		return nil, false, nil
	}
}

// --- POST /v1/pronunciation/assess ---

func (s *Server) assessPronunciation(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	if !s.rl.allow("pron:"+userID, 20, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
		return
	}
	var req struct {
		PhraseID      string `json:"phraseId"`
		ReferenceText string `json:"referenceText"`
		AudioBase64   string `json:"audioBase64"` // PCM s16le 16 kHz mono
	}
	if !decodeLarge(w, r, &req) {
		return
	}
	pcm, err := base64.StdEncoding.DecodeString(req.AudioBase64)
	if err != nil || len(pcm) < 3200 || len(pcm)%2 != 0 || len(pcm) > maxPronSeconds*32000 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"audioBase64 must be PCM s16le 16kHz mono, 0.1-30 seconds", nil)
		return
	}
	ctx := r.Context()
	reference := strings.TrimSpace(req.ReferenceText)
	if req.PhraseID != "" {
		var text string
		err := s.pool.QueryRow(ctx, `SELECT phrase FROM pronunciation_phrases
			WHERE slug=$1 AND status='published'`, req.PhraseID).Scan(&text)
		if isNoRows(err) {
			writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Pronunciation phrase not found", nil)
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		reference = text
	}
	if reference == "" || utf8.RuneCountInString(reference) > 500 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"referenceText or phraseId is required (max 500 chars)", nil)
		return
	}
	idem := r.Header.Get("Idempotency-Key")
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if resp, handled, err := s.lookupSpeechIdem(ctx, tx, userID, pronCapability, idem); err != nil {
		s.fail(w, r, err)
		return
	} else if handled {
		_ = tx.Commit(ctx)
		if resp == nil {
			writeErr(w, r, http.StatusConflict, "CONFLICT", "Request already in progress", nil)
			return
		}
		writeRawJSON(w, http.StatusOK, resp)
		return
	}
	if err := s.checkSpeechConsent(ctx, tx, userID, true, requestLang(r)); err != nil {
		s.fail(w, r, err)
		return
	}
	cfg, err := s.reserveSpeechBudget(ctx, tx, pronCapability,
		func(key, model, voice string) bool {
			a, ok := s.adapters.Pronunciation(key)
			return ok && a.ValidModel(model)
		})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.beginSpeechUsage(ctx, tx, userID, pronCapability, idem, cfg); err != nil {
		// Rollback releases the budget fence with the transaction.
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	adapter, _ := s.adapters.Pronunciation(cfg.key)
	result, err := adapter.Assess(ctx, voiceprovider.Config{
		ProviderKey: cfg.key, Model: cfg.model, Voice: cfg.voice, APIKey: cfg.apiKey,
	}, reference, pcm)
	if err != nil {
		s.settleSpeech(ctx, pronCapability, cfg, false, nil)
		s.log.Warn("pronunciation provider failed", "provider", cfg.key, "err", err.Error())
		writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
			"Pronunciation assessment is temporarily unavailable", nil)
		return
	}
	// Real practice event: activity + streak + scored pronunciation
	// mastery evidence; +5 XP once per day for a score >= 60.
	score := clampScorePercent(result.PronScore)
	xpAmount := 0
	if score >= 60 {
		xpAmount = 5
	}
	phraseKey := req.PhraseID
	if phraseKey == "" {
		phraseKey = practiceRefKey(reference)
	}
	xpEarned := s.recordPracticeActivity(ctx, userID, "pronunciation",
		"pron:"+phraseKey, "Pronunciation practice",
		len(pcm)/32000, &score, "pronunciation",
		"pronunciation_practice", xpAmount, "")
	out := map[string]any{
		"referenceText": reference, "result": result, "xpEarned": xpEarned,
	}
	raw, _ := json.Marshal(out)
	s.settleSpeech(ctx, pronCapability, cfg, true, raw)
	writeRawJSON(w, http.StatusOK, raw)
}

// --- POST /v1/tts/synthesize ---

func (s *Server) synthesizeTTS(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	if !s.rl.allow("tts:"+userID, 30, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many requests", nil)
		return
	}
	var req struct {
		Text string `json:"text"`
	}
	if !decode(w, r, &req) {
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" || utf8.RuneCountInString(text) > maxTTSChars {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"text is required (max 1000 chars)", nil)
		return
	}
	ctx := r.Context()
	idem := r.Header.Get("Idempotency-Key")
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if resp, handled, err := s.lookupSpeechIdem(ctx, tx, userID, ttsCapability, idem); err != nil {
		s.fail(w, r, err)
		return
	} else if handled {
		_ = tx.Commit(ctx)
		if resp == nil {
			writeErr(w, r, http.StatusConflict, "CONFLICT", "Request already in progress", nil)
			return
		}
		writeRawJSON(w, http.StatusOK, resp)
		return
	}
	if err := s.checkSpeechConsent(ctx, tx, userID, false, requestLang(r)); err != nil {
		s.fail(w, r, err)
		return
	}
	cfg, err := s.reserveSpeechBudget(ctx, tx, ttsCapability,
		func(key, model, voice string) bool {
			a, ok := s.adapters.TTS(key)
			return ok && a.ValidModel(model) && voice != ""
		})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.beginSpeechUsage(ctx, tx, userID, ttsCapability, idem, cfg); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	adapter, _ := s.adapters.TTS(cfg.key)
	audio, err := adapter.Synthesize(ctx, voiceprovider.Config{
		ProviderKey: cfg.key, Model: cfg.model, Voice: cfg.voice, APIKey: cfg.apiKey,
	}, text)
	if err != nil {
		s.settleSpeech(ctx, ttsCapability, cfg, false, nil)
		s.log.Warn("tts provider failed", "provider", cfg.key, "err", err.Error())
		writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
			"Text to speech is temporarily unavailable", nil)
		return
	}
	out := map[string]any{
		"audioBase64": base64.StdEncoding.EncodeToString(audio),
		"audio": map[string]any{
			"sampleRateHz": 24000, "encoding": "pcm_s16le", "channels": 1,
			"durationMs": len(audio) / 2 * 1000 / 24000,
		},
	}
	raw, _ := json.Marshal(out)
	s.settleSpeech(ctx, ttsCapability, cfg, true, raw)
	writeRawJSON(w, http.StatusOK, raw)
}

func writeRawJSON(w http.ResponseWriter, status int, raw []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(raw)
}

// decodeLarge allows the base64 audio payload (30 s PCM16k ~1.3 MB
// base64) while keeping a hard cap.
func decodeLarge(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid request body", nil)
		return false
	}
	return true
}
