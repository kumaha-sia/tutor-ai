package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// Voice live sessions (docs/bmad/08..10): consent -> atomic reservation
// reusing the quota engine -> single-use stream token -> WebSocket proxy
// to the provider adapter -> server-measured settle. The provider key,
// provider name and model never appear in a mobile response.

const (
	voiceCapability        = "realtime_conversation"
	promptTemplateVersion  = "lerivo-tutor-v1"
	recordingPolicyVersion = "recording-v2"
	analyticsPolicyVersion = "analytics-v2"
	analyticsPolicyText    = "Usage analytics linked to your account (pseudonymous, not anonymous) help us see which lessons and features are used. " +
		"No lesson answers, transcripts, or recordings are included. Off unless you turn it on."
	analyticsPolicyTextID = "Analitik penggunaan yang terikat ke akunmu (pseudonim, bukan anonim) membantu kami melihat pelajaran dan fitur yang dipakai. " +
		"Tidak termasuk jawaban pelajaran, transkrip, atau rekaman. Mati kecuali kamu menyalakannya."
	marketingPolicyVersion = "marketing-v2"
	marketingPolicyText    = "Product update emails and push notifications about new LERIVO features and lessons. " +
		"Separate opt-in, off by default, and you can turn it off any time."
	marketingPolicyTextID = "Email dan notifikasi push info produk tentang fitur dan pelajaran baru LERIVO. " +
		"Pilihan terpisah, mati secara bawaan, dan bisa dimatikan kapan saja."
	recordingPolicyText = "Your microphone audio in live voice sessions and pronunciation practice is sent to the AI provider for processing and is not stored by LERIVO. " +
		"The live-session transcript and your pronunciation scores are stored with your account until you delete them. " +
		"Live sessions use voice quota based on the active duration measured by the server. " +
		"You can turn this off any time; turning it off ends a live session in progress."
	recordingPolicyTextID = "Audio mikrofonmu di sesi suara langsung dan latihan pengucapan dikirim ke penyedia AI untuk diproses dan tidak disimpan oleh LERIVO. " +
		"Transkrip sesi langsung dan skor pengucapanmu disimpan di akunmu sampai kamu menghapusnya. " +
		"Sesi langsung memakai kuota suara berdasarkan durasi aktif yang diukur server. " +
		"Kamu bisa mematikannya kapan saja; mematikannya mengakhiri sesi langsung yang sedang berjalan."
)

func recordingPolicyTextFor(lang string) string {
	return pick(lang, recordingPolicyTextID, recordingPolicyText)
}

var validCorrectionStyles = map[string]bool{"gentle": true, "balanced": true, "strict": true}

type voiceSetup struct {
	Difficulty      string `json:"difficulty"`
	CorrectionStyle string `json:"correctionStyle"`
	// PF08-S1: setup choices the learner actually picked. They enter
	// the tutor instruction; before this they were cosmetic chips.
	Style        string `json:"style"`
	VoicePersona string `json:"voicePersona"`
	Accent       string `json:"accent"`
	ModeID       string `json:"modeId"`
	ScenarioID   string `json:"scenarioId"`
	Context      string `json:"context"`
	LearnerRole  string `json:"learnerRole"`
	TutorRole    string `json:"tutorRole"`
	Objective    string `json:"objective"`
	OpeningLine  string `json:"openingLine"`
}

func tutorInstruction(setup voiceSetup) string {
	difficulty, correctionStyle := setup.Difficulty, setup.CorrectionStyle
	style := map[string]string{
		"gentle":   "Correct mistakes gently and only when they block meaning; praise effort often.",
		"balanced": "Correct important mistakes briefly, then keep the conversation flowing.",
		"strict":   "Correct every mistake you notice, briefly, and ask the learner to repeat the corrected sentence.",
	}[correctionStyle]
	persona := map[string]string{
		"Warm":      "Speak in a warm, encouraging tone.",
		"Calm":      "Speak in a calm, unhurried tone.",
		"Energetic": "Speak in an energetic, upbeat tone.",
	}[setup.VoicePersona]
	accent := ""
	if setup.Accent != "" {
		accent = fmt.Sprintf(" Use %s English pronunciation and vocabulary as the model.", setup.Accent)
	}
	flow := "Lead the conversation with questions and hints (guided practice)."
	if setup.Style == "free-flow" {
		flow = "Let the learner lead the topics and follow their direction (free-flow practice); only steer when they stall."
	}
	base := fmt.Sprintf("You are Leri, a friendly English speaking tutor for an Indonesian learner "+
		"at CEFR level %s. Speak English at that level, in short sentences. %s %s%s %s "+
		"Ask one question at a time and keep replies to one or two sentences so the learner talks most. "+
		"If the learner is stuck, offer a simple example sentence. "+
		"When the session is about to end, wrap up warmly in one sentence.",
		difficulty, style, persona, accent, flow)
	if setup.ScenarioID != "" {
		base += fmt.Sprintf(" Scenario: %s You play the role of %s; the learner plays %s. "+
			"Objective: %s Stay in role and start by greeting the learner in character, e.g. \"%s\"",
			setup.Context, setup.TutorRole, setup.LearnerRole, setup.Objective, setup.OpeningLine)
	}
	return base
}

// --- consent ---

// consentPolicyVersion is the single registry of consent kinds the
// server really records (QA32 S1: analytics/marketing toggles must
// persist, never fail silently behind an ON switch).
func consentPolicyVersion(kind string) (string, bool) {
	switch kind {
	case "recording":
		return recordingPolicyVersion, true
	case aiConsentKind:
		return aiPolicyVersion, true
	case "analytics":
		return analyticsPolicyVersion, true
	case "marketing":
		return marketingPolicyVersion, true
	}
	return "", false
}

func (s *Server) postConsent(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Kind          string `json:"kind"`
		Granted       bool   `json:"granted"`
		PolicyVersion string `json:"policyVersion"`
	}
	if !decode(w, r, &req) {
		return
	}
	currentVersion, known := consentPolicyVersion(req.Kind)
	if !known {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown consent kind", nil)
		return
	}
	if req.PolicyVersion == "" {
		req.PolicyVersion = currentVersion
	} else if req.PolicyVersion != currentVersion {
		// Consent recorded against a stale policy text is not consent
		// to the current one.
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"policyVersion does not match the current policy", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO consents(id,user_id,kind,granted,policy_version,source)
		VALUES($1,$2,$3,$4,$5,'mobile')`,
		platform.NewUUID(), claims(r).Subject, req.Kind, req.Granted, req.PolicyVersion); err != nil {
		s.fail(w, r, err)
		return
	}
	if req.Kind == "marketing" {
		// M1 satu sumber: marketing consent menulis pref
		// productUpdates yang sama di transaksi yang sama.
		if _, err := tx.Exec(ctx, `INSERT INTO user_preferences(user_id,prefs)
			VALUES($1, jsonb_build_object('notifications',
				jsonb_build_object('productUpdates', $2::boolean)))
			ON CONFLICT (user_id) DO UPDATE SET
				prefs = jsonb_set(
					jsonb_set(user_preferences.prefs, '{notifications}',
						COALESCE(user_preferences.prefs->'notifications', '{}'::jsonb), true),
					'{notifications,productUpdates}', to_jsonb($2::boolean), true),
				updated_at=now()`,
			claims(r).Subject, req.Granted); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	// Revoking recording consent cuts the learner's live voice
	// session immediately; reserved sessions then fail the consent
	// re-check at replay/connect.
	if req.Kind == "recording" && !req.Granted {
		if killed := s.live.killUser(claims(r).Subject); killed > 0 {
			s.log.Info("recording consent revoked: live sessions cut",
				"user_id", claims(r).Subject, "sessions", killed)
		}
	}
	s.getConsents(w, r)
}

func (s *Server) getConsents(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT DISTINCT ON (kind) kind,granted,policy_version,recorded_at
		FROM consents WHERE user_id=$1 ORDER BY kind,recorded_at DESC`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var kind, version string
		var granted bool
		var at time.Time
		if err := rows.Scan(&kind, &granted, &version, &at); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"kind": kind, "granted": granted,
			"policyVersion": version, "recordedAt": iso(at)})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	lang := requestLang(r)
	writeJSON(w, http.StatusOK, map[string]any{
		"consents": items,
		"recordingPolicy": map[string]any{
			"version": recordingPolicyVersion, "text": recordingPolicyTextFor(lang),
		},
		"aiProcessingPolicy": map[string]any{
			"version": aiPolicyVersion, "text": aiPolicyTextFor(lang),
		},
		"analyticsPolicy": map[string]any{
			"version": analyticsPolicyVersion,
			"text":    pick(lang, analyticsPolicyTextID, analyticsPolicyText),
		},
		"marketingPolicy": map[string]any{
			"version": marketingPolicyVersion,
			"text":    pick(lang, marketingPolicyTextID, marketingPolicyText),
		},
	})
}

// hasRecordingConsent accepts a tx or the pool (rowQuerier).
func hasRecordingConsent(ctx context.Context, tx rowQuerier, userID string) (bool, error) {
	var granted bool
	var version string
	err := tx.QueryRow(ctx, `SELECT granted,policy_version FROM consents WHERE user_id=$1 AND kind='recording'
		ORDER BY recorded_at DESC LIMIT 1`, userID).Scan(&granted, &version)
	if err == nil && version != recordingPolicyVersion {
		return false, nil // consent to an older policy text does not carry over
	}
	if isNoRows(err) {
		return false, nil
	}
	return granted, err
}

// --- create session ---

type voiceSessionRow struct {
	ID, UserID, ReservationID, ProviderKey, Model, Voice, Status, EndReason string
	ReservedSeconds                                                         int
	StartedAt, EndedAt                                                      *time.Time
	ActiveSeconds                                                           int
	SettledSeconds                                                          *int
	TokenExpiresAt                                                          time.Time
	TokenUsedAt                                                             *time.Time
}

type createSessionReq struct {
	Difficulty       string `json:"difficulty"`
	CorrectionStyle  string `json:"correctionStyle"`
	Style            string `json:"style"`
	VoicePersona     string `json:"voicePersona"`
	Accent           string `json:"accent"`
	RequestedSeconds int    `json:"requestedSeconds"`
	ModeID           string `json:"modeId"`
	ScenarioID       string `json:"scenarioId"`
}

func (s *Server) createVoiceSession(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	if !s.rl.allow("voice-create:"+userID, 10, time.Minute, s.now()) ||
		!s.rl.allow("voice-create-ip:"+s.clientIP(r), 30, time.Minute, s.now()) {
		w.Header().Set("Retry-After", "60")
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many session requests", nil)
		return
	}
	idem := r.Header.Get("Idempotency-Key")
	if idem == "" {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Idempotency-Key is required", nil)
		return
	}
	var req createSessionReq
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	if req.Difficulty != "" && !validLevels[req.Difficulty] {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "difficulty must be a CEFR level", nil)
		return
	}
	if req.CorrectionStyle == "" {
		req.CorrectionStyle = "balanced"
	}
	if !validCorrectionStyles[req.CorrectionStyle] {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown correction style", nil)
		return
	}
	if req.Style == "" {
		req.Style = "guided"
	}
	if req.Style != "guided" && req.Style != "free-flow" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown session style", nil)
		return
	}
	if req.VoicePersona == "" {
		req.VoicePersona = "Warm"
	}
	if req.VoicePersona != "Warm" && req.VoicePersona != "Calm" && req.VoicePersona != "Energetic" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown voice persona", nil)
		return
	}
	if req.Accent == "" {
		req.Accent = "American"
	}
	if req.Accent != "American" && req.Accent != "British" && req.Accent != "Australian" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown accent", nil)
		return
	}
	if req.RequestedSeconds < 0 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "requestedSeconds must not be negative", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	ent, err := ensureEntitlement(ctx, tx, userID, s.now()) // locks user row
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// Expire stale reservations before replay (audit 47 H4): a
	// replay must never resurrect or extend a reservation whose
	// original deadline has passed.
	if err := s.expireStale(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	// Idempotent replay: same key returns the same session; if it
	// never connected, a fresh stream token replaces the old one.
	// The reservation deadline is absolute from creation: replay
	// rotates the token but never extends quota_reservations
	// .expires_at, and consent/provider state are re-checked so a
	// revoked consent or kill switch cannot be bypassed by replay.
	var existing voiceSessionRow
	var reservationExpires time.Time
	err = tx.QueryRow(ctx, `SELECT vs.id,vs.reservation_id,vs.status,qr.reserved_seconds,
		vs.stream_token_expires_at,vs.stream_token_used_at,vs.provider_key,qr.expires_at
		FROM voice_sessions vs JOIN quota_reservations qr ON qr.id=vs.reservation_id
		WHERE vs.user_id=$1 AND vs.idempotency_key=$2`, userID, idem).
		Scan(&existing.ID, &existing.ReservationID, &existing.Status,
			&existing.ReservedSeconds, &existing.TokenExpiresAt, &existing.TokenUsedAt,
			&existing.ProviderKey, &reservationExpires)
	if err == nil {
		token := ""
		expires := existing.TokenExpiresAt
		if existing.Status == "reserved" && existing.TokenUsedAt == nil {
			consent, err := hasRecordingConsent(ctx, tx, userID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if !consent {
				writeErr(w, r, http.StatusForbidden, "CONSENT_REQUIRED",
					"Recording consent is required before your first voice session", map[string]any{"kind": "recording"})
				return
			}
			var providerEnabled bool
			err = tx.QueryRow(ctx, `SELECT enabled FROM provider_configs
				WHERE capability=$1 AND provider_key=$2`,
				voiceCapability, existing.ProviderKey).Scan(&providerEnabled)
			if err != nil || !providerEnabled {
				writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
					"Voice provider is currently disabled", nil)
				return
			}
			token = platform.RandomToken("vst_")
			expires = s.now().Add(s.streamTokenTTL)
			if expires.After(reservationExpires) {
				expires = reservationExpires
			}
			if _, err := tx.Exec(ctx, `UPDATE voice_sessions SET stream_token_hash=$2,
				stream_token_expires_at=$3,updated_at=now() WHERE id=$1`,
				existing.ID, platform.HashToken(token), expires); err != nil {
				s.fail(w, r, err)
				return
			}
		}
		q, err := quotaOf(ctx, tx, ent.ID)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		out := s.sessionCreatedJSON(r, existing.ID, existing.ReservationID,
			token, expires, existing.ReservedSeconds, q, ent)
		out["status"] = existing.Status
		out["idempotentReplay"] = true
		writeJSON(w, http.StatusOK, out)
		return
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	consent, err := hasRecordingConsent(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !consent {
		writeErr(w, r, http.StatusForbidden, "CONSENT_REQUIRED",
			"Recording consent is required before your first voice session", map[string]any{"kind": "recording"})
		return
	}
	// Mode/scenario setup is stored and really used in the prompt;
	// Pro modes are enforced server-side.
	scenario := voiceSetup{}
	if req.ModeID != "" {
		var proOnly bool
		err := tx.QueryRow(ctx, `SELECT pro_only FROM tutor_modes WHERE slug=$1 AND status='published'`,
			req.ModeID).Scan(&proOnly)
		if isNoRows(err) {
			s.fail(w, r, validationErr(map[string]string{"modeId": "Unknown mode"}))
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if proOnly && ent.PlanSlug == "free" {
			writeErr(w, r, http.StatusForbidden, "PRO_REQUIRED", "This tutor mode is Premium only", nil)
			return
		}
	}
	if req.ScenarioID != "" {
		var modeSlug string
		err := tx.QueryRow(ctx, `SELECT mode_slug,context,learner_role,tutor_role,objective,opening_line
			FROM tutor_scenarios WHERE slug=$1 AND status='published'`, req.ScenarioID).
			Scan(&modeSlug, &scenario.Context, &scenario.LearnerRole, &scenario.TutorRole,
				&scenario.Objective, &scenario.OpeningLine)
		if isNoRows(err) {
			s.fail(w, r, validationErr(map[string]string{"scenarioId": "Unknown scenario"}))
			return
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		// The scenario's own mode is gated too, even when the client
		// named a different (free) mode alongside a Pro scenario.
		var scenProOnly bool
		_ = tx.QueryRow(ctx, `SELECT pro_only FROM tutor_modes WHERE slug=$1`, modeSlug).Scan(&scenProOnly)
		if scenProOnly && ent.PlanSlug == "free" {
			writeErr(w, r, http.StatusForbidden, "PRO_REQUIRED", "This tutor mode is Premium only", nil)
			return
		}
		if req.ModeID == "" {
			req.ModeID = modeSlug
		}
	}
	if err := s.expireStale(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	var activeID string
	err = tx.QueryRow(ctx, `SELECT id FROM quota_reservations WHERE user_id=$1 AND status='active'`, userID).Scan(&activeID)
	if err == nil {
		writeErr(w, r, http.StatusConflict, "SESSION_ALREADY_ACTIVE", "Another session is still active",
			map[string]any{"reservationId": activeID})
		return
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	q, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	want := maxSessionSeconds
	if req.RequestedSeconds > 0 && req.RequestedSeconds < want {
		want = req.RequestedSeconds
	}
	reserve := want
	if q.Available < reserve {
		reserve = q.Available
	}
	if reserve < s.minSessionSecs {
		writeErr(w, r, http.StatusForbidden, "QUOTA_EXHAUSTED", "Voice quota for this period is used up",
			map[string]any{"feature": "voice_seconds", "availableSeconds": q.Available,
				"resetDate": voiceResetDate(ent, s.now())})
		return
	}
	if req.Difficulty == "" {
		var selfLevel string
		_ = tx.QueryRow(ctx, `SELECT self_level FROM learner_profiles WHERE user_id=$1`, userID).Scan(&selfLevel)
		if validLevels[selfLevel] {
			req.Difficulty = selfLevel
		} else {
			req.Difficulty = "A1"
		}
	}
	// Routing: priority order, only enabled + adapter-registered +
	// valid model + key present + daily budget > 0, inside the budget
	// fence. Anything else is refused honestly, never faked.
	type prov struct {
		key, model, voice, onBudget string
		enabled, hasKey             bool
		cost, budget                int64
	}
	rows, err := tx.Query(ctx, `SELECT provider_key,enabled,model,voice,
		cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded,
		api_key_ciphertext IS NOT NULL
		FROM provider_configs WHERE capability=$1 ORDER BY priority,provider_key FOR UPDATE`,
		voiceCapability)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var provs []prov
	for rows.Next() {
		var p prov
		if err := rows.Scan(&p.key, &p.enabled, &p.model, &p.voice, &p.cost,
			&p.budget, &p.onBudget, &p.hasKey); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		provs = append(provs, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	today := s.now().UTC().Truncate(24 * time.Hour)
	var chosen *prov
	var estCost int64
	budgetBlocked := false
	var skipReasons []string
	for i := range provs {
		p := &provs[i]
		adapter, hasAdapter := s.adapters.Get(p.key)
		hasKey := p.hasKey || (p.key == "gemini_live" && s.cfg.GeminiAPIKey != "")
		switch {
		case !p.enabled:
			skipReasons = append(skipReasons, p.key+":disabled")
			continue
		case !hasAdapter:
			skipReasons = append(skipReasons, p.key+":no_adapter")
			continue
		case !adapter.ValidModel(p.model):
			skipReasons = append(skipReasons, p.key+":invalid_model")
			continue
		case !hasKey:
			skipReasons = append(skipReasons, p.key+":no_api_key")
			continue
		case p.budget <= 0:
			skipReasons = append(skipReasons, p.key+":no_daily_budget")
			continue
		case p.cost <= 0:
			skipReasons = append(skipReasons, p.key+":no_cost")
			continue
		}
		est := int64(reserve) * p.cost / 60
		if _, err := tx.Exec(ctx, `INSERT INTO provider_daily_spend(spend_date,capability,provider_key)
			VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, today, voiceCapability, p.key); err != nil {
			s.fail(w, r, err)
			return
		}
		var spent, reservedCost int64
		if err := tx.QueryRow(ctx, `SELECT spent_micro_usd,reserved_micro_usd FROM provider_daily_spend
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3 FOR UPDATE`,
			today, voiceCapability, p.key).Scan(&spent, &reservedCost); err != nil {
			s.fail(w, r, err)
			return
		}
		if spent+reservedCost+est <= p.budget {
			chosen, estCost = p, est
			break
		}
		budgetBlocked = true
		skipReasons = append(skipReasons, p.key+":over_daily_budget")
		if p.onBudget == "reject" {
			break
		}
	}
	if chosen == nil {
		s.log.Warn("voice session refused: no eligible provider",
			"request_id", requestID(r), "reasons", strings.Join(skipReasons, ","))
		if budgetBlocked {
			writeErr(w, r, http.StatusServiceUnavailable, "PROVIDER_BUDGET_EXHAUSTED",
				"The daily provider budget is reached and no fallback is within budget", nil)
		} else {
			writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
				"The voice tutor is not available yet (provider disabled or not configured)", nil)
		}
		return // no ledger entry written
	}
	token := platform.RandomToken("vst_")
	tokenExpires := s.now().Add(s.streamTokenTTL)
	res := &reservation{
		ID: platform.NewUUID(), UserID: userID, EntitlementID: ent.ID,
		Capability: voiceCapability, ProviderKey: chosen.key, Status: "active",
		ReservedSeconds: reserve, EstCostMicro: estCost, SpendDate: today,
		HeartbeatAt: s.now(), ExpiresAt: tokenExpires, CreatedAt: s.now(),
	}
	if _, err := tx.Exec(ctx, `INSERT INTO quota_reservations
		(id,user_id,entitlement_id,capability,provider_key,reserved_seconds,est_cost_micro_usd,spend_date,heartbeat_at,expires_at,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
		res.ID, userID, ent.ID, res.Capability, res.ProviderKey, reserve, estCost, today,
		res.HeartbeatAt, res.ExpiresAt, "voice:"+idem); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := ledgerInsert(ctx, tx, userID, ent.ID, res.ID, "reserve", reserve,
		"reserve:"+res.ID, "reservasi sesi voice live"); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE provider_daily_spend SET reserved_micro_usd=reserved_micro_usd+$4
		WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
		today, voiceCapability, chosen.key, estCost); err != nil {
		s.fail(w, r, err)
		return
	}
	sessionID := platform.NewUUID()
	scenario.Difficulty = req.Difficulty
	scenario.CorrectionStyle = req.CorrectionStyle
	scenario.Style = req.Style
	scenario.VoicePersona = req.VoicePersona
	scenario.Accent = req.Accent
	scenario.ModeID = req.ModeID
	scenario.ScenarioID = req.ScenarioID
	setup, _ := json.Marshal(scenario)
	if _, err := tx.Exec(ctx, `INSERT INTO voice_sessions
		(id,user_id,reservation_id,capability,provider_key,model,voice,
		 prompt_template_version,setup,stream_token_hash,stream_token_expires_at,idempotency_key,
		 cost_per_minute_micro_usd)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
		sessionID, userID, res.ID, voiceCapability, chosen.key, chosen.model, chosen.voice,
		promptTemplateVersion, setup, platform.HashToken(token), tokenExpires, idem,
		chosen.cost); err != nil {
		s.fail(w, r, err)
		return
	}
	q2, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, s.sessionCreatedJSON(r, sessionID, res.ID,
		token, tokenExpires, reserve, q2, ent))
}

func (s *Server) sessionCreatedJSON(r *http.Request, sessionID, reservationID, token string,
	tokenExpires time.Time, reserved int, q quotaState, ent *entitlement) map[string]any {
	scheme := "ws"
	if r.TLS != nil || s.forwardedProto(r) == "https" {
		scheme = "wss"
	}
	out := map[string]any{
		"sessionId": sessionID, "reservationId": reservationID,
		"streamUrl":            scheme + "://" + r.Host + "/v1/voice/sessions/" + sessionID + "/stream",
		"streamTokenExpiresAt": iso(tokenExpires),
		"reservedSeconds":      reserved,
		"maxDurationSeconds":   reserved,
		"quota": map[string]any{
			"availableSeconds": q.Available,
			"resetDate":        voiceResetDate(ent, s.now()),
		},
		"audio": map[string]any{
			"inputSampleRateHz": 16000, "outputSampleRateHz": 24000,
			"encoding": "pcm_s16le", "channels": 1,
		},
	}
	if token != "" {
		out["streamToken"] = token
	}
	return out
}

// --- get session result ---

// voiceAvailability reports whether a live session could start right
// now (PF08-S2): an enabled provider with adapter, valid model, key,
// and daily-budget headroom for a minimum session. No provider name,
// model, or key material leaks; the Ready screen uses this instead of
// claiming "Leri is ready" and failing only after Start.
func (s *Server) voiceAvailability(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.pool.Query(ctx, `SELECT provider_key,enabled,model,
		cost_per_minute_micro_usd,daily_budget_micro_usd,
		api_key_ciphertext IS NOT NULL
		FROM provider_configs WHERE capability=$1 ORDER BY priority,provider_key`,
		voiceCapability)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type prov struct {
		key, model string
		enabled    bool
		cost       int64
		budget     int64
		hasKey     bool
	}
	var provs []prov
	for rows.Next() {
		var p prov
		if err := rows.Scan(&p.key, &p.enabled, &p.model, &p.cost, &p.budget, &p.hasKey); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		provs = append(provs, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	today := s.now().UTC().Truncate(24 * time.Hour)
	budgetBlocked := false
	for _, p := range provs {
		adapter, hasAdapter := s.adapters.Get(p.key)
		hasKey := p.hasKey || (p.key == "gemini_live" && s.cfg.GeminiAPIKey != "")
		if !p.enabled || !hasAdapter || !adapter.ValidModel(p.model) ||
			!hasKey || p.budget <= 0 || p.cost <= 0 {
			continue
		}
		var spent, reservedCost int64
		_ = s.pool.QueryRow(ctx, `SELECT spent_micro_usd,reserved_micro_usd
			FROM provider_daily_spend
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`,
			today, voiceCapability, p.key).Scan(&spent, &reservedCost)
		if spent+reservedCost+p.cost <= p.budget {
			writeJSON(w, http.StatusOK, map[string]any{
				"available": true, "reason": "ready"})
			return
		}
		budgetBlocked = true
	}
	reason := "not_configured"
	if budgetBlocked {
		reason = "budget_exhausted"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"available": false, "reason": reason})
}

func (s *Server) getVoiceSession(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	// Lazy-expire a reserved session whose stream token lapsed unused.
	var status string
	var tokenExpires time.Time
	err := s.pool.QueryRow(ctx, `SELECT status,stream_token_expires_at FROM voice_sessions
		WHERE id=$1 AND user_id=$2`, id, claims(r).Subject).Scan(&status, &tokenExpires)
	if isNoRows(err) {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Session not found", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if status == "reserved" && s.now().After(tokenExpires) {
		if _, _, err := s.closeVoiceSession(ctx, id, "expired", "expired", 0, -1); err != nil {
			s.log.Error("lazy expire voice session", "session_id", id, "err", err.Error())
		}
	}
	var vs voiceSessionRow
	var entID string
	err = s.pool.QueryRow(ctx, `SELECT vs.id,vs.reservation_id,vs.status,vs.end_reason,
		qr.reserved_seconds,vs.started_at,vs.ended_at,vs.active_seconds,vs.settled_seconds,
		qr.entitlement_id
		FROM voice_sessions vs JOIN quota_reservations qr ON qr.id=vs.reservation_id
		WHERE vs.id=$1 AND vs.user_id=$2`, id, claims(r).Subject).
		Scan(&vs.ID, &vs.ReservationID, &vs.Status, &vs.EndReason, &vs.ReservedSeconds,
			&vs.StartedAt, &vs.EndedAt, &vs.ActiveSeconds, &vs.SettledSeconds, &entID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.pool.Query(ctx, `SELECT speaker,text,started_offset_ms,ended_offset_ms
		FROM voice_transcript_segments WHERE voice_session_id=$1
		ORDER BY started_offset_ms,created_at`, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	transcript := []map[string]any{}
	for rows.Next() {
		var speaker, text string
		var startMs, endMs int64
		if err := rows.Scan(&speaker, &text, &startMs, &endMs); err != nil {
			s.fail(w, r, err)
			return
		}
		transcript = append(transcript, map[string]any{
			"speaker": speaker, "text": text,
			"startedOffsetMs": startMs, "endedOffsetMs": endMs})
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	q, err := quotaOf(ctx, tx, entID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var endsAt time.Time
	var interval string
	_ = tx.QueryRow(ctx, `SELECT e.ends_at,p.billing_interval FROM entitlements e
		JOIN plans p ON p.slug=e.plan_slug WHERE e.id=$1`, entID).Scan(&endsAt, &interval)
	_ = tx.Rollback(ctx)
	out := map[string]any{
		"sessionId": vs.ID, "reservationId": vs.ReservationID,
		"status": vs.Status, "endReason": vs.EndReason,
		"reservedSeconds": vs.ReservedSeconds,
		"activeSeconds":   vs.ActiveSeconds,
		"quota": map[string]any{"availableSeconds": q.Available,
			"resetDate": voiceResetDate(&entitlement{EndsAt: endsAt, Interval: interval}, s.now())},
		"transcript": transcript,
		"audio": map[string]any{"inputSampleRateHz": 16000, "outputSampleRateHz": 24000,
			"encoding": "pcm_s16le", "channels": 1},
	}
	if vs.SettledSeconds != nil {
		out["settledSeconds"] = *vs.SettledSeconds
		out["releasedSeconds"] = vs.ReservedSeconds - *vs.SettledSeconds
	}
	// PF08-R: XP actually awarded for this session (ledger truth,
	// +10 only for >=60s ended/cutoff sessions), so results can say so.
	var xpEarned int
	_ = s.pool.QueryRow(ctx, `SELECT COALESCE(SUM(delta),0) FROM xp_ledger
		WHERE user_id=$1 AND reason='voice_session' AND ref=$2`,
		claims(r).Subject, vs.ID).Scan(&xpEarned)
	out["xpEarned"] = xpEarned
	if vs.StartedAt != nil {
		out["startedAt"] = iso(*vs.StartedAt)
	}
	if vs.EndedAt != nil {
		out["endedAt"] = iso(*vs.EndedAt)
	}
	writeJSON(w, http.StatusOK, out)
}

// --- closing / settle (server-measured only) ---

// closeVoiceSession settles a live session exactly once: quota from the
// server-measured used seconds (capped at the reservation), remainder
// released, provider spend estimate replaced by the duration-based actual.
// costPerMinute < 0 reads the current provider config (reaper path).
func (s *Server) closeVoiceSession(ctx context.Context, sessionID, status, reason string,
	used int, costPerMinute int64) (int, quotaState, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, quotaState{}, err
	}
	defer tx.Rollback(ctx)
	var curStatus, reservationID, sessionUserID string
	var settled *int
	err = tx.QueryRow(ctx, `SELECT status,reservation_id,settled_seconds,user_id FROM voice_sessions
		WHERE id=$1 FOR UPDATE`, sessionID).Scan(&curStatus, &reservationID, &settled, &sessionUserID)
	if err != nil {
		return 0, quotaState{}, err
	}
	res, err := scanReservation(tx.QueryRow(ctx,
		`SELECT `+reservationCols+` FROM quota_reservations WHERE id=$1 FOR UPDATE`, reservationID))
	if err != nil {
		return 0, quotaState{}, err
	}
	if curStatus != "reserved" && curStatus != "active" {
		q, err := quotaOf(ctx, tx, res.EntitlementID)
		if err != nil {
			return 0, quotaState{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return 0, quotaState{}, err
		}
		if settled != nil {
			return *settled, q, nil
		}
		return 0, q, nil
	}
	if used < 0 {
		used = 0
	}
	if used > res.ReservedSeconds {
		used = res.ReservedSeconds
	}
	if costPerMinute < 0 {
		_ = tx.QueryRow(ctx, `SELECT cost_per_minute_micro_usd FROM provider_configs
			WHERE capability=$1 AND provider_key=$2`, res.Capability, res.ProviderKey).Scan(&costPerMinute)
	}
	cost := int64(used) * costPerMinute / 60
	resStatus := "settled"
	switch {
	case status == "cutoff":
		resStatus = "cutoff"
	case used == 0 && (status == "failed" || status == "expired"):
		resStatus = "released"
	}
	if err := closeReservationCost(ctx, tx, res, resStatus, used,
		"settle sesi voice live: "+reason, &cost); err != nil {
		return 0, quotaState{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE voice_sessions SET status=$2,end_reason=$3,
		ended_at=now(),active_seconds=$4,settled_seconds=$4,cost_micro_usd=$5,
		cost_estimated=true,updated_at=now() WHERE id=$1`,
		sessionID, status, reason, used, cost); err != nil {
		return 0, quotaState{}, err
	}
	// Real XP/history for a completed voice session: +10 XP once for
	// sessions of at least 60 active seconds (docs/bmad/20 §7.3).
	if (status == "ended" || status == "cutoff") && used >= 60 {
		xp, err := awardXP(ctx, tx, sessionUserID, 10, "voice_session", sessionID)
		if err != nil {
			return 0, quotaState{}, err
		}
		if err := s.recordActivity(ctx, tx, sessionUserID, "voice", sessionID,
			"Voice session", used, nil, "speaking", xp, ""); err != nil {
			return 0, quotaState{}, err
		}
		if err := s.evaluateMilestones(ctx, tx, sessionUserID); err != nil {
			return 0, quotaState{}, err
		}
	} else if (status == "ended" || status == "cutoff") && used > 0 {
		if err := s.recordActivity(ctx, tx, sessionUserID, "voice", sessionID,
			"Voice session", used, nil, "speaking", 0, ""); err != nil {
			return 0, quotaState{}, err
		}
	}
	// recordingRetention=session-only: transcript dies with the session.
	if _, err := tx.Exec(ctx, `DELETE FROM voice_transcript_segments seg
		USING user_preferences up
		WHERE seg.voice_session_id=$1 AND up.user_id=$2
		AND up.prefs->'privacy'->>'recordingRetention'='session-only'`,
		sessionID, sessionUserID); err != nil {
		return 0, quotaState{}, err
	}
	q, err := quotaOf(ctx, tx, res.EntitlementID)
	if err != nil {
		return 0, quotaState{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, quotaState{}, err
	}
	s.log.Info("voice session closed", "session_id", sessionID, "status", status,
		"reason", reason, "settled_seconds", used, "reserved_seconds", res.ReservedSeconds)
	return used, q, nil
}

// reapOnce closes sessions that can no longer settle themselves:
// reserved sessions whose stream token expired unused (settle 0), and
// active sessions with a stale heartbeat that this process is not
// streaming (orphans after a restart; settle to the last heartbeat).
func (s *Server) reapOnce(ctx context.Context) {
	s.reapTextReservations(ctx)
	s.purgeExpiredExports(ctx)
	s.purgeRetainedTranscripts(ctx)
	s.reapDisabledProviders(ctx)
	rows, err := s.pool.Query(ctx, `SELECT id FROM voice_sessions
		WHERE status='reserved' AND stream_token_expires_at < $1`, s.now())
	if err == nil {
		var ids []string
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		rows.Close()
		for _, id := range ids {
			if _, _, err := s.closeVoiceSession(ctx, id, "expired", "expired", 0, -1); err != nil {
				s.log.Error("reap reserved voice session", "session_id", id, "err", err.Error())
			}
		}
	}
	rows, err = s.pool.Query(ctx, `SELECT vs.id,vs.started_at,qr.heartbeat_at,qr.reserved_seconds
		FROM voice_sessions vs JOIN quota_reservations qr ON qr.id=vs.reservation_id
		WHERE vs.status='active' AND qr.expires_at < $1`, s.now())
	if err != nil {
		return
	}
	type orphan struct {
		id       string
		started  *time.Time
		beat     time.Time
		reserved int
	}
	var orphans []orphan
	for rows.Next() {
		var o orphan
		if rows.Scan(&o.id, &o.started, &o.beat, &o.reserved) == nil {
			orphans = append(orphans, o)
		}
	}
	rows.Close()
	for _, o := range orphans {
		if s.live.has(o.id) {
			continue
		}
		used := 0
		if o.started != nil {
			used = int(math.Ceil(o.beat.Sub(*o.started).Seconds()))
		}
		if _, _, err := s.closeVoiceSession(ctx, o.id, "ended", "heartbeat_expired", used, -1); err != nil {
			s.log.Error("reap orphan voice session", "session_id", o.id, "err", err.Error())
		}
	}
}

// StartBackground runs the voice-session reaper until ctx is done.
// Tick 30 detik yang sama menjalankan scheduler push
// (reminder/streak/review), worker delivery, dan cek receipt Expo.
func (s *Server) StartBackground(ctx context.Context) {
	s.reapOnce(ctx)
	s.processOutbox(ctx)
	s.schedulePushNotifications(ctx)
	s.processPushDeliveries(ctx)
	s.processPushReceipts(ctx)
	s.purgeRetention(ctx)
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	ticks := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.reapOnce(ctx)
			s.processOutbox(ctx)
			s.schedulePushNotifications(ctx)
			s.processPushDeliveries(ctx)
			s.processPushReceipts(ctx)
			ticks++
			if ticks%120 == 0 { // hourly retention sweep
				s.purgeRetention(ctx)
			}
		}
	}
}

// resolveProviderKey returns the key for a live session: the dev env
// override for Gemini wins when configured; otherwise the encrypted
// provider_configs key is decrypted here, server-side only.
func (s *Server) resolveProviderKey(providerKey string, ciphertext []byte) (string, error) {
	if providerKey == "gemini_live" && s.cfg.GeminiAPIKey != "" {
		return s.cfg.GeminiAPIKey, nil
	}
	if len(ciphertext) == 0 {
		return "", fmt.Errorf("Provider API key is not configured yet")
	}
	return s.cfg.DecryptSecret(ciphertext)
}
