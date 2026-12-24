package httpapi

// Bootstrap endpoints (audit 2026-12-24). Mobile fetchBootstrap loads
// preferences, saved vocabulary, notifications, history, assessment
// results, conversations and devices right after register/login.
// Those routes did not exist, so every create-account surfaced an
// "endpoint tidak ditemukan" toast even though sign-in succeeded.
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

func (s *Server) patchPreferences(w http.ResponseWriter, r *http.Request) {
	var patch map[string]any
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	if err := dec.Decode(&patch); err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "body tidak valid", nil)
		return
	}
	raw, _ := json.Marshal(patch)
	var merged []byte
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO user_preferences(user_id, prefs) VALUES($1,$2)
		ON CONFLICT (user_id) DO UPDATE
		  SET prefs = user_preferences.prefs || EXCLUDED.prefs, updated_at = now()
		RETURNING prefs`, claims(r).Subject, raw).Scan(&merged)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var prefs map[string]any
	if err := json.Unmarshal(merged, &prefs); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, prefs)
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
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "kosakata tidak ditemukan", nil)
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
	tag, err := s.pool.Exec(r.Context(), `
		INSERT INTO saved_vocabulary(user_id, vocabulary_id)
		SELECT $1, id FROM vocabulary_items WHERE id=$2
		ON CONFLICT DO NOTHING`, claims(r).Subject, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	_ = tag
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

// --- history: derived from the XP ledger (real activity) ---

func (s *Server) listHistory(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,delta,reason,ref,created_at FROM xp_ledger
		WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	for rows.Next() {
		var id, reason, ref string
		var delta int
		var created time.Time
		if err := rows.Scan(&id, &delta, &reason, &ref, &created); err != nil {
			s.fail(w, r, err)
			return
		}
		typ, title := "lesson", "Lesson activity"
		switch reason {
		case "onboarding":
			typ, title = "lesson", "Onboarding completed"
		case "lesson_complete", "attempt_pass":
			typ, title = "lesson", "Lesson completed"
		case "voice_session":
			typ, title = "voice", "Voice session"
		case "assessment":
			typ, title = "assessment", "Assessment completed"
		}
		items = append(items, map[string]any{
			"id": id, "date": created.UTC().Format(time.RFC3339), "title": title,
			"type": typ, "durationMinutes": 0, "xpEarned": delta, "lessonId": ref,
		})
	}
	listResponse(w, items)
}

// --- assessment results: derived from scored attempts ---

func (s *Server) listAssessmentResults(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT a.id,a.lesson_slug,a.score_percent,a.submitted_at,l.level
		FROM attempts a JOIN lessons l ON l.slug=a.lesson_slug AND l.version=a.lesson_version
		WHERE a.user_id=$1 AND a.status='scored' AND a.submitted_at IS NOT NULL
		ORDER BY a.submitted_at DESC LIMIT 100`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	var items []map[string]any
	for rows.Next() {
		var id, slug, level string
		var score *int
		var submitted time.Time
		if err := rows.Scan(&id, &slug, &score, &submitted, &level); err != nil {
			s.fail(w, r, err)
			return
		}
		scoreVal := 0
		if score != nil {
			scoreVal = *score
		}
		items = append(items, map[string]any{
			"id": id, "typeId": "lesson-check",
			"completedAt":    submitted.UTC().Format(time.RFC3339),
			"scorePercent":   scoreVal,
			"estimatedLevel": level,
			"skillScores":    map[string]any{},
			"answers":        []any{},
			"strengths":      []string{},
			"priorities":     []string{},
			"lessonId":       slug,
		})
	}
	listResponse(w, items)
}

// --- conversations: derived from real voice sessions + transcripts ---

func (s *Server) listConversations(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `
		SELECT id,setup,active_seconds,created_at FROM voice_sessions
		WHERE user_id=$1 AND status IN ('ended','cutoff')
		ORDER BY created_at DESC LIMIT 50`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	type sess struct {
		id      string
		setup   []byte
		seconds int
		created time.Time
	}
	var sessions []sess
	for rows.Next() {
		var v sess
		if err := rows.Scan(&v.id, &v.setup, &v.seconds, &v.created); err != nil {
			s.fail(w, r, err)
			return
		}
		sessions = append(sessions, v)
	}
	var items []map[string]any
	for _, v := range sessions {
		var setup map[string]any
		_ = json.Unmarshal(v.setup, &setup)
		modeID, _ := setup["modeId"].(string)
		scenarioID, _ := setup["scenarioId"].(string)
		segRows, err := s.pool.Query(r.Context(), `
			SELECT id,speaker,text,created_at FROM voice_transcript_segments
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
		items = append(items, map[string]any{
			"id": v.id, "modeId": modeID, "scenarioId": scenarioID,
			"title":           "Voice conversation",
			"startedAt":       v.created.UTC().Format(time.RFC3339),
			"durationMinutes": float64(v.seconds) / 60.0,
			"messages":        messages,
		})
	}
	listResponse(w, items)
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
			"sesi saat ini tidak bisa dicabut dari sini; gunakan logout", nil)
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
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "sesi tidak ditemukan", nil)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "revoked": true})
}

// --- bookmarks, writing drafts, content reports (same 404 class) ---

func (s *Server) putBookmark(w http.ResponseWriter, r *http.Request) {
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
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "targetId wajib", nil)
		return
	}
	if req.TargetType == "" {
		req.TargetType = "content"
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
