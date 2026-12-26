package httpapi

// Gelombang 7.2 (docs/bmad/20 §10): lesson start/step/complete on
// top of the existing attempt machine, plus readable bookmarks and
// writing drafts so they survive restart/device.

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

func (s *Server) lessonExists(r *http.Request, slug string) (version int, skill string, xpReward int, err error) {
	version, skill, xpReward, _, _, err = s.lessonMeta(r, slug)
	return
}

func (s *Server) lessonMeta(r *http.Request, slug string) (version int, skill string, xpReward, durationMinutes int, kind string, err error) {
	err = s.pool.QueryRow(r.Context(), `SELECT version,skill,xp_reward,duration_minutes,kind FROM lessons
		WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).
		Scan(&version, &skill, &xpReward, &durationMinutes, &kind)
	if isNoRows(err) {
		err = errNotFound
	}
	return
}

func (s *Server) startLesson(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("id")
	userID := claims(r).Subject
	ctx := r.Context()
	if _, _, _, err := s.lessonExists(r, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if err := s.checkLessonAccess(ctx, tx, userID, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	var state string
	var step int
	var draftRaw []byte
	err = tx.QueryRow(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,started_at)
		VALUES($1,$2,'sedang',now())
		ON CONFLICT (user_id,lesson_slug) DO UPDATE
		  SET started_at=COALESCE(lesson_progress.started_at, now())
		RETURNING state,current_step,draft_answers`, userID, slug).Scan(&state, &step, &draftRaw)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	// Q34-S1: saved draft answers ride along so a fresh context
	// resumes with answers selected, not a blank step.
	answers := map[string]string{}
	if state != "selesai" {
		_ = json.Unmarshal(draftRaw, &answers)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"lessonId": slug, "step": step, "state": lessonStateEN(state),
		"answers": answers})
}

func (s *Server) saveLessonStep(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Step int `json:"step"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Step < 0 || req.Step > 1000 {
		s.fail(w, r, validationErr(map[string]string{"step": "Invalid step"}))
		return
	}
	slug := r.PathValue("id")
	userID := claims(r).Subject
	ctx := r.Context()
	if _, _, _, err := s.lessonExists(r, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if err := s.checkLessonAccess(ctx, tx, userID, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,current_step,started_at)
		VALUES($1,$2,'sedang',$3,now())
		ON CONFLICT (user_id,lesson_slug) DO UPDATE SET current_step=EXCLUDED.current_step`,
		userID, slug, req.Step); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lessonId": slug, "step": req.Step, "saved": true})
}

type completeLessonReq struct {
	Answers []struct {
		QuestionID string `json:"questionId"`
		Value      string `json:"value"`
	} `json:"answers"`
	DurationSeconds int `json:"durationSeconds"`
}

// completeLesson scores MCQ answers server-side through the attempt
// machine; a lesson without scored questions awards completion XP
// exactly once. Score <70 does not complete the lesson.
func (s *Server) completeLesson(w http.ResponseWriter, r *http.Request) {
	var req completeLessonReq
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	if req.DurationSeconds < 0 || req.DurationSeconds > 86400 {
		s.fail(w, r, validationErr(map[string]string{"durationSeconds": "Invalid value"}))
		return
	}
	slug := r.PathValue("id")
	userID := claims(r).Subject
	idem := r.Header.Get("Idempotency-Key")
	ctx := r.Context()
	version, skill, xpReward, durationMinutes, kind, err := s.lessonMeta(r, slug)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if err := s.checkLessonAccess(ctx, tx, userID, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	// Idempotent replay of a scored attempt.
	if idem != "" {
		var storedScore *int
		var storedXP int
		var storedAnswers []byte
		err := tx.QueryRow(ctx, `SELECT score_percent,xp_awarded,answers FROM attempts
			WHERE user_id=$1 AND lesson_slug=$2 AND idempotency_key=$3 AND status='scored'`,
			userID, slug, idem).Scan(&storedScore, &storedXP, &storedAnswers)
		if err == nil {
			var detail []map[string]any
			_ = json.Unmarshal(storedAnswers, &detail)
			_ = tx.Commit(ctx)
			s.writeCompleteResult(w, r, slug, false, storedXP, storedScore, detail, 0)
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	rows, err := tx.Query(ctx, `SELECT slug,correct_index,explanation,jsonb_array_length(options)
		FROM exercises WHERE lesson_slug=$1 AND lesson_version=$2 ORDER BY sort_order`, slug, version)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type key struct {
		correct, nOpts int
		explanation    string
	}
	keys := map[string]key{}
	var order []string
	for rows.Next() {
		var exSlug, expl string
		var correct, n int
		if err := rows.Scan(&exSlug, &correct, &expl, &n); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		keys[exSlug] = key{correct, n, expl}
		order = append(order, exSlug)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var prevState string
	err = tx.QueryRow(ctx, `SELECT state FROM lesson_progress WHERE user_id=$1 AND lesson_slug=$2 FOR UPDATE`,
		userID, slug).Scan(&prevState)
	if err != nil && !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	alreadyDone := prevState == "selesai"

	// PF10-S1: a writing lesson completes on real writing, not on a
	// bare complete call. The saved draft must hold at least 10
	// words (the same floor the editor and feedback use). Repeat
	// completion of an already-finished lesson stays idempotent.
	if kind == "writing" && !alreadyDone {
		var draft string
		err := tx.QueryRow(ctx, `SELECT body FROM writing_drafts
			WHERE user_id=$1 AND lesson_slug=$2`, userID, slug).Scan(&draft)
		if err != nil && !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
		if len(strings.Fields(draft)) < 10 {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"Write at least 10 words before submitting this writing lesson", nil)
			return
		}
	}

	if len(order) == 0 {
		// Non-MCQ lesson: completion XP exactly once, no fake score.
		xp := 0
		if !alreadyDone {
			awarded, err := awardXP(ctx, tx, userID, xpReward, "lesson_complete", slug)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			xp = awarded
		}
		if _, err := tx.Exec(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,attempts,completed_at,started_at)
			VALUES($1,$2,'selesai',1,now(),now())
			ON CONFLICT (user_id,lesson_slug) DO UPDATE SET state='selesai',
			draft_answers='{}'::jsonb,current_step=0,
			completed_at=COALESCE(lesson_progress.completed_at,now())`, userID, slug); err != nil {
			s.fail(w, r, err)
			return
		}
		credited, record, err := s.lessonCredit(ctx, tx, userID, slug, req.DurationSeconds, durationMinutes)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		// PF06: the minutes cap must not swallow the completion
		// event itself (history/skill evidence) when credited=0.
		if record || !alreadyDone {
			// PF12-S1: writing completions are writing activity, so
			// the History writing filter and writing evidence exist.
			activityKind := "lesson"
			if kind == "writing" {
				activityKind = "writing"
			}
			var title string
			_ = tx.QueryRow(ctx, `SELECT title FROM lessons WHERE slug=$1 ORDER BY version DESC LIMIT 1`, slug).Scan(&title)
			if err := s.recordActivity(ctx, tx, userID, activityKind, slug+":"+idemOrNow(idem),
				"Lesson — "+title, credited, nil, skill, xp, slug); err != nil {
				s.fail(w, r, err)
				return
			}
		}
		if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
			s.fail(w, r, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		s.writeCompleteResult(w, r, slug, !alreadyDone, xp, nil, []map[string]any{}, credited)
		return
	}

	given := map[string]int{}
	for _, a := range req.Answers {
		k, ok := keys[a.QuestionID]
		if !ok {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"Answer for a question outside this lesson", nil)
			return
		}
		idx, err := strconv.Atoi(a.Value)
		if err != nil || idx < 0 || idx >= k.nOpts {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"Invalid answer value", nil)
			return
		}
		given[a.QuestionID] = idx
	}
	// An empty/partial submission must never reveal the answer key
	// or record mastery evidence: scoring only happens for a fully
	// answered lesson. The attempt stays unscored and retryable.
	if len(given) < len(order) {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Answer every question before submitting this lesson",
			map[string]any{"answered": len(given), "total": len(order)})
		return
	}
	correctCount := 0
	detail := []map[string]any{}
	for _, exSlug := range order {
		k := keys[exSlug]
		sel, answered := given[exSlug]
		ok := answered && sel == k.correct
		if ok {
			correctCount++
		}
		detail = append(detail, map[string]any{
			"questionId": exSlug, "exerciseId": exSlug, "selectedIndex": sel,
			"answered": answered, "correct": ok,
			"correctIndex": k.correct, "explanation": k.explanation,
		})
	}
	scorePct := correctCount * 100 / len(order)
	passed := scorePct >= 70
	firstCompletion := passed && !alreadyDone
	xp := 0
	if passed {
		if firstCompletion {
			xp = xpReward
		} else {
			earnedToday, err := s.repeatPassXPEarnedToday(ctx, tx, userID, slug)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if !earnedToday {
				xp = 5
			}
		}
	}
	// Record through the attempt machine (active attempt if any).
	attemptID := platform.NewUUID()
	var existingAttempt string
	err = tx.QueryRow(ctx, `SELECT id FROM attempts WHERE user_id=$1 AND lesson_slug=$2 AND status='active'`,
		userID, slug).Scan(&existingAttempt)
	if err == nil {
		attemptID = existingAttempt
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	} else {
		if _, err := tx.Exec(ctx, `INSERT INTO attempts(id,user_id,lesson_slug,lesson_version)
			VALUES($1,$2,$3,$4)`, attemptID, userID, slug, version); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	detailRaw, _ := json.Marshal(detail)
	var idemKey any
	if idem != "" {
		idemKey = idem
	}
	if _, err := tx.Exec(ctx, `UPDATE attempts SET status='scored',score_percent=$2,answers=$3,
		xp_awarded=$4,idempotency_key=$5,submitted_at=now() WHERE id=$1`,
		attemptID, scorePct, detailRaw, xp, idemKey); err != nil {
		s.fail(w, r, err)
		return
	}
	state := "sedang"
	if passed || alreadyDone {
		state = "selesai"
	}
	if _, err := tx.Exec(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,best_score,attempts,completed_at,started_at)
		VALUES($1,$2,$3,$4,1,CASE WHEN $3='selesai' THEN now() END,now())
		ON CONFLICT (user_id,lesson_slug) DO UPDATE SET state=EXCLUDED.state,
		best_score=GREATEST(lesson_progress.best_score,EXCLUDED.best_score),
		attempts=lesson_progress.attempts+1,
		draft_answers='{}'::jsonb,current_step=0,
		completed_at=COALESCE(lesson_progress.completed_at,EXCLUDED.completed_at)`,
		userID, slug, state, scorePct); err != nil {
		s.fail(w, r, err)
		return
	}
	if xp > 0 {
		reason := "attempt_pass"
		if firstCompletion {
			reason = "lesson_complete"
		}
		if _, err := awardXP(ctx, tx, userID, xp, reason, attemptID); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	var title string
	_ = tx.QueryRow(ctx, `SELECT title FROM lessons WHERE slug=$1 ORDER BY version DESC LIMIT 1`, slug).Scan(&title)
	credited, record, err := s.lessonCredit(ctx, tx, userID, slug, req.DurationSeconds, durationMinutes)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// PF06: a pass after a failed attempt the same day has
	// credited=0 (minutes already capped) but must still record
	// the activity event, or history/skills keep the fail only.
	if record || firstCompletion {
		activityKind := "lesson"
		if kind == "writing" {
			activityKind = "writing"
		}
		if err := s.recordActivity(ctx, tx, userID, activityKind, attemptID,
			"Lesson — "+title, credited, &scorePct, skill, xp, slug); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeCompleteResult(w, r, slug, firstCompletion, xp, &scorePct, detail, credited)
}

func idemOrNow(idem string) string {
	if idem != "" {
		return idem
	}
	return platform.NewUUID()
}

func (s *Server) writeCompleteResult(w http.ResponseWriter, r *http.Request, slug string,
	firstCompletion bool, xp int, score *int, detail []map[string]any, creditedSeconds int) {
	userID := claims(r).Subject
	var totalXP int
	_ = s.pool.QueryRow(r.Context(), `SELECT COALESCE(SUM(delta),0) FROM xp_ledger WHERE user_id=$1`, userID).Scan(&totalXP)
	out := map[string]any{
		"lessonId": slug, "firstCompletion": firstCompletion,
		"xpEarned": xp, "answers": detail,
		"creditedDurationSeconds": creditedSeconds,
		"progress":                map[string]any{"xp": totalXP},
	}
	// PF10-S4: a non-MCQ completion (e.g. writing) has no score but
	// IS passed; omitting "passed" made the client report failure
	// after the server had completed the lesson and awarded XP.
	out["passed"] = score == nil || *score >= 70
	if score != nil {
		out["scorePercent"] = *score
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listBookmarks(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT lesson_slug,saved_at FROM lesson_bookmarks
		WHERE user_id=$1 ORDER BY saved_at DESC LIMIT 200`, claims(r).Subject)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	ids := []string{}
	for rows.Next() {
		var slug string
		var savedAt time.Time
		if err := rows.Scan(&slug, &savedAt); err != nil {
			s.fail(w, r, err)
			return
		}
		ids = append(ids, slug)
		items = append(items, map[string]any{
			"id": slug, "lessonId": slug, "savedAt": iso(savedAt)})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": items, "lessonIds": ids, "nextCursor": nil})
}

func (s *Server) getWritingDraft(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("id")
	if _, _, _, err := s.lessonExists(r, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	var body string
	var updated time.Time
	err := s.pool.QueryRow(r.Context(), `SELECT body,updated_at FROM writing_drafts
		WHERE user_id=$1 AND lesson_slug=$2`, claims(r).Subject, slug).Scan(&body, &updated)
	if isNoRows(err) {
		writeJSON(w, http.StatusOK, map[string]any{
			"id": slug, "lessonId": slug, "text": "", "updatedAt": nil})
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": slug, "lessonId": slug, "text": body, "updatedAt": iso(updated)})
}

// saveLessonAnswer autosaves one in-progress lesson answer (Q34-S1)
// so it is restored from any context, not only the local draft.
// The question must belong to the lesson's current version and the
// value must be a valid option index — the same validation complete
// applies, so a draft can never hold an unscorable answer. Locked
// or Pro lessons are refused by checkLessonAccess like start/step.
func (s *Server) saveLessonAnswer(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Value string `json:"value"`
	}
	if !decode(w, r, &req) {
		return
	}
	slug, qid := r.PathValue("id"), r.PathValue("qid")
	userID := claims(r).Subject
	ctx := r.Context()
	version, _, _, err := s.lessonExists(r, slug)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if err := s.checkLessonAccess(ctx, tx, userID, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	var nOpts int
	err = tx.QueryRow(ctx, `SELECT jsonb_array_length(options) FROM exercises
		WHERE slug=$1 AND lesson_slug=$2 AND lesson_version=$3`,
		qid, slug, version).Scan(&nOpts)
	if isNoRows(err) {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Answer for a question outside this lesson", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	idx, err := strconv.Atoi(req.Value)
	if err != nil || idx < 0 || idx >= nOpts {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Invalid answer value", nil)
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,draft_answers,started_at)
		VALUES($1,$2,'sedang',jsonb_build_object($3::text,$4::text),now())
		ON CONFLICT (user_id,lesson_slug) DO UPDATE
		  SET draft_answers=lesson_progress.draft_answers || EXCLUDED.draft_answers`,
		userID, slug, qid, req.Value); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"lessonId": slug, "questionId": qid, "saved": true})
}

// clearLessonAnswers discards the server draft for a fresh retry
// (Q34-S1): after a scored attempt the answers were revealed, so
// they must never come back as a restored draft.
func (s *Server) clearLessonAnswers(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("id")
	userID := claims(r).Subject
	ctx := r.Context()
	if _, _, _, err := s.lessonExists(r, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if err := s.checkLessonAccess(ctx, tx, userID, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE lesson_progress
		SET draft_answers='{}'::jsonb,current_step=0
		WHERE user_id=$1 AND lesson_slug=$2`, userID, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"lessonId": slug, "cleared": true})
}
