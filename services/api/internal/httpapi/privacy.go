package httpapi

// Gelombang 6 (docs/bmad/20 §9): data export as a one-time signed
// download (no pretend email), account deletion as a verified hard
// delete with a PII-free audit tombstone. Support messages (7.4)
// land here too.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// buildExportBundle gathers everything the user owns. Secrets are
// never included: no password hash, no tokens, no provider keys.
func (s *Server) buildExportBundle(ctx context.Context, tx pgx.Tx, userID string) (map[string]any, error) {
	bundle := map[string]any{"exportedAt": iso(s.now()), "formatVersion": 1}
	user, err := s.userJSON(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	bundle["user"] = user
	var answersRaw, prefsRaw []byte
	var displayName, goal, selfLevel, tz, uiLang, status, estimated string
	var daily int
	if err := tx.QueryRow(ctx, `SELECT display_name,goal,self_level,daily_target_minutes,
		timezone,ui_language,onboarding_status,estimated_level,answers
		FROM learner_profiles WHERE user_id=$1`, userID).
		Scan(&displayName, &goal, &selfLevel, &daily, &tz, &uiLang, &status, &estimated, &answersRaw); err != nil {
		return nil, err
	}
	var answers any
	_ = json.Unmarshal(answersRaw, &answers)
	bundle["profile"] = map[string]any{
		"displayName": displayName, "goal": goal, "selfLevel": selfLevel,
		"dailyTargetMinutes": daily, "timezone": tz, "uiLanguage": uiLang,
		"onboardingStatus": onboardingStatusEN(status), "estimatedLevel": estimated, "answers": answers,
	}
	err = tx.QueryRow(ctx, `SELECT prefs FROM user_preferences WHERE user_id=$1`, userID).Scan(&prefsRaw)
	if err == nil {
		var prefs any
		_ = json.Unmarshal(prefsRaw, &prefs)
		bundle["preferences"] = prefs
	} else if isNoRows(err) {
		bundle["preferences"] = map[string]any{}
	} else {
		return nil, err
	}
	queries := []struct {
		key string
		sql string
	}{
		{"consents", `SELECT kind,granted,policy_version,recorded_at FROM consents WHERE user_id=$1 ORDER BY recorded_at`},
		{"xpLedger", `SELECT delta,reason,ref,created_at FROM xp_ledger WHERE user_id=$1 ORDER BY created_at`},
		{"lessonProgress", `SELECT lesson_slug,state,best_score,attempts,current_step,draft_answers,completed_at FROM lesson_progress WHERE user_id=$1`},
		{"lessonAttempts", `SELECT id,lesson_slug,status,score_percent,answers,xp_awarded,started_at,submitted_at FROM attempts WHERE user_id=$1 ORDER BY started_at`},
		{"assessmentAttempts", `SELECT id,type_slug,status,score_percent,estimated_level,skill_scores,result,started_at,submitted_at FROM assessment_attempts WHERE user_id=$1 ORDER BY started_at`},
		{"savedVocabulary", `SELECT vocabulary_id,saved_at FROM saved_vocabulary WHERE user_id=$1`},
		{"vocabularyReviews", `SELECT vocabulary_id,repetitions,lapses,ease_factor,interval_days,due_at,last_grade,last_reviewed_at FROM vocabulary_reviews WHERE user_id=$1`},
		{"vocabularyReviewEvents", `SELECT vocabulary_id,grade,interval_days_after,due_at_after,created_at FROM vocabulary_review_events WHERE user_id=$1 ORDER BY created_at`},
		{"bookmarks", `SELECT lesson_slug,saved_at FROM lesson_bookmarks WHERE user_id=$1`},
		{"writingDrafts", `SELECT lesson_slug,body,updated_at FROM writing_drafts WHERE user_id=$1`},
		{"notifications", `SELECT title,body,kind,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at`},
		// Perangkat push: metadata saja, token tidak pernah diekspor.
		{"pushDevices", `SELECT id,provider,platform,permission,enabled,status,token_last4,last_seen_at,created_at FROM push_devices WHERE user_id=$1 ORDER BY created_at`},
		{"analyticsEvents", `SELECT event_name,properties,created_at FROM analytics_events WHERE user_id=$1 ORDER BY created_at`},
		{"activity", `SELECT kind,ref,title,duration_seconds,score_percent,skill,xp,lesson_slug,created_at FROM learning_activity_events WHERE user_id=$1 ORDER BY created_at`},
		{"milestones", `SELECT milestone_slug,achieved_at FROM user_milestones WHERE user_id=$1`},
		{"paymentOrders", `SELECT plan_slug,provider,provider_order_id,amount_minor,currency,status,payment_type,refund_amount_minor,paid_at,refunded_at,created_at FROM payment_orders WHERE user_id=$1 ORDER BY created_at`},
		{"entitlements", `SELECT plan_slug,source,reason,starts_at,ends_at,cancelled_at,revoked_at FROM entitlements WHERE user_id=$1 ORDER BY starts_at`},
		{"streakFreezes", `SELECT freeze_date,month_key,created_at FROM streak_freezes WHERE user_id=$1 ORDER BY freeze_date`},
		{"quotaLedger", `SELECT kind,seconds,reason,created_at FROM quota_ledger WHERE user_id=$1 ORDER BY created_at`},
		{"sessions", `SELECT device_name,created_at,last_active_at,revoked_at FROM auth_sessions WHERE user_id=$1 ORDER BY created_at`},
		{"supportMessages", `SELECT message,status,created_at FROM support_messages WHERE user_id=$1 ORDER BY created_at`},
		{"contentReports", `SELECT target_type,target_id,reason,created_at FROM content_reports WHERE user_id=$1 ORDER BY created_at`},
		{"aiUsageEvents", `SELECT capability,provider_key,model,kind,status,input_tokens,output_tokens,est_cost_micro_usd,created_at FROM ai_usage_events WHERE user_id=$1 ORDER BY created_at`},
		{"assessmentAnswers", `SELECT aa.attempt_id,aa.question_slug,aa.value,aa.updated_at FROM assessment_answers aa JOIN assessment_attempts a ON a.id=aa.attempt_id WHERE a.user_id=$1 ORDER BY aa.updated_at`},
	}
	for _, q := range queries {
		rows, err := tx.Query(ctx, q.sql, userID)
		if err != nil {
			return nil, err
		}
		items, err := rowsToMaps(rows)
		if err != nil {
			return nil, err
		}
		bundle[q.key] = items
	}
	// Text conversations with messages.
	convRows, err := tx.Query(ctx, `SELECT id,mode_slug,scenario_slug,setup,status,summary,started_at,ended_at
		FROM text_conversations WHERE user_id=$1 ORDER BY started_at`, userID)
	if err != nil {
		return nil, err
	}
	convs, err := rowsToMaps(convRows)
	if err != nil {
		return nil, err
	}
	for _, conv := range convs {
		msgRows, err := tx.Query(ctx, `SELECT speaker,text,correction,explanation,created_at
			FROM text_messages WHERE conversation_id=$1 ORDER BY created_at`, conv["id"])
		if err != nil {
			return nil, err
		}
		msgs, err := rowsToMaps(msgRows)
		if err != nil {
			return nil, err
		}
		conv["messages"] = msgs
	}
	bundle["textConversations"] = convs
	// Voice sessions with transcripts (audio is never stored).
	voiceRows, err := tx.Query(ctx, `SELECT id,setup,status,end_reason,active_seconds,settled_seconds,started_at,ended_at,created_at
		FROM voice_sessions WHERE user_id=$1 ORDER BY created_at`, userID)
	if err != nil {
		return nil, err
	}
	voices, err := rowsToMaps(voiceRows)
	if err != nil {
		return nil, err
	}
	for _, vs := range voices {
		segRows, err := tx.Query(ctx, `SELECT speaker,text,started_offset_ms,ended_offset_ms
			FROM voice_transcript_segments WHERE voice_session_id=$1 ORDER BY started_offset_ms,created_at`, vs["id"])
		if err != nil {
			return nil, err
		}
		segs, err := rowsToMaps(segRows)
		if err != nil {
			return nil, err
		}
		vs["transcript"] = segs
	}
	bundle["voiceSessions"] = voices
	// QA29 R8: the bundle states exactly what it contains (and
	// what it never contains) instead of a vague "everything".
	bundle["contents"] = exportContents()
	return bundle, nil
}

func rowsToMaps(rows pgx.Rows) ([]map[string]any, error) {
	defer rows.Close()
	fields := rows.FieldDescriptions()
	items := []map[string]any{}
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return nil, err
		}
		item := map[string]any{}
		for i, f := range fields {
			v := values[i]
			switch t := v.(type) {
			case [16]byte:
				item[f.Name] = platformUUIDString(t)
			case []byte:
				var parsed any
				if json.Unmarshal(t, &parsed) == nil {
					item[f.Name] = parsed
				} else {
					item[f.Name] = string(t)
				}
			case time.Time:
				item[f.Name] = iso(t)
			default:
				item[f.Name] = v
			}
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func platformUUIDString(b [16]byte) string {
	return hex.EncodeToString(b[0:4]) + "-" + hex.EncodeToString(b[4:6]) + "-" +
		hex.EncodeToString(b[6:8]) + "-" + hex.EncodeToString(b[8:10]) + "-" +
		hex.EncodeToString(b[10:16])
}

func (s *Server) requestDataExport(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password    string `json:"password"`
		ReauthToken string `json:"reauthToken"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "data-export", userID, 10, time.Minute) {
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	// Lock the user row so parallel requests cannot each pass the
	// one-export-per-day check.
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	ok, err := s.verifyPasswordOrReauth(ctx, tx, userID, req.Password, req.ReauthToken)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !ok {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
			"Password or reauth token is invalid", nil)
		return
	}
	var recent int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM export_requests
		WHERE user_id=$1 AND created_at > now() - interval '24 hours'`, userID).Scan(&recent); err != nil {
		s.fail(w, r, err)
		return
	}
	if recent >= 1 {
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED",
			"At most one data export per day", nil)
		return
	}
	bundle, err := s.buildExportBundle(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	bundleRaw, _ := json.Marshal(bundle)
	token := platform.RandomToken("exp_")
	requestID := platform.NewUUID()
	expires := s.now().Add(7 * 24 * time.Hour)
	// Built synchronously in-process (scale-appropriate); the status
	// endpoint + one-time token are the contract either way.
	if _, err := tx.Exec(ctx, `INSERT INTO export_requests
		(id,user_id,status,bundle,download_token_hash,expires_at,completed_at)
		VALUES($1,$2,'ready',$3,$4,$5,now())`,
		requestID, userID, bundleRaw, platform.HashToken(token), expires); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = s.notify(ctx, tx, userID, "system", "Your data export is ready",
		"Download it within 7 days from Privacy and data. The link works once.")
	_ = audit(ctx, tx, userID, "privacy.data_export", requestID, map[string]any{})
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{
		"requestId": requestID, "status": "ready",
		"sizeBytes": len(bundleRaw), "contents": exportContents(),
		"downloadToken": token, "expiresAt": iso(expires),
		"downloadPath": "/v1/me/data-export/" + requestID + "/download",
	})
}

func (s *Server) getDataExport(w http.ResponseWriter, r *http.Request) {
	var status string
	var expires *time.Time
	var usedAt *time.Time
	var created time.Time
	err := s.pool.QueryRow(r.Context(), `SELECT status,expires_at,download_used_at,created_at
		FROM export_requests WHERE id=$1 AND user_id=$2`,
		r.PathValue("id"), claims(r).Subject).Scan(&status, &expires, &usedAt, &created)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := map[string]any{
		"requestId": r.PathValue("id"), "status": status,
		"createdAt": iso(created), "downloaded": usedAt != nil,
	}
	if expires != nil {
		out["expiresAt"] = iso(*expires)
	}
	writeJSON(w, http.StatusOK, out)
}

// downloadDataExport is the one-time signed link: token in query,
// no session needed (the token is the credential), 410 after use
// or expiry.
func (s *Server) downloadDataExport(w http.ResponseWriter, r *http.Request) {
	// Prefer the header (query tokens land in proxy logs); the query
	// form stays for existing download links.
	token := r.Header.Get("X-Download-Token")
	if token == "" {
		token = r.URL.Query().Get("token")
	}
	if token == "" {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Download token is required", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var bundle []byte
	var expires *time.Time
	var usedAt *time.Time
	err = tx.QueryRow(ctx, `SELECT bundle,expires_at,download_used_at FROM export_requests
		WHERE id=$1 AND download_token_hash=$2 FOR UPDATE`,
		r.PathValue("id"), platform.HashToken(token)).Scan(&bundle, &expires, &usedAt)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if usedAt != nil || (expires != nil && s.now().After(*expires)) {
		// Purge the plaintext bundle; it must not outlive its link.
		_, _ = tx.Exec(ctx, `UPDATE export_requests SET bundle=NULL WHERE id=$1`,
			r.PathValue("id"))
		_ = tx.Commit(ctx)
		writeErr(w, r, http.StatusGone, "GONE", "Download link already used or expired", nil)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE export_requests
		SET download_used_at=now(),bundle=NULL WHERE id=$1`,
		r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", `attachment; filename="lerivo-data-export.json"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(bundle)
}

// purgeExpiredExports deletes plaintext bundles whose download
// window has passed (audit H-10).
func (s *Server) purgeExpiredExports(ctx context.Context) {
	if _, err := s.pool.Exec(ctx, `UPDATE export_requests
		SET bundle=NULL
		WHERE bundle IS NOT NULL AND expires_at IS NOT NULL AND expires_at < $1`,
		s.now()); err != nil {
		s.log.Error("purge expired exports", "err", err.Error())
	}
}

// purgeRetainedTranscripts honours the recordingRetention
// preference: "30-days" deletes transcript segments older than 30
// days. "session-only" is enforced at session close; the default
// keeps transcripts until account deletion, as the policy text says.
func (s *Server) purgeRetainedTranscripts(ctx context.Context) {
	if _, err := s.pool.Exec(ctx, `DELETE FROM voice_transcript_segments seg
		USING voice_sessions vs, user_preferences up
		WHERE seg.voice_session_id=vs.id AND up.user_id=vs.user_id
		AND up.prefs->'privacy'->>'recordingRetention'='30-days'
		AND seg.created_at < $1`, s.now().AddDate(0, 0, -30)); err != nil {
		s.log.Error("purge retained transcripts", "err", err.Error())
	}
}

// purgeRetention is the basic retention sweep (audit 47 M5).
// Conservative windows; anything user-visible or needed for
// dispute/reuse detection is kept well past its useful life:
//   - auth codes / reauth tokens: 7 days past expiry
//   - sent/failed email outbox rows: 30 days (payloads already
//     nulled on send; failed payloads die with the row)
//   - webhook events: 90 days (idempotency horizon)
//   - refresh tokens: 30 days past expiry (reuse detection)
//   - revoked auth sessions: 90 days
//   - read notifications: 180 days
//   - stored AI responses (idempotent replay): nulled after 30
//     days; usage/cost rows themselves are kept
//
// Audit log rows are deliberately not purged here — retention for
// the audit trail is a policy decision, not a cleanup default.
func (s *Server) purgeRetention(ctx context.Context) {
	now := s.now()
	stmts := []struct {
		sql string
		arg time.Time
	}{
		{`DELETE FROM auth_codes WHERE expires_at < $1`, now.AddDate(0, 0, -7)},
		{`DELETE FROM reauth_tokens WHERE expires_at < $1`, now.AddDate(0, 0, -7)},
		{`DELETE FROM email_outbox WHERE status IN ('sent','failed') AND created_at < $1`, now.AddDate(0, 0, -30)},
		{`DELETE FROM webhook_events WHERE created_at < $1`, now.AddDate(0, 0, -90)},
		{`DELETE FROM refresh_tokens WHERE expires_at < $1`, now.AddDate(0, 0, -30)},
		{`DELETE FROM auth_sessions WHERE revoked_at IS NOT NULL AND revoked_at < $1`, now.AddDate(0, 0, -90)},
		{`DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < $1`, now.AddDate(0, 0, -180)},
		{`UPDATE ai_usage_events SET response=NULL WHERE response IS NOT NULL AND created_at < $1`, now.AddDate(0, 0, -30)},
		// Push + analitik (docs/bmad/64): event 180 hari, delivery
		// 90 hari, perangkat revoked/invalid 30 hari.
		{`DELETE FROM analytics_events WHERE created_at < $1`, now.AddDate(0, 0, -180)},
		{`DELETE FROM push_deliveries WHERE created_at < $1`, now.AddDate(0, 0, -90)},
		{`DELETE FROM push_devices WHERE (status='revoked' AND revoked_at < $1)
			OR (status='invalid' AND invalid_at < $1)`, now.AddDate(0, 0, -30)},
	}
	for _, st := range stmts {
		if _, err := s.pool.Exec(ctx, st.sql, st.arg); err != nil {
			s.log.Error("retention purge", "err", err.Error())
		}
	}
}

// deleteMe: hard delete after password/reauth + confirm. All user
// tables cascade; the audit tombstone carries only a hash of the id.
func (s *Server) deleteMe(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password    string `json:"password"`
		ReauthToken string `json:"reauthToken"`
		Confirm     bool   `json:"confirm"`
	}
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	if !req.Confirm {
		s.fail(w, r, validationErr(map[string]string{"confirm": "Confirmation is required (confirm: true)"}))
		return
	}
	userID := claims(r).Subject
	if !s.rateLimitUser(w, r, "account-delete", userID, 10, time.Minute) {
		return
	}
	ctx := r.Context()
	// Verify FIRST (audit C-3): a stolen access token without the
	// password must not be able to kill the victim's live voice
	// session or settle it for free.
	{
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		ok, err := s.verifyPasswordOrReauth(ctx, tx, userID, req.Password, req.ReauthToken)
		if err != nil {
			_ = tx.Rollback(ctx)
			s.fail(w, r, err)
			return
		}
		if !ok {
			_ = tx.Rollback(ctx)
			writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
				"Password or reauth token is invalid; account was not deleted", nil)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	// Verified: close every open voice session, settling from the
	// server-measured duration (never a free 0 for a live session).
	rows, err := s.pool.Query(ctx, `SELECT vs.id,vs.started_at,qr.reserved_seconds
		FROM voice_sessions vs JOIN quota_reservations qr ON qr.id=vs.reservation_id
		WHERE vs.user_id=$1 AND vs.status IN ('reserved','active')`, userID)
	if err == nil {
		type openSession struct {
			id       string
			started  *time.Time
			reserved int
		}
		var open []openSession
		for rows.Next() {
			var o openSession
			if rows.Scan(&o.id, &o.started, &o.reserved) == nil {
				open = append(open, o)
			}
		}
		rows.Close()
		for _, o := range open {
			if s.live.has(o.id) {
				s.live.killSession(o.id)
			}
			used := 0
			if o.started != nil {
				used = int(math.Ceil(s.now().Sub(*o.started).Seconds()))
				if used > o.reserved {
					used = o.reserved
				}
				if used < 0 {
					used = 0
				}
			}
			_, _, _ = s.closeVoiceSession(ctx, o.id, "ended", "account_deleted", used, -1)
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	// Tombstone without PII: actor null, target = hash of the user id.
	idHash := sha256.Sum256([]byte(userID))
	if _, err := tx.Exec(ctx, `INSERT INTO audit_log(id,actor_id,action,target,detail)
		VALUES($1,NULL,'privacy.account_deleted',$2,'{}')`,
		platform.NewUUID(), hex.EncodeToString(idHash[:])); err != nil {
		s.fail(w, r, err)
		return
	}
	// quota_ledger/reservations reference entitlements without cascade
	// from users; delete in dependency order, then the user row
	// cascades everything else.
	for _, stmt := range []string{
		`DELETE FROM quota_ledger WHERE user_id=$1`,
		`DELETE FROM provider_usage_events WHERE voice_session_id IN
			(SELECT id FROM voice_sessions WHERE user_id=$1)`,
		`DELETE FROM voice_transcript_segments WHERE voice_session_id IN
			(SELECT id FROM voice_sessions WHERE user_id=$1)`,
		`DELETE FROM voice_sessions WHERE user_id=$1`,
		`DELETE FROM quota_reservations WHERE user_id=$1`,
		`DELETE FROM payment_orders WHERE user_id=$1`,
		`DELETE FROM entitlements WHERE user_id=$1`,
		`DELETE FROM users WHERE id=$1`,
	} {
		if _, err := tx.Exec(ctx, stmt, userID); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- support messages (7.4) ---

func (s *Server) createSupportMessage(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Message string `json:"message"`
	}
	if !decode(w, r, &req) {
		return
	}
	req.Message = strings.TrimSpace(req.Message)
	// Q36-R2: empty vs too-long are different mistakes; a filled
	// message must never be told it is "required".
	if req.Message == "" {
		s.fail(w, r, validationErr(map[string]string{"message": "Message is required"}))
		return
	}
	if utf8.RuneCountInString(req.Message) > 4000 {
		s.fail(w, r, validationErr(map[string]string{"message": "Message is too long (max 4000 characters)"}))
		return
	}
	idem := r.Header.Get("Idempotency-Key")
	if idem == "" {
		// QA29 S11: identical repeat without a key returns the
		// original message instead of stacking duplicates.
		var existingID, existingStatus string
		err := s.pool.QueryRow(r.Context(), `SELECT id,status FROM support_messages
			WHERE user_id=$1 AND message=$2
			AND created_at > now() - interval '10 minutes'
			ORDER BY created_at DESC LIMIT 1`,
			claims(r).Subject, req.Message).Scan(&existingID, &existingStatus)
		if err == nil {
			writeJSON(w, http.StatusOK, map[string]any{"id": existingID, "status": existingStatus, "deduplicated": true})
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	if !s.rl.allow("support:"+claims(r).Subject, 10, time.Hour, s.now()) {
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many support messages", nil)
		return
	}
	id := platform.NewUUID()
	var idemKey any
	if idem != "" {
		idemKey = idem
		// Idempotent replay returns the original message.
		var existingID, existingStatus string
		err := s.pool.QueryRow(r.Context(), `SELECT id,status FROM support_messages
			WHERE user_id=$1 AND idempotency_key=$2`, claims(r).Subject, idem).
			Scan(&existingID, &existingStatus)
		if err == nil {
			writeJSON(w, http.StatusOK, map[string]any{"id": existingID, "status": existingStatus})
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	if _, err := s.pool.Exec(r.Context(), `INSERT INTO support_messages(id,user_id,message,idempotency_key)
		VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
		id, claims(r).Subject, req.Message, idemKey); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "status": "received"})
}

func (s *Server) listSupportMessages(w http.ResponseWriter, r *http.Request) {
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT sm.id,sm.user_id,u.email,sm.message,sm.status,sm.created_at
		FROM support_messages sm JOIN users u ON u.id=sm.user_id
		WHERE ($1::timestamptz IS NULL OR (sm.created_at, sm.id) < ($1::timestamptz, NULLIF($2,'')::uuid)
		       OR ($2='' AND sm.created_at < $1::timestamptz))
		ORDER BY sm.created_at DESC, sm.id DESC LIMIT $3`,
		nullTime(cursorAt, cursor), cursorID, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	type stamp struct {
		at time.Time
		id string
	}
	var stamps []stamp
	for rows.Next() {
		var id, userID, email, message, status string
		var at time.Time
		if err := rows.Scan(&id, &userID, &email, &message, &status, &at); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": id, "userId": userID, "email": email, "message": message,
			"status": status, "createdAt": iso(at),
		})
		stamps = append(stamps, stamp{at, id})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		last := stamps[limit-1]
		next = makeTimeCursor(last.at, last.id)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}

// exportContents is the honest manifest shown in the UI and
// embedded in the bundle (QA29 R8).
func exportContents() []string {
	return []string{
		"Profile and onboarding answers",
		"Preferences and consents",
		"Lesson progress, attempts and bookmarks",
		"Assessment attempts and answers",
		"Saved vocabulary and writing drafts",
		"Text conversations with messages",
		"Voice session transcripts (audio is never stored)",
		"Activity, XP ledger and milestones",
		"Subscription entitlements (including trial), quota ledger and streak freezes",
		"Payment orders (plan, amount, status; no card data)",
		"Notifications, support messages and content reports",
		"Push devices (metadata only, never the token) and analytics events",
		"Sessions (device names and times)",
		"Never included: password, tokens, or provider keys",
	}
}
