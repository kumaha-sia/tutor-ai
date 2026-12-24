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
	"net/http"
	"strings"
	"time"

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
		"onboardingStatus": status, "estimatedLevel": estimated, "answers": answers,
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
		{"lessonProgress", `SELECT lesson_slug,state,best_score,attempts,current_step,completed_at FROM lesson_progress WHERE user_id=$1`},
		{"lessonAttempts", `SELECT id,lesson_slug,status,score_percent,answers,xp_awarded,started_at,submitted_at FROM attempts WHERE user_id=$1 ORDER BY started_at`},
		{"assessmentAttempts", `SELECT id,type_slug,status,score_percent,estimated_level,skill_scores,result,started_at,submitted_at FROM assessment_attempts WHERE user_id=$1 ORDER BY started_at`},
		{"savedVocabulary", `SELECT vocabulary_id,saved_at FROM saved_vocabulary WHERE user_id=$1`},
		{"bookmarks", `SELECT lesson_slug,saved_at FROM lesson_bookmarks WHERE user_id=$1`},
		{"writingDrafts", `SELECT lesson_slug,body,updated_at FROM writing_drafts WHERE user_id=$1`},
		{"notifications", `SELECT title,body,kind,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at`},
		{"activity", `SELECT kind,ref,title,duration_seconds,score_percent,skill,xp,lesson_slug,created_at FROM learning_activity_events WHERE user_id=$1 ORDER BY created_at`},
		{"milestones", `SELECT milestone_slug,achieved_at FROM user_milestones WHERE user_id=$1`},
		{"entitlements", `SELECT plan_slug,source,reason,starts_at,ends_at,cancelled_at,revoked_at FROM entitlements WHERE user_id=$1 ORDER BY starts_at`},
		{"quotaLedger", `SELECT kind,seconds,reason,created_at FROM quota_ledger WHERE user_id=$1 ORDER BY created_at`},
		{"sessions", `SELECT device_name,created_at,last_active_at,revoked_at FROM auth_sessions WHERE user_id=$1 ORDER BY created_at`},
		{"supportMessages", `SELECT message,status,created_at FROM support_messages WHERE user_id=$1 ORDER BY created_at`},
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
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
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
			"maksimal satu ekspor per hari", nil)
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
	_ = notify(ctx, tx, userID, "product", "Your data export is ready",
		"Download it within 7 days from Privacy and data. The link works once.")
	_ = audit(ctx, tx, userID, "privacy.data_export", requestID, map[string]any{})
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]any{
		"requestId": requestID, "status": "ready",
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
	token := r.URL.Query().Get("token")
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
		writeErr(w, r, http.StatusGone, "GONE", "Download link already used or expired", nil)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE export_requests SET download_used_at=now() WHERE id=$1`,
		r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="lerivo-data-export.json"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(bundle)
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
	ctx := r.Context()
	// Close any active voice session first (settle/release quota).
	var activeSession string
	err := s.pool.QueryRow(ctx, `SELECT id FROM voice_sessions
		WHERE user_id=$1 AND status IN ('reserved','active') LIMIT 1`, userID).Scan(&activeSession)
	if err == nil {
		if s.live.has(activeSession) {
			s.live.killSession(activeSession)
		}
		_, _, _ = s.closeVoiceSession(ctx, activeSession, "ended", "account_deleted", 0, -1)
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	ok, err := s.verifyPasswordOrReauth(ctx, tx, userID, req.Password, req.ReauthToken)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !ok {
		writeErr(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
			"Password or reauth token is invalid; account was not deleted", nil)
		return
	}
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
	if req.Message == "" || len(req.Message) > 4000 {
		s.fail(w, r, validationErr(map[string]string{"message": "Message is required, max 4000 characters"}))
		return
	}
	if !s.rl.allow("support:"+claims(r).Subject, 10, time.Hour, s.now()) {
		writeErr(w, r, http.StatusTooManyRequests, "RATE_LIMITED", "Too many support messages", nil)
		return
	}
	id := platform.NewUUID()
	if _, err := s.pool.Exec(r.Context(), `INSERT INTO support_messages(id,user_id,message)
		VALUES($1,$2,$3)`, id, claims(r).Subject, req.Message); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "status": "received"})
}

func (s *Server) listSupportMessages(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT sm.id,sm.user_id,u.email,sm.message,sm.status,sm.created_at
		FROM support_messages sm JOIN users u ON u.id=sm.user_id
		ORDER BY sm.created_at DESC LIMIT 100`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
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
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}
