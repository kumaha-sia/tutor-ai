package httpapi

// Bootstrap endpoints (audit 2026-12-24). Mobile fetchBootstrap loads
// preferences, saved vocabulary, notifications, history, assessment
// results, conversations and devices right after register/login.
// Those routes did not exist, so every create-account surfaced an
// "Endpoint not found" toast even though sign-in succeeded.
// These are real handlers over real tables/derived data — empty
// lists for a new learner are the honest answer, not a 404.

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func listResponse(w http.ResponseWriter, items []map[string]any) {
	if items == nil {
		items = []map[string]any{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

// --- preferences: one jsonb document per user, PATCH merges top level ---

func (s *Server) getPreferences(w http.ResponseWriter, r *http.Request) {
	var raw []byte
	err := s.pool.QueryRow(r.Context(),
		`SELECT prefs FROM user_preferences WHERE user_id=$1`, claims(r).Subject).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{})
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var prefs map[string]any
	if err := json.Unmarshal(raw, &prefs); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, prefs)
}

// patchPreferences deep-merges per section (learning/accessibility/
// notifications/privacy merge per key, never replace the whole
// section) and validates shape/enums; unknown keys are rejected
// 400 VALIDATION_ERROR with details.fields (gelombang 0.1).
var preferenceSections = map[string]map[string]bool{
	"learning":      {"dailyGoalMinutes": true, "topics": true, "targetAccent": true, "correctionStyle": true, "difficulty": true},
	"accessibility": {"appLanguage": true, "learningLanguage": true, "subtitles": true, "textScale": true, "reducedMotion": true, "captions": true, "audioSpeed": true},
	"notifications": {"reminders": true, "recommendations": true, "subscription": true, "productUpdates": true, "reminderTime": true},
	"privacy":       {"analyticsConsent": true, "recordingRetention": true, "aiProcessingConsent": true, "marketingConsent": true},
}

func validatePreferences(patch map[string]any) map[string]string {
	fields := map[string]string{}
	for key, value := range patch {
		if key == "themeMode" {
			if v, ok := value.(string); !ok || (v != "light" && v != "dark" && v != "system") {
				fields["themeMode"] = "Must be light, dark, or system"
			}
			continue
		}
		allowed, ok := preferenceSections[key]
		if !ok {
			fields[key] = "Unknown preference key"
			continue
		}
		section, ok := value.(map[string]any)
		if !ok {
			fields[key] = "Must be an object"
			continue
		}
		for subKey, subVal := range section {
			if !allowed[subKey] {
				fields[key+"."+subKey] = "Unknown key"
				continue
			}
			switch subKey {
			case "correctionStyle":
				if v, ok := subVal.(string); !ok || (v != "gentle" && v != "balanced" && v != "detailed") {
					fields[key+"."+subKey] = "Must be gentle, balanced, or detailed"
				}
			case "difficulty":
				if v, ok := subVal.(string); !ok || !validLevels[v] {
					fields[key+"."+subKey] = "Must be a CEFR level"
				}
			case "appLanguage":
				if v, ok := subVal.(string); !ok || (v != "en" && v != "id") {
					fields[key+"."+subKey] = "Must be en or id"
				}
			case "recordingRetention":
				if v, ok := subVal.(string); !ok || (v != "session-only" && v != "30-days" && v != "until-deleted") {
					fields[key+"."+subKey] = "Unknown retention value"
				}
			case "dailyGoalMinutes":
				if v, ok := subVal.(float64); !ok || v < 1 || v > 600 {
					fields[key+"."+subKey] = "Must be between 1 and 600"
				}
			}
		}
	}
	return fields
}

func deepMergePrefs(base, patch map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range base {
		out[k] = v
	}
	for k, v := range patch {
		if patchSection, ok := v.(map[string]any); ok {
			merged := map[string]any{}
			if baseSection, ok := out[k].(map[string]any); ok {
				for bk, bv := range baseSection {
					merged[bk] = bv
				}
			}
			for pk, pv := range patchSection {
				merged[pk] = pv
			}
			out[k] = merged
		} else {
			out[k] = v
		}
	}
	return out
}

func (s *Server) patchPreferences(w http.ResponseWriter, r *http.Request) {
	var patch map[string]any
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	if err := dec.Decode(&patch); err != nil || patch == nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid request body", nil)
		return
	}
	if fields := validatePreferences(patch); len(fields) > 0 {
		s.fail(w, r, validationErr(fields))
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
	var raw []byte
	err = tx.QueryRow(ctx, `SELECT prefs FROM user_preferences WHERE user_id=$1 FOR UPDATE`, userID).Scan(&raw)
	current := map[string]any{}
	if err == nil {
		_ = json.Unmarshal(raw, &current)
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	merged := deepMergePrefs(current, patch)
	mergedRaw, _ := json.Marshal(merged)
	if _, err := tx.Exec(ctx, `INSERT INTO user_preferences(user_id,prefs) VALUES($1,$2)
		ON CONFLICT (user_id) DO UPDATE SET prefs=EXCLUDED.prefs,updated_at=now()`,
		userID, mergedRaw); err != nil {
		s.fail(w, r, err)
		return
	}
	// Privacy toggles are real consent records, not loose preferences:
	// aiProcessingConsent drives the text-tutor consent gate.
	if privacy, ok := patch["privacy"].(map[string]any); ok {
		if granted, ok := privacy["aiProcessingConsent"].(bool); ok {
			if _, err := tx.Exec(ctx, `INSERT INTO consents(id,user_id,kind,granted,policy_version,source)
				VALUES($1,$2,$3,$4,$5,'preferences')`,
				platform.NewUUID(), userID, aiConsentKind, granted, aiPolicyVersion); err != nil {
				s.fail(w, r, err)
				return
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, merged)
}

// --- vocabulary catalogue + saved ---

func vocabJSON(scan func(...any) error) (map[string]any, error) {
	var id, word, pos, phon, def, ex, tr, level string
	var related []byte
	if err := scan(&id, &word, &pos, &phon, &def, &ex, &tr, &related, &level); err != nil {
		return nil, err
	}
	var rel []string
	_ = json.Unmarshal(related, &rel)
	if rel == nil {
		rel = []string{}
	}
	return map[string]any{
		"id": id, "word": word, "partOfSpeech": pos, "phonetic": phon,
		"definition": def, "example": ex, "translationId": tr,
		"related": rel, "level": level,
	}, nil
}

const vocabCols = `id,word,part_of_speech,phonetic,definition,example,translation_id,related,level`

func (s *Server) listVocabulary(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+vocabCols+` FROM vocabulary_items ORDER BY word LIMIT 100`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	for rows.Next() {
		item, err := vocabJSON(rows.Scan)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, item)
	}
	listResponse(w, items)
}

func (s *Server) getVocabulary(w http.ResponseWriter, r *http.Request) {
	item, err := vocabJSON(s.pool.QueryRow(r.Context(),
		`SELECT `+vocabCols+` FROM vocabulary_items WHERE id=$1`,
		r.PathValue("id")).Scan)
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Vocabulary not found", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (s *Server) listSavedVocabulary(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT v.id,v.word,v.part_of_speech,v.phonetic,v.definition,v.example,
		       v.translation_id,v.related,v.level
		FROM saved_vocabulary sv JOIN vocabulary_items v ON v.id = sv.vocabulary_id
		WHERE sv.user_id=$1 ORDER BY sv.saved_at DESC LIMIT 100`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	for rows.Next() {
		item, err := vocabJSON(rows.Scan)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, item)
	}
	listResponse(w, items)
}

func (s *Server) putSavedVocabulary(w http.ResponseWriter, r *http.Request) {
	var exists bool
	if err := s.pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM vocabulary_items WHERE id=$1)`,
		r.PathValue("id")).Scan(&exists); err != nil {
		s.fail(w, r, err)
		return
	}
	if !exists {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Vocabulary not found", nil)
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO saved_vocabulary(user_id, vocabulary_id) VALUES($1,$2)
		ON CONFLICT DO NOTHING`, claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	// Word-collector milestone may be reached by saving.
	tx, err := s.pool.Begin(r.Context())
	if err == nil {
		_ = s.evaluateMilestones(r.Context(), tx, claims(r).Subject)
		_ = tx.Commit(r.Context())
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id"), "saved": true})
}

func (s *Server) deleteSavedVocabulary(w http.ResponseWriter, r *http.Request) {
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM saved_vocabulary WHERE user_id=$1 AND vocabulary_id=$2`,
		claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id"), "saved": false})
}

// --- notifications ---

func (s *Server) listNotifications(w http.ResponseWriter, r *http.Request) {
	s.maybeDailyReminder(r)
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,title,body,kind,read_at,created_at FROM notifications
		WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	for rows.Next() {
		var id, title, body, kind string
		var readAt *time.Time
		var created time.Time
		if err := rows.Scan(&id, &title, &body, &kind, &readAt, &created); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": id, "title": title, "body": body, "kind": kind,
			"read": readAt != nil, "at": created.UTC().Format(time.RFC3339),
		})
	}
	listResponse(w, items)
}

func (s *Server) markNotificationRead(w http.ResponseWriter, r *http.Request) {
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE notifications SET read_at=now() WHERE id=$1 AND user_id=$2 AND read_at IS NULL`,
		r.PathValue("id"), claims(r).Subject); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id"), "read": true})
}

func (s *Server) markAllNotificationsRead(w http.ResponseWriter, r *http.Request) {
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`,
		claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": tag.RowsAffected()})
}

// --- history: real activity events (+ onboarding XP row) ---

func (s *Server) listHistory(w http.ResponseWriter, r *http.Request) {
	typeFilter := r.URL.Query().Get("type")
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,kind,title,duration_seconds,score_percent,xp,lesson_slug,created_at
		FROM learning_activity_events
		WHERE user_id=$1 AND ($2='' OR kind=$2)
		ORDER BY created_at DESC LIMIT 100`, claims(r).Subject, typeFilter)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	items := []map[string]any{}
	for rows.Next() {
		var id, kind, title, lessonSlug string
		var duration, xp int
		var score *int
		var created time.Time
		if err := rows.Scan(&id, &kind, &title, &duration, &score, &xp, &lessonSlug, &created); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		item := map[string]any{
			"id": id, "date": created.UTC().Format(time.RFC3339), "title": title,
			"type": kind, "durationMinutes": float64(duration) / 60.0,
			"xpEarned": xp,
		}
		if lessonSlug != "" {
			item["lessonId"] = lessonSlug
		}
		if score != nil {
			item["scoreLabel"] = formatScoreLabel(*score)
			item["scorePercent"] = *score
		}
		items = append(items, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	if typeFilter == "" || typeFilter == "lesson" {
		var xp int
		var created time.Time
		var id string
		err := s.pool.QueryRow(r.Context(), `SELECT id,delta,created_at FROM xp_ledger
			WHERE user_id=$1 AND reason='onboarding'`, claims(r).Subject).Scan(&id, &xp, &created)
		if err == nil {
			items = append(items, map[string]any{
				"id": id, "date": created.UTC().Format(time.RFC3339),
				"title": "Onboarding completed", "type": "lesson",
				"durationMinutes": 0, "xpEarned": xp,
			})
		}
	}
	listResponse(w, items)
}

func formatScoreLabel(score int) string {
	return jsonNumber(score) + "/100"
}

func jsonNumber(n int) string {
	raw, _ := json.Marshal(n)
	return string(raw)
}

// --- assessment results: independent assessments only (gelombang 4) ---

func (s *Server) listAssessmentResults(w http.ResponseWriter, r *http.Request) {
	s.listIndependentAssessmentResults(w, r)
}

// --- conversations: text conversations + voice sessions, merged ---

func (s *Server) listConversations(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	type entry struct {
		at   time.Time
		item map[string]any
	}
	var entries []entry
	// Text conversations.
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `SELECT id,mode_slug,scenario_slug,status,summary,setup,started_at,ended_at
		FROM text_conversations WHERE user_id=$1 ORDER BY started_at DESC LIMIT 50`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type textConv struct {
		id, mode, scen, status, summary string
		setup                           []byte
		started                         time.Time
		ended                           *time.Time
	}
	var textConvs []textConv
	for rows.Next() {
		var c textConv
		if err := rows.Scan(&c.id, &c.mode, &c.scen, &c.status, &c.summary, &c.setup, &c.started, &c.ended); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		textConvs = append(textConvs, c)
	}
	rows.Close()
	for _, c := range textConvs {
		title := s.scenarioTitle(ctx, tx, c.scen, c.mode)
		item, err := s.conversationJSON(ctx, tx, c.id, c.mode, c.scen, title, c.status, c.started, c.ended, c.summary, c.setup)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		entries = append(entries, entry{c.started, item})
	}
	// Voice sessions with real scenario setup.
	vrows, err := tx.Query(ctx, `SELECT id,setup,active_seconds,created_at FROM voice_sessions
		WHERE user_id=$1 AND status IN ('ended','cutoff')
		ORDER BY created_at DESC LIMIT 50`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type voiceSess struct {
		id      string
		setup   []byte
		seconds int
		created time.Time
	}
	var sessions []voiceSess
	for vrows.Next() {
		var v voiceSess
		if err := vrows.Scan(&v.id, &v.setup, &v.seconds, &v.created); err != nil {
			vrows.Close()
			s.fail(w, r, err)
			return
		}
		sessions = append(sessions, v)
	}
	vrows.Close()
	for _, v := range sessions {
		var setup map[string]any
		_ = json.Unmarshal(v.setup, &setup)
		modeID, _ := setup["modeId"].(string)
		scenarioID, _ := setup["scenarioId"].(string)
		title := s.scenarioTitle(ctx, tx, scenarioID, modeID)
		if scenarioID == "" && modeID == "" {
			title = "Voice conversation"
		}
		segRows, err := tx.Query(ctx, `SELECT id,speaker,text,created_at FROM voice_transcript_segments
			WHERE voice_session_id=$1 ORDER BY started_offset_ms, created_at LIMIT 200`, v.id)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		messages := []map[string]any{}
		for segRows.Next() {
			var id, speaker, text string
			var at time.Time
			if err := segRows.Scan(&id, &speaker, &text, &at); err != nil {
				segRows.Close()
				s.fail(w, r, err)
				return
			}
			messages = append(messages, map[string]any{
				"id": id, "speaker": speaker, "text": text,
				"at": at.UTC().Format(time.RFC3339),
			})
		}
		segRows.Close()
		entries = append(entries, entry{v.created, map[string]any{
			"id": v.id, "modeId": modeID, "scenarioId": scenarioID,
			"title":           title,
			"startedAt":       v.created.UTC().Format(time.RFC3339),
			"durationMinutes": float64(v.seconds) / 60.0,
			"messages":        messages,
		}})
	}
	_ = tx.Commit(ctx)
	// Newest first.
	for i := 0; i < len(entries); i++ {
		for j := i + 1; j < len(entries); j++ {
			if entries[j].at.After(entries[i].at) {
				entries[i], entries[j] = entries[j], entries[i]
			}
		}
	}
	items := []map[string]any{}
	for _, e := range entries {
		items = append(items, e.item)
	}
	listResponse(w, items)
}

// maybeDailyReminder is the in-app reminder producer (7.4): created
// lazily on inbox read when reminders are on, today's goal is not yet
// met by activity, and none was created today (learner timezone).
// Push remains gelombang 8.
func (s *Server) maybeDailyReminder(r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	var raw []byte
	err := s.pool.QueryRow(ctx, `SELECT prefs FROM user_preferences WHERE user_id=$1`, userID).Scan(&raw)
	if err != nil {
		return
	}
	var prefs map[string]any
	_ = json.Unmarshal(raw, &prefs)
	notif, _ := prefs["notifications"].(map[string]any)
	if enabled, _ := notif["reminders"].(bool); !enabled {
		return
	}
	p, err := s.loadProfile(r, userID)
	if err != nil {
		return
	}
	loc := time.UTC
	if p.Timezone != "" {
		if l, err := time.LoadLocation(p.Timezone); err == nil {
			loc = l
		}
	}
	today := s.now().In(loc).Format("2006-01-02")
	var activeToday, remindedToday bool
	_ = s.pool.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM daily_activity WHERE user_id=$1 AND activity_date=$2::date),
		EXISTS(SELECT 1 FROM notifications WHERE user_id=$1 AND kind='reminder'
			AND (created_at AT TIME ZONE $3)::date = $2::date)`,
		userID, today, loc.String()).Scan(&activeToday, &remindedToday)
	if activeToday || remindedToday {
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	_ = notify(ctx, tx, userID, "reminder", "Time for today's English",
		"A short lesson keeps your streak alive.")
	_ = tx.Commit(ctx)
}

// --- auth sessions / devices ---

func (s *Server) listAuthSessions(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,device_name,last_active_at FROM auth_sessions
		WHERE user_id=$1 AND revoked_at IS NULL
		ORDER BY last_active_at DESC LIMIT 50`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	for rows.Next() {
		var id, device string
		var last time.Time
		if err := rows.Scan(&id, &device, &last); err != nil {
			s.fail(w, r, err)
			return
		}
		if device == "" {
			device = "LERIVO mobile"
		}
		items = append(items, map[string]any{
			"id": id, "name": device,
			"lastActive": last.UTC().Format(time.RFC3339),
			"current":    id == claims(r).SessionID,
		})
	}
	listResponse(w, items)
}

func (s *Server) revokeAuthSession(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if id == claims(r).SessionID {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"The current session cannot be revoked here; use sign out", nil)
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		UPDATE auth_sessions SET revoked_at=now(), revoke_reason='user_revoked'
		WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, id, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Session not found", nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "revoked": true})
}

// --- bookmarks, writing drafts, content reports (same 404 class) ---

func (s *Server) putBookmark(w http.ResponseWriter, r *http.Request) {
	if _, _, _, err := s.lessonExists(r, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO lesson_bookmarks(user_id, lesson_slug) VALUES($1,$2)
		ON CONFLICT DO NOTHING`, claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id"), "bookmarked": true})
}

func (s *Server) deleteBookmark(w http.ResponseWriter, r *http.Request) {
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM lesson_bookmarks WHERE user_id=$1 AND lesson_slug=$2`,
		claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id"), "bookmarked": false})
}

func (s *Server) putWritingDraft(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Text string `json:"text"`
	}
	if !decode(w, r, &req) {
		return
	}
	if _, _, _, err := s.lessonExists(r, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO writing_drafts(user_id, lesson_slug, body) VALUES($1,$2,$3)
		ON CONFLICT (user_id, lesson_slug) DO UPDATE SET body=EXCLUDED.body, updated_at=now()`,
		claims(r).Subject, r.PathValue("id"), req.Text); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": r.PathValue("id"), "saved": true})
}

func (s *Server) createReport(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TargetType string `json:"targetType"`
		TargetID   string `json:"targetId"`
		Reason     string `json:"reason"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.TargetID == "" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "targetId is required", nil)
		return
	}
	if req.TargetType == "" {
		req.TargetType = "content"
	}
	// Lesson targets must exist (no fake success). Generic content
	// reports legitimately carry message ids / general labels from
	// mobile, so those are accepted as-is.
	switch req.TargetType {
	case "lesson":
		var exists bool
		_ = s.pool.QueryRow(r.Context(), `SELECT EXISTS(
			SELECT 1 FROM lessons WHERE slug=$1
			UNION ALL SELECT 1 FROM vocabulary_items WHERE id=$1
			UNION ALL SELECT 1 FROM tutor_scenarios WHERE slug=$1
			UNION ALL SELECT 1 FROM courses WHERE slug=$1)`, req.TargetID).Scan(&exists)
		if !exists {
			writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Report target not found", nil)
			return
		}
	}
	id := platform.NewUUID()
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO content_reports(id,user_id,target_type,target_id,reason)
		VALUES($1,$2,$3,$4,$5)`, id, claims(r).Subject, req.TargetType, req.TargetID, req.Reason); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "status": "received"})
}
