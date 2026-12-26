package httpapi

import (
	"encoding/json"
	"net/http"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// Multiple-choice assessment: deterministic server scoring (PRD §4.4).
// Pass threshold 70%. XP: first completion +20, later pass +5.

func (s *Server) startAttempt(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	userID := claims(r).Subject
	ctx := r.Context()
	var version int
	err := s.pool.QueryRow(ctx, `SELECT version FROM lessons WHERE slug=$1 AND status='published'
		ORDER BY version DESC LIMIT 1`, slug).Scan(&version)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// Pro lessons are enforced server-side, not just in the UI.
	{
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
		_ = tx.Rollback(ctx)
	}
	// One active attempt per lesson: starting again returns the same one.
	var attemptID string
	err = s.pool.QueryRow(ctx, `SELECT id FROM attempts WHERE user_id=$1 AND lesson_slug=$2 AND status='active'`,
		userID, slug).Scan(&attemptID)
	if isNoRows(err) {
		attemptID = platform.NewUUID()
		if _, err := s.pool.Exec(ctx, `INSERT INTO attempts(id,user_id,lesson_slug,lesson_version)
			VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, attemptID, userID, slug, version); err != nil {
			s.fail(w, r, err)
			return
		}
		// Lost a race: fetch the winner.
		if err := s.pool.QueryRow(ctx, `SELECT id FROM attempts WHERE user_id=$1 AND lesson_slug=$2 AND status='active'`,
			userID, slug).Scan(&attemptID); err != nil {
			s.fail(w, r, err)
			return
		}
	} else if err != nil {
		s.fail(w, r, err)
		return
	}
	ex, err := s.lessonExercises(r, slug, version)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"attemptId": attemptID, "lessonId": slug, "lessonVersion": version,
		"status": "active", "exercises": ex,
	})
}

type submitReq struct {
	Answers []struct {
		ExerciseID    string `json:"exerciseId"`
		SelectedIndex int    `json:"selectedIndex"`
	} `json:"answers"`
}

func (s *Server) submitAttempt(w http.ResponseWriter, r *http.Request) {
	var req submitReq
	if !decode(w, r, &req) { // unknown fields (xp, activeMinutes, ...) rejected
		return
	}
	userID := claims(r).Subject
	attemptID := r.PathValue("id")
	idem := r.Header.Get("Idempotency-Key")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var lessonSlug, status string
	var lessonVersion int
	var score *int
	var xpAwarded int
	var storedKey *string
	var storedAnswers json.RawMessage
	err = tx.QueryRow(ctx, `SELECT lesson_slug,lesson_version,status,score_percent,xp_awarded,idempotency_key,answers
		FROM attempts WHERE id=$1 AND user_id=$2 FOR UPDATE`, attemptID, userID).
		Scan(&lessonSlug, &lessonVersion, &status, &score, &xpAwarded, &storedKey, &storedAnswers)
	if isNoRows(err) {
		s.fail(w, r, errNotFound) // other user's attempt looks nonexistent
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if status == "scored" {
		if idem != "" && storedKey != nil && *storedKey == idem {
			// Idempotent replay: identical result, no second XP.
			var detail []map[string]any
			_ = json.Unmarshal(storedAnswers, &detail)
			writeJSON(w, http.StatusOK, map[string]any{
				"attemptId": attemptID, "lessonId": lessonSlug, "status": "scored",
				"scorePercent": *score, "passed": *score >= 70, "xpAwarded": xpAwarded,
				"answers": detail, "idempotentReplay": true,
			})
			return
		}
		writeErr(w, r, http.StatusConflict, "CONFLICT", "This attempt has already been scored", nil)
		return
	}
	rows, err := tx.Query(ctx, `SELECT slug,correct_index,explanation,jsonb_array_length(options)
		FROM exercises WHERE lesson_slug=$1 AND lesson_version=$2 ORDER BY sort_order`, lessonSlug, lessonVersion)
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
		var slug, expl string
		var correct, n int
		if err := rows.Scan(&slug, &correct, &expl, &n); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		keys[slug] = key{correct, n, expl}
		order = append(order, slug)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	given := map[string]int{}
	for _, a := range req.Answers {
		k, ok := keys[a.ExerciseID]
		if !ok {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"Answer for a question outside this attempt", nil)
			return
		}
		if a.SelectedIndex < 0 || a.SelectedIndex >= k.nOpts {
			writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
				"selectedIndex is out of range", nil)
			return
		}
		given[a.ExerciseID] = a.SelectedIndex
	}
	// Same rule as lesson complete: an empty/partial submit reveals
	// no correctIndex and records no score/activity evidence; the
	// attempt stays active for a real submission.
	if len(order) > 0 && len(given) < len(order) {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Answer every question before submitting this attempt",
			map[string]any{"answered": len(given), "total": len(order)})
		return
	}
	correctCount := 0
	detail := []map[string]any{}
	for _, slug := range order {
		k := keys[slug]
		sel, answered := given[slug]
		ok := answered && sel == k.correct
		if ok {
			correctCount++
		}
		detail = append(detail, map[string]any{
			"exerciseId": slug, "selectedIndex": sel, "answered": answered,
			"correct": ok, "correctIndex": k.correct, "explanation": k.explanation,
		})
	}
	scorePct := 0
	if len(order) > 0 {
		scorePct = correctCount * 100 / len(order)
	}
	passed := scorePct >= 70
	// Progress + XP.
	var prevState string
	err = tx.QueryRow(ctx, `SELECT state FROM lesson_progress WHERE user_id=$1 AND lesson_slug=$2 FOR UPDATE`,
		userID, lessonSlug).Scan(&prevState)
	firstCompletion := passed && (isNoRows(err) || prevState != "selesai")
	if err != nil && !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	xp := 0
	if passed {
		if firstCompletion {
			xp = 20
		} else {
			earnedToday, err := s.repeatPassXPEarnedToday(ctx, tx, userID, lessonSlug)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if !earnedToday {
				xp = 5
			}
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
	if passed || prevState == "selesai" {
		state = "selesai"
	}
	if _, err := tx.Exec(ctx, `INSERT INTO lesson_progress(user_id,lesson_slug,state,best_score,attempts,completed_at)
		VALUES($1,$2,$3,$4,1,CASE WHEN $3='selesai' THEN now() END)
		ON CONFLICT (user_id,lesson_slug) DO UPDATE SET state=EXCLUDED.state,
		best_score=GREATEST(lesson_progress.best_score,EXCLUDED.best_score),
		attempts=lesson_progress.attempts+1,
		completed_at=COALESCE(lesson_progress.completed_at,EXCLUDED.completed_at)`,
		userID, lessonSlug, state, scorePct); err != nil {
		s.fail(w, r, err)
		return
	}
	if xp > 0 {
		reason := "attempt_pass"
		if firstCompletion {
			reason = "lesson_complete"
		}
		if _, err := tx.Exec(ctx, `INSERT INTO xp_ledger(id,user_id,delta,reason,ref)
			VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
			platform.NewUUID(), userID, xp, reason, attemptID); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	// Real activity event (minutes unknown here: 0, never invented)
	// + streak day + milestone evaluation.
	var lessonTitle, lessonSkill string
	var lessonDuration int
	_ = tx.QueryRow(ctx, `SELECT title,skill,duration_minutes FROM lessons WHERE slug=$1 ORDER BY version DESC LIMIT 1`,
		lessonSlug).Scan(&lessonTitle, &lessonSkill, &lessonDuration)
	_, record, err := s.lessonCredit(ctx, tx, userID, lessonSlug, 0, lessonDuration)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if record || firstCompletion { // PF06: first pass survives the minutes cap
		if err := s.recordActivity(ctx, tx, userID, "lesson", attemptID,
			"Lesson — "+lessonTitle, 0, &scorePct, lessonSkill, xp, lessonSlug); err != nil {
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
	writeJSON(w, http.StatusOK, map[string]any{
		"attemptId": attemptID, "lessonId": lessonSlug, "status": "scored",
		"scorePercent": scorePct, "passed": passed, "xpAwarded": xp,
		"firstCompletion": firstCompletion, "answers": detail,
	})
}
