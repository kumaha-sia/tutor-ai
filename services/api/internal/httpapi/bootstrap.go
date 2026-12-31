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
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func listResponse(w http.ResponseWriter, items []map[string]any) {
	listResponseCursor(w, items, nil)
}

func listResponseCursor(w http.ResponseWriter, items []map[string]any, next any) {
	if items == nil {
		items = []map[string]any{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}

// pageStamps tracks (time,id) per row for composite cursors.
type pageStamps struct {
	ats []time.Time
	ids []string
}

func (p *pageStamps) add(at time.Time, id string) {
	p.ats = append(p.ats, at)
	p.ids = append(p.ids, id)
}

// trim cuts items to limit and returns the next cursor, if any.
func (p *pageStamps) trim(items []map[string]any, limit int) ([]map[string]any, any) {
	if len(items) <= limit {
		return items, nil
	}
	return items[:limit], makeTimeCursor(p.ats[limit-1], p.ids[limit-1])
}

// --- preferences: one jsonb document per user, PATCH merges top level ---

func (s *Server) getPreferences(w http.ResponseWriter, r *http.Request) {
	var raw []byte
	err := s.pool.QueryRow(r.Context(),
		`SELECT prefs FROM user_preferences WHERE user_id=$1`, claims(r).Subject).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		raw = []byte("{}")
		err = nil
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
	// QA32 S1: the latest consent record is the truth for privacy
	// toggles, so a reload can never show a consent the server
	// does not hold (or hide one it does).
	privacy, _ := prefs["privacy"].(map[string]any)
	if privacy == nil {
		privacy = map[string]any{}
	}
	rows, err := s.pool.Query(r.Context(), `SELECT DISTINCT ON (kind) kind,granted,policy_version
		FROM consents WHERE user_id=$1 ORDER BY kind,recorded_at DESC`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var kind, version string
		var granted bool
		if err := rows.Scan(&kind, &granted, &version); err != nil {
			s.fail(w, r, err)
			return
		}
		current, known := consentPolicyVersion(kind)
		if !known || version != current {
			granted = false // stale policy text is not current consent
		}
		switch kind {
		case "analytics":
			privacy["analyticsConsent"] = granted
		case "marketing":
			privacy["marketingConsent"] = granted
		case aiConsentKind:
			privacy["aiProcessingConsent"] = granted
		}
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	prefs["privacy"] = privacy
	// M1: productUpdates mengikuti marketing consent terkini (satu
	// sumber kebenaran), bukan pref lama yang bisa tertinggal true
	// sesudah consent dicabut / policy version naik.
	if marketing, ok := privacy["marketingConsent"].(bool); ok {
		notif, _ := prefs["notifications"].(map[string]any)
		if notif == nil {
			notif = map[string]any{}
		}
		notif["productUpdates"] = marketing
		prefs["notifications"] = notif
	}
	writeJSON(w, http.StatusOK, prefs)
}

// patchPreferences deep-merges per section (learning/accessibility/
// notifications/privacy merge per key, never replace the whole
// section) and validates shape/enums; unknown keys are rejected
// 400 VALIDATION_ERROR with details.fields (gelombang 0.1).
var reminderTimeRe = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)

var preferenceSections = map[string]map[string]bool{
	"learning":      {"dailyGoalMinutes": true, "topics": true, "targetAccent": true, "correctionStyle": true, "difficulty": true, "difficultyChosen": true},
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
			boolKeys := map[string]bool{
				"difficultyChosen": true,
				"subtitles":        true, "reducedMotion": true, "captions": true,
				"reminders": true, "recommendations": true, "subscription": true,
				"productUpdates": true, "analyticsConsent": true,
				"marketingConsent": true, "aiProcessingConsent": true,
			}
			if boolKeys[subKey] {
				if _, ok := subVal.(bool); !ok {
					fields[key+"."+subKey] = "Must be a boolean"
				}
				continue
			}
			switch subKey {
			case "textScale":
				if v, ok := subVal.(float64); !ok || v < 0.8 || v > 1.6 {
					fields[key+"."+subKey] = "Must be a number between 0.8 and 1.6"
				}
			case "audioSpeed":
				if v, ok := subVal.(float64); !ok || v < 0.5 || v > 2 {
					fields[key+"."+subKey] = "Must be a number between 0.5 and 2"
				}
			case "topics":
				list, ok := subVal.([]any)
				if !ok || len(list) > 20 {
					fields[key+"."+subKey] = "Must be a list of at most 20 topics"
				} else {
					for _, item := range list {
						if str, ok := item.(string); !ok || utf8.RuneCountInString(str) > 50 {
							fields[key+"."+subKey] = "Topics must be short strings"
						}
					}
				}
			case "reminderTime":
				if v, ok := subVal.(string); !ok || !reminderTimeRe.MatchString(v) {
					fields[key+"."+subKey] = "Must be HH:MM (24h)"
				}
			case "targetAccent", "learningLanguage":
				if v, ok := subVal.(string); !ok || utf8.RuneCountInString(v) > 50 {
					fields[key+"."+subKey] = "Must be a short string"
				}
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
				if v, ok := subVal.(float64); !ok || v < 1 || v > 600 || v != float64(int(v)) {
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
	// M1: marketing consent menulis pref productUpdates yang sama
	// (kecuali patch ini secara eksplisit mengatur productUpdates).
	if privacy, ok := patch["privacy"].(map[string]any); ok {
		if granted, ok := privacy["marketingConsent"].(bool); ok {
			notifPatch, _ := patch["notifications"].(map[string]any)
			if _, explicit := notifPatch["productUpdates"]; !explicit {
				notif, _ := merged["notifications"].(map[string]any)
				if notif == nil {
					notif = map[string]any{}
				}
				notif["productUpdates"] = granted
				merged["notifications"] = notif
			}
		}
	}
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
		for key, kind := range map[string]string{
			"aiProcessingConsent": aiConsentKind,
			"analyticsConsent":    "analytics",
			"marketingConsent":    "marketing",
		} {
			if granted, ok := privacy[key].(bool); ok {
				version, _ := consentPolicyVersion(kind)
				if _, err := tx.Exec(ctx, `INSERT INTO consents(id,user_id,kind,granted,policy_version,source)
					VALUES($1,$2,$3,$4,$5,'preferences')`,
					platform.NewUUID(), userID, kind, granted, version); err != nil {
					s.fail(w, r, err)
					return
				}
			}
		}
	}
	// UI language is one stored preference with three surfaces
	// (docs/bmad/52): keep users.locale and ui_language in sync
	// with accessibility.appLanguage so every reader agrees.
	if acc, ok := patch["accessibility"].(map[string]any); ok {
		if appLang, ok := acc["appLanguage"].(string); ok &&
			(appLang == "id" || appLang == "en") {
			locale := "en-US"
			if appLang == "id" {
				locale = "id-ID"
			}
			if _, err := tx.Exec(ctx, `UPDATE users SET locale=$2 WHERE id=$1`,
				userID, locale); err != nil {
				s.fail(w, r, err)
				return
			}
			if _, err := tx.Exec(ctx, `UPDATE learner_profiles
				SET ui_language=$2,updated_at=now() WHERE user_id=$1`,
				userID, appLang); err != nil {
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
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorWord, cursorID, _ := strings.Cut(cursor, "|")
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+vocabCols+` FROM vocabulary_items
		 WHERE status='published' AND ($1='' OR (word,id)>($1,$2))
		 ORDER BY word,id LIMIT $3`, cursorWord, cursorID, limit+1)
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
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		last := items[limit-1]
		next = last["word"].(string) + "|" + last["id"].(string)
	}
	listResponseCursor(w, items, next)
}

func (s *Server) getVocabulary(w http.ResponseWriter, r *http.Request) {
	item, err := vocabJSON(s.pool.QueryRow(r.Context(),
		`SELECT `+vocabCols+` FROM vocabulary_items
		WHERE id=$1 AND status='published'`,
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
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT v.id,v.word,v.part_of_speech,v.phonetic,v.definition,v.example,
		       v.translation_id,v.related,v.level,sv.saved_at
		FROM saved_vocabulary sv JOIN vocabulary_items v ON v.id = sv.vocabulary_id
			AND v.version=(SELECT MAX(version) FROM vocabulary_items WHERE id=v.id)
		WHERE sv.user_id=$1
		AND ($2::timestamptz IS NULL OR (sv.saved_at, sv.vocabulary_id) < ($2::timestamptz, $3)
		     OR ($3='' AND sv.saved_at < $2::timestamptz))
		ORDER BY sv.saved_at DESC, sv.vocabulary_id DESC LIMIT $4`,
		claims(r).Subject, nullTime(cursorAt, cursor), cursorID, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	var stamps pageStamps
	for rows.Next() {
		var id, word, pos, phon, def, ex, tr, level string
		var related []byte
		var savedAt time.Time
		if err := rows.Scan(&id, &word, &pos, &phon, &def, &ex, &tr, &related, &level, &savedAt); err != nil {
			s.fail(w, r, err)
			return
		}
		var rel []string
		_ = json.Unmarshal(related, &rel)
		if rel == nil {
			rel = []string{}
		}
		items = append(items, map[string]any{
			"id": id, "word": word, "partOfSpeech": pos, "phonetic": phon,
			"definition": def, "example": ex, "translationId": tr,
			"related": rel, "level": level,
		})
		stamps.add(savedAt, id)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	items, next := stamps.trim(items, limit)
	listResponseCursor(w, items, next)
}

func (s *Server) putSavedVocabulary(w http.ResponseWriter, r *http.Request) {
	var exists bool
	if err := s.pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM vocabulary_items WHERE id=$1 AND status='published')`,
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
	// Saving a word enrolls it in the SRS deck, due immediately
	// (docs/bmad/52); re-saving keeps the existing schedule.
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO vocabulary_reviews(user_id, vocabulary_id)
		VALUES($1,$2) ON CONFLICT DO NOTHING`,
		claims(r).Subject, r.PathValue("id")); err != nil {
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
	// PF11: unsave mirrors save — an unknown word is 404, not a
	// silent success that hides a client bug.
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
	// Unsaving removes the word from the SRS deck and its schedule;
	// review history events stay as mastery evidence.
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM vocabulary_reviews WHERE user_id=$1 AND vocabulary_id=$2`,
		claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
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
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	s.maybeDailyReminder(r)
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,title,body,kind,read_at,created_at FROM notifications
		WHERE user_id=$1
		AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, NULLIF($3,'')::uuid)
		     OR ($3='' AND created_at < $2::timestamptz))
		ORDER BY created_at DESC, id DESC LIMIT $4`,
		claims(r).Subject, nullTime(cursorAt, cursor), cursorID, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	var stamps pageStamps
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
		stamps.add(created, id)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	items, next := stamps.trim(items, limit)
	listResponseCursor(w, items, next)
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
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	userID := claims(r).Subject
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,kind,title,COALESCE(lesson_slug,''),duration_seconds,score_percent,xp,created_at
		FROM learning_activity_events WHERE user_id=$1
		AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, NULLIF($3,'')::uuid)
		     OR ($3='' AND created_at < $2::timestamptz))
		ORDER BY created_at DESC, id DESC LIMIT $4`,
		userID, nullTime(cursorAt, cursor), cursorID, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	type entry struct {
		at   time.Time
		item map[string]any
	}
	var entries []entry
	var stamps pageStamps
	for rows.Next() {
		var id, kind, title, lessonSlug string
		var duration, xp int
		var score *int
		var created time.Time
		if err := rows.Scan(&id, &kind, &title, &lessonSlug, &duration, &score, &xp, &created); err != nil {
			s.fail(w, r, err)
			return
		}
		item := map[string]any{
			"id": id, "type": kind, "title": title,
			"durationMinutes": (duration + 30) / 60, "xpEarned": xp,
			"at": created.UTC().Format(time.RFC3339),
		}
		if lessonSlug != "" {
			item["lessonId"] = lessonSlug
		}
		if score != nil {
			item["scorePct"] = *score
		}
		entries = append(entries, entry{created, item})
		stamps.add(created, id)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	items := make([]map[string]any, len(entries))
	for i, e := range entries {
		items[i] = e.item
	}
	items, next := stamps.trim(items, limit)
	entries = entries[:len(items)]
	if cursor == "" {
		var xp int
		var at time.Time
		err := s.pool.QueryRow(r.Context(), `
			SELECT delta,created_at FROM xp_ledger
			WHERE user_id=$1 AND reason='onboarding' ORDER BY created_at LIMIT 1`, userID).Scan(&xp, &at)
		if err == nil {
			entries = append(entries, entry{at, map[string]any{
				"id": "onboarding", "type": "onboarding",
				"title": "Onboarding completed", "durationMinutes": 0,
				"xpEarned": xp, "at": at.UTC().Format(time.RFC3339),
			}})
			sort.SliceStable(entries, func(i, j int) bool { return entries[i].at.After(entries[j].at) })
			items = items[:0]
			for _, e := range entries {
				items = append(items, e.item)
			}
		}
	}
	listResponseCursor(w, items, next)
}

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
		item, err := s.conversationJSONLimit(ctx, tx, c.id, c.mode, c.scen, title, c.status, c.started, c.ended, c.summary, c.setup, 20)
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
		segRows, err := tx.Query(ctx, `SELECT id,speaker,text,created_at FROM (
				SELECT id,speaker,text,created_at,started_offset_ms FROM voice_transcript_segments
				WHERE voice_session_id=$1 ORDER BY started_offset_ms DESC, created_at DESC LIMIT 20
			) recent ORDER BY started_offset_ms, created_at`, v.id)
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

// maybeDailyReminder adalah jalur lazy produsen reminder yang sama
// dengan scheduler background (evaluateReminderNudges di push.go):
// menghormati reminderTime + timezone learner dan dedupe key yang
// sama, jadi inbox read tidak pernah membuat reminder dobel.
func (s *Server) maybeDailyReminder(r *http.Request) {
	if err := s.evaluateReminderNudges(r.Context(), claims(r).Subject); err != nil {
		s.log.Error("lazy reminder", "err", err.Error())
	}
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
			device = "Unknown device"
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
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `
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
	// Perangkat push sesi itu ikut dicabut (docs/bmad/64).
	if err := revokePushDevicesForSession(ctx, tx, id, s.now()); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "revoked": true})
}

// revokeAllAuthSessions (QA29 S12): sign out everywhere else in
// one action; the current session stays.
func (s *Server) revokeAllAuthSessions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `
		UPDATE auth_sessions SET revoked_at=now(), revoke_reason='user_revoked_all'
		WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`,
		claims(r).Subject, claims(r).SessionID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens SET revoked_at=now()
		WHERE revoked_at IS NULL AND session_id IN (
			SELECT id FROM auth_sessions WHERE user_id=$1 AND id<>$2)`,
		claims(r).Subject, claims(r).SessionID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := revokePushDevicesExceptSession(ctx, tx,
		claims(r).Subject, claims(r).SessionID, s.now()); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revoked": tag.RowsAffected()})
}

// --- bookmarks, writing drafts, content reports (same 404 class) ---

func (s *Server) putBookmark(w http.ResponseWriter, r *http.Request) {
	if _, _, _, err := s.lessonExists(r, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	// QA29 S9: a locked lesson must not leak state through the
	// bookmark side door (start/complete already 403).
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(r.Context())
	if err := s.checkLessonAccess(r.Context(), tx, claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = tx.Commit(r.Context())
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
	if utf8.RuneCountInString(req.Text) > 20000 {
		s.fail(w, r, validationErr(map[string]string{"text": "Draft is too long"}))
		return
	}
	if _, _, _, err := s.lessonExists(r, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	// QA29 T6: drafts exist only for writing lessons; a speaking
	// lesson must not grow a writing draft through the side door.
	var kind string
	if err := s.pool.QueryRow(r.Context(), `SELECT kind FROM lessons
		WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`,
		r.PathValue("id")).Scan(&kind); err != nil {
		s.fail(w, r, err)
		return
	}
	if kind != "writing" {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"This lesson has no writing editor", nil)
		return
	}
	// QA29 S9: same lock as start/complete for writing lessons.
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(r.Context())
	if err := s.checkLessonAccess(r.Context(), tx, claims(r).Subject, r.PathValue("id")); err != nil {
		s.fail(w, r, err)
		return
	}
	_ = tx.Commit(r.Context())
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
	if !s.rateLimitUser(w, r, "content-report", claims(r).Subject, 20, time.Minute) {
		return
	}
	if req.TargetID == "" || utf8.RuneCountInString(req.TargetID) > 200 ||
		utf8.RuneCountInString(req.TargetType) > 50 ||
		utf8.RuneCountInString(req.Reason) > 2000 {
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
	idem := r.Header.Get("Idempotency-Key")
	var idemKey any
	if idem == "" {
		// QA29 S11: identical repeat without a key (double-tap /
		// retry) returns the original row instead of a duplicate.
		var existingID string
		err := s.pool.QueryRow(r.Context(), `SELECT id FROM content_reports
			WHERE user_id=$1 AND target_type=$2 AND target_id=$3 AND reason=$4
			AND created_at > now() - interval '10 minutes'
			ORDER BY created_at DESC LIMIT 1`,
			claims(r).Subject, req.TargetType, req.TargetID, req.Reason).Scan(&existingID)
		if err == nil {
			writeJSON(w, http.StatusOK, map[string]any{"id": existingID, "status": "received", "deduplicated": true})
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	if idem != "" {
		idemKey = idem
		var existingID string
		err := s.pool.QueryRow(r.Context(), `SELECT id FROM content_reports
			WHERE user_id=$1 AND idempotency_key=$2`, claims(r).Subject, idem).Scan(&existingID)
		if err == nil {
			writeJSON(w, http.StatusOK, map[string]any{"id": existingID, "status": "received"})
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	id := platform.NewUUID()
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO content_reports(id,user_id,target_type,target_id,reason,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
		id, claims(r).Subject, req.TargetType, req.TargetID, req.Reason, idemKey); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "status": "received"})
}
