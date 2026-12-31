package httpapi

// Gelombang 4 (docs/bmad/20 §7): independent assessments. Scoring is
// deterministic server-side (MCQ/fill-in/matching); open answers use a
// transparent labelled rubric (length + linking words), never an AI
// score claim. Answer keys never leave before submit; review is the
// only place they appear, own result only.

import (
	"context"
	cryptorand "crypto/rand"
	"encoding/json"
	"math/big"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

type assessmentQuestion struct {
	Slug            string
	Kind            string
	Skill           string
	Prompt          string
	Passage         string
	Transcript      string
	Options         []string
	CorrectIndex    *int
	AcceptedAnswers []string
	Pairs           []struct {
		Left  string `json:"left"`
		Right string `json:"right"`
	}
	Explanation string
	Points      int
}

// loadAssessmentQuestions loads the attempt's questions. When the
// attempt pinned question versions at start (question_versions,
// migrasi 0032) those exact rows load even after a newer version is
// published and the pinned one archived — grading/review always use
// the key the learner saw. Legacy attempts without pins fall back
// to the currently published version.
func loadAssessmentQuestions(ctx context.Context, tx pgx.Tx, slugs []string,
	versions map[string]int) ([]assessmentQuestion, error) {
	query := `SELECT slug,kind,skill,prompt,passage,transcript,options,
		correct_index,accepted_answers,pairs,explanation,points
		FROM assessment_questions WHERE slug=ANY($1) AND status='published'`
	args := []any{slugs}
	if len(versions) > 0 {
		raw, _ := json.Marshal(versions)
		query = `SELECT slug,kind,skill,prompt,passage,transcript,options,
			correct_index,accepted_answers,pairs,explanation,points
			FROM assessment_questions q WHERE q.slug=ANY($1) AND EXISTS (
				SELECT 1 FROM jsonb_each_text($2::jsonb) kv
				WHERE kv.key=q.slug AND kv.value::int=q.version)`
		args = append(args, raw)
	}
	rows, err := tx.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []assessmentQuestion
	for rows.Next() {
		var q assessmentQuestion
		var opts, accepted, pairs []byte
		if err := rows.Scan(&q.Slug, &q.Kind, &q.Skill, &q.Prompt, &q.Passage, &q.Transcript,
			&opts, &q.CorrectIndex, &accepted, &pairs, &q.Explanation, &q.Points); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(opts, &q.Options)
		_ = json.Unmarshal(accepted, &q.AcceptedAnswers)
		_ = json.Unmarshal(pairs, &q.Pairs)
		out = append(out, q)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Preserve the attempt's (shuffled) slug order.
	bySlug := map[string]assessmentQuestion{}
	for _, q := range out {
		bySlug[q.Slug] = q
	}
	ordered := make([]assessmentQuestion, 0, len(slugs))
	for _, slug := range slugs {
		if q, ok := bySlug[slug]; ok {
			ordered = append(ordered, q)
		}
	}
	return ordered, nil
}

// shuffleSlugs randomises question order per attempt so a peeked
// attempt does not reveal a fixed sequence (audit H-5).
func shuffleSlugs(slugs []string) []string {
	out := append([]string{}, slugs...)
	for i := len(out) - 1; i > 0; i-- {
		n, err := cryptorand.Int(cryptorand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			break
		}
		j := int(n.Int64())
		out[i], out[j] = out[j], out[i]
	}
	return out
}

// optionPermutation returns displayed->canonical index mapping,
// deterministic per attempt+question so save-answer can unshuffle
// the learner's displayed choice back to the canonical index.
func optionPermutation(attemptID, slug string, n int) []int {
	perm := make([]int, n)
	for i := range perm {
		perm[i] = i
	}
	seed := 0
	for _, c := range attemptID + "|" + slug + "|options" {
		seed = seed*31 + int(c)
	}
	for i := n - 1; i > 0; i-- {
		seed = seed*1103515245 + 12345
		j := (seed >> 16) % (i + 1)
		if j < 0 {
			j = -j
		}
		perm[i], perm[j] = perm[j], perm[i]
	}
	return perm
}

// publicQuestion strips the answer key. Matching ships left/right as
// separate lists, right side deterministically shuffled per attempt so
// the pairing is not leaked by order. The listening transcript is
// part of the answer key: it is only included in post-submit review
// (includeTranscript), never in the attempt payload (audit H-5).
// Options are shuffled per attempt; the client answers with the
// displayed index and the server unshuffles on save.
func publicQuestion(q assessmentQuestion, attemptID string, includeTranscript bool) map[string]any {
	out := map[string]any{
		"id": q.Slug, "kind": q.Kind, "skill": q.Skill, "prompt": q.Prompt,
		"points": q.Points,
	}
	if q.Passage != "" {
		out["passage"] = q.Passage
	}
	if includeTranscript && q.Transcript != "" {
		out["transcript"] = q.Transcript
	}
	if q.Kind == "listening" {
		// Honest: no audio asset exists yet, and the transcript is
		// withheld until review so listening is not read off payload.
		out["audioAvailable"] = false
	}
	if len(q.Options) > 0 {
		perm := optionPermutation(attemptID, q.Slug, len(q.Options))
		displayed := make([]string, len(q.Options))
		for i, canonical := range perm {
			displayed[i] = q.Options[canonical]
		}
		out["options"] = displayed
	}
	if len(q.Pairs) > 0 {
		left := []string{}
		right := []string{}
		for _, p := range q.Pairs {
			left = append(left, p.Left)
			right = append(right, p.Right)
		}
		// Deterministic shuffle seeded by attempt+question.
		seed := 0
		for _, c := range attemptID + q.Slug {
			seed = seed*31 + int(c)
		}
		for i := len(right) - 1; i > 0; i-- {
			seed = seed*1103515245 + 12345
			j := (seed >> 16) % (i + 1)
			if j < 0 {
				j = -j
			}
			right[i], right[j] = right[j], right[i]
		}
		// Derange: no right item may sit at its pair's position, or
		// position alone would leak (part of) the pairing.
		if len(right) > 1 {
			fixed := []int{}
			for i, p := range q.Pairs {
				if right[i] == p.Right {
					fixed = append(fixed, i)
				}
			}
			if len(fixed) == 1 {
				j := (fixed[0] + 1) % len(right)
				right[fixed[0]], right[j] = right[j], right[fixed[0]]
			} else if len(fixed) > 1 {
				// Rotate the fixed positions' values cyclically:
				// every fixed item moves, none lands on its pair
				// (pair values are distinct), odd counts included.
				last := right[fixed[len(fixed)-1]]
				for k := len(fixed) - 1; k > 0; k-- {
					right[fixed[k]] = right[fixed[k-1]]
				}
				right[fixed[0]] = last
			}
		}
		out["matchingLeft"] = left
		out["matchingRight"] = right
	}
	return out
}

func (s *Server) listAssessmentTypes(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	rows, err := s.pool.Query(ctx, `SELECT t.slug,t.title,t.description,t.duration_minutes,
		t.skills,t.affects_path,t.timed,t.retake_cooldown_hours,t.retake_policy,
		(SELECT MAX(a.submitted_at)
		 FROM assessment_attempts a
		 WHERE a.user_id=$1 AND a.type_slug=t.slug
		   AND a.status='submitted'),
		act.id,act.deadline_at,
		COALESCE(jsonb_array_length(act.question_slugs),0),
		(SELECT COUNT(*) FROM assessment_answers aa
		 WHERE aa.attempt_id=act.id AND btrim(aa.value)<>'')
		FROM assessment_types t
		LEFT JOIN assessment_attempts act
		  ON act.user_id=$1 AND act.type_slug=t.slug AND act.status='active'
		WHERE t.status='published' ORDER BY t.sort_order,t.slug`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, title, desc, policy string
		var duration, cooldown int
		var skills []byte
		var affects, timed bool
		var lastSubmitted *time.Time
		var activeID *string
		var activeDeadline *time.Time
		var activeQuestions, activeAnswered int
		if err := rows.Scan(&slug, &title, &desc, &duration, &skills, &affects, &timed,
			&cooldown, &policy, &lastSubmitted,
			&activeID, &activeDeadline, &activeQuestions, &activeAnswered); err != nil {
			s.fail(w, r, err)
			return
		}
		var skillList []string
		_ = json.Unmarshal(skills, &skillList)
		var availableAt any
		if cooldown > 0 && lastSubmitted != nil {
			at := lastSubmitted.Add(time.Duration(cooldown) * time.Hour)
			if at.After(s.now()) {
				availableAt = iso(at)
			}
		}
		// Q34-S1: surface the running attempt (any device) so the
		// center can offer Resume with the real answered count and
		// deadline. An attempt past its deadline+grace is not
		// resumable and is not advertised; start closes it honestly.
		var activeAttempt any
		if activeID != nil && (activeDeadline == nil ||
			!s.now().After(activeDeadline.Add(assessmentDeadlineGrace))) {
			var deadlineAt any
			if activeDeadline != nil {
				deadlineAt = iso(*activeDeadline)
			}
			activeAttempt = map[string]any{
				"attemptId": *activeID, "answeredCount": activeAnswered,
				"questionCount": activeQuestions, "deadlineAt": deadlineAt,
			}
		}
		items = append(items, map[string]any{
			"id": slug, "title": title, "description": desc,
			"durationMinutes": duration, "skills": skillList,
			"affectsPath": affects, "timed": timed, "retakePolicy": policy,
			"availableAt": availableAt, "activeAttempt": activeAttempt,
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

const assessmentDeadlineGrace = 30 * time.Second

func (s *Server) startAssessmentAttempt(w http.ResponseWriter, r *http.Request) {
	var req struct {
		TypeID string `json:"typeId"`
	}
	if !decode(w, r, &req) {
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
	// Serialize attempt creation per user (cooldown + one-active).
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	var duration, cooldown int
	var timed bool
	err = tx.QueryRow(ctx, `SELECT duration_minutes,timed,retake_cooldown_hours
		FROM assessment_types WHERE slug=$1 AND status='published'`, req.TypeID).
		Scan(&duration, &timed, &cooldown)
	if isNoRows(err) {
		s.fail(w, r, validationErr(map[string]string{"typeId": "Unknown assessment type"}))
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// Idempotency: replay only a still-active attempt of the same
	// type. A closed attempt's questions are never handed out again
	// (review has already opened the answer key).
	var attemptID string
	var questionSlugsRaw, questionVersionsRaw []byte
	var deadline *time.Time
	if idem != "" {
		var idemType, idemStatus string
		err := tx.QueryRow(ctx, `SELECT id,type_slug,status,question_slugs,question_versions,deadline_at
			FROM assessment_attempts WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE`,
			userID, idem).Scan(&attemptID, &idemType, &idemStatus, &questionSlugsRaw, &questionVersionsRaw, &deadline)
		if err == nil {
			if idemType != req.TypeID {
				writeErr(w, r, http.StatusConflict, "CONFLICT",
					"Idempotency-Key was already used for a different assessment type", nil)
				return
			}
			if idemStatus != "active" {
				writeErr(w, r, http.StatusConflict, "CONFLICT",
					"This attempt is already closed; start a new attempt", nil)
				return
			}
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		} else {
			attemptID = ""
		}
	}
	if attemptID == "" {
		// Resume the one active attempt for this type, unless its
		// deadline has passed: then it closes as abandoned with no
		// score and no cooldown (QA32 T1: only a submitted result
		// starts the retake cooldown).
		err := tx.QueryRow(ctx, `SELECT id,question_slugs,question_versions,deadline_at FROM assessment_attempts
			WHERE user_id=$1 AND type_slug=$2 AND status='active' FOR UPDATE`,
			userID, req.TypeID).Scan(&attemptID, &questionSlugsRaw, &questionVersionsRaw, &deadline)
		if err != nil && !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
		if err == nil && deadline != nil && s.now().After(deadline.Add(assessmentDeadlineGrace)) {
			if _, err := tx.Exec(ctx, `UPDATE assessment_attempts
				SET status='abandoned',abandoned_at=$2 WHERE id=$1`,
				attemptID, s.now()); err != nil {
				s.fail(w, r, err)
				return
			}
			attemptID, questionSlugsRaw, questionVersionsRaw, deadline = "", nil, nil, nil
		}
	}
	if attemptID == "" {
		if cooldown > 0 {
			var last *time.Time
			if err := tx.QueryRow(ctx, `SELECT MAX(submitted_at)
				FROM assessment_attempts
				WHERE user_id=$1 AND type_slug=$2 AND status='submitted'`,
				userID, req.TypeID).Scan(&last); err != nil {
				s.fail(w, r, err)
				return
			}
			if last != nil && !last.IsZero() {
				available := last.Add(time.Duration(cooldown) * time.Hour)
				if available.After(s.now()) {
					writeErr(w, r, http.StatusConflict, "RETAKE_NOT_ALLOWED",
						"This assessment is still in its retake cooldown",
						map[string]any{"availableAt": iso(available)})
					return
				}
			}
		}
		rows, err := tx.Query(ctx, `SELECT slug,version FROM assessment_questions
			WHERE $1=ANY(type_slugs) AND status='published' ORDER BY sort_order,slug`, req.TypeID)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		var slugs []string
		versions := map[string]int{}
		for rows.Next() {
			var slug string
			var qVersion int
			if err := rows.Scan(&slug, &qVersion); err != nil {
				rows.Close()
				s.fail(w, r, err)
				return
			}
			slugs = append(slugs, slug)
			versions[slug] = qVersion
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			s.fail(w, r, err)
			return
		}
		if len(slugs) == 0 {
			writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
				"No questions are available for this assessment yet", nil)
			return
		}
		slugs = shuffleSlugs(slugs)
		attemptID = platform.NewUUID()
		questionSlugsRaw, _ = json.Marshal(slugs)
		questionVersionsRaw, _ = json.Marshal(versions)
		var deadlineVal any
		if timed {
			d := s.now().Add(time.Duration(duration) * time.Minute)
			deadline = &d
			deadlineVal = d
		}
		var idemKey any
		if idem != "" {
			idemKey = idem
		}
		if _, err := tx.Exec(ctx, `INSERT INTO assessment_attempts
			(id,user_id,type_slug,question_slugs,question_versions,deadline_at,idempotency_key)
			VALUES($1,$2,$3,$4,$5,$6,$7)`,
			attemptID, userID, req.TypeID, questionSlugsRaw, questionVersionsRaw, deadlineVal, idemKey); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	var slugs []string
	_ = json.Unmarshal(questionSlugsRaw, &slugs)
	versions := map[string]int{}
	_ = json.Unmarshal(questionVersionsRaw, &versions)
	questions, err := loadAssessmentQuestions(ctx, tx, slugs, versions)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	public := []map[string]any{}
	for _, q := range questions {
		// PF07-T3: no assessment audio exists yet, so the listening
		// transcript ships with the attempt and the UI labels it as a
		// transcript to read (instructions already promise this).
		// Withholding it made the question a pure guess that still
		// moved the placement level.
		public = append(public, publicQuestion(q, attemptID, true))
	}
	// Saved answers ride along so a refreshed client can resume
	// exactly where it left off (audit 26 T1, server side).
	savedAnswers := map[string]string{}
	arows, err := tx.Query(ctx, `SELECT question_slug,value FROM assessment_answers WHERE attempt_id=$1`, attemptID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for arows.Next() {
		var slug, value string
		if err := arows.Scan(&slug, &value); err != nil {
			arows.Close()
			s.fail(w, r, err)
			return
		}
		// MCQ values are stored canonical; hand back the displayed
		// index the client originally picked.
		for _, q := range questions {
			if q.Slug == slug && len(q.Options) > 0 {
				if canonical, err := strconv.Atoi(value); err == nil {
					perm := optionPermutation(attemptID, slug, len(q.Options))
					for displayed, c := range perm {
						if c == canonical {
							value = strconv.Itoa(displayed)
						}
					}
				}
			}
		}
		savedAnswers[slug] = value
	}
	arows.Close()
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	out := map[string]any{
		"attemptId": attemptID, "typeId": req.TypeID, "questions": public,
		"answers": savedAnswers,
	}
	if deadline != nil {
		left := int(time.Until(*deadline).Seconds())
		if left < 0 {
			left = 0
		}
		out["timeLimitSeconds"] = left
		out["deadlineAt"] = iso(*deadline)
	} else {
		out["timeLimitSeconds"] = nil
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) saveAssessmentAnswer(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Value string `json:"value"`
	}
	if !decode(w, r, &req) {
		return
	}
	if len(req.Value) > 5000 {
		s.fail(w, r, validationErr(map[string]string{"value": "Too long"}))
		return
	}
	userID, attemptID, qid := claims(r).Subject, r.PathValue("id"), r.PathValue("qid")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var status string
	var slugsRaw, versionsRaw []byte
	var deadline *time.Time
	err = tx.QueryRow(ctx, `SELECT status,question_slugs,question_versions,deadline_at FROM assessment_attempts
		WHERE id=$1 AND user_id=$2 FOR UPDATE`, attemptID, userID).Scan(&status, &slugsRaw, &versionsRaw, &deadline)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if status != "active" {
		writeErr(w, r, http.StatusConflict, "CONFLICT", "This attempt is already closed", nil)
		return
	}
	if deadline != nil && s.now().After(deadline.Add(assessmentDeadlineGrace)) {
		writeErr(w, r, http.StatusGone, "DEADLINE_PASSED",
			"The assessment deadline has passed; answers can no longer be saved", nil)
		return
	}
	var slugs []string
	_ = json.Unmarshal(slugsRaw, &slugs)
	found := false
	for _, slug := range slugs {
		if slug == qid {
			found = true
		}
	}
	if !found {
		s.fail(w, r, errNotFound)
		return
	}
	// MCQ answers arrive as displayed (shuffled) indexes; store the
	// canonical index so scoring/review stay order-independent.
	{
		versions := map[string]int{}
		_ = json.Unmarshal(versionsRaw, &versions)
		questions, err := loadAssessmentQuestions(ctx, tx, []string{qid}, versions)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if len(questions) == 1 && questions[0].Kind == "fill-in" {
			req.Value = strings.TrimSpace(req.Value)
		}
		if len(questions) == 1 && len(questions[0].Options) > 0 && strings.TrimSpace(req.Value) != "" {
			// PF07-R: an empty value clears the answer (client re-sends
			// every answer on submit); it is not an invalid index.
			displayed, err := strconv.Atoi(strings.TrimSpace(req.Value))
			if err != nil || displayed < 0 || displayed >= len(questions[0].Options) {
				s.fail(w, r, validationErr(map[string]string{"value": "Invalid option index"}))
				return
			}
			perm := optionPermutation(attemptID, qid, len(questions[0].Options))
			req.Value = strconv.Itoa(perm[displayed])
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO assessment_answers(attempt_id,question_slug,value)
		VALUES($1,$2,$3) ON CONFLICT (attempt_id,question_slug)
		DO UPDATE SET value=EXCLUDED.value,updated_at=now()`, attemptID, qid, req.Value); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"attemptId": attemptID, "questionId": qid, "saved": true})
}

func (s *Server) abandonAssessmentAttempt(w http.ResponseWriter, r *http.Request) {
	// QA32 T1: abandoning before submit never starts the retake
	// cooldown. No result exists to protect, question order and
	// option order are shuffled per attempt, and placement only
	// guides the learner's own path — locking someone out for
	// 14 days for an accidental tap (or a dropped connection)
	// punishes the learner without protecting any credential.
	// The cooldown applies only after a submitted, scored result.
	tag, err := s.pool.Exec(r.Context(), `UPDATE assessment_attempts
		SET status='abandoned', abandoned_at=$3
		WHERE id=$1 AND user_id=$2 AND status='active'`,
		r.PathValue("id"), claims(r).Subject, s.now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 {
		s.fail(w, r, errNotFound)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"attemptId": r.PathValue("id"), "status": "abandoned",
		"cooldownApplied": false, "canRetakeImmediately": true,
	})
}

var linkingWords = []string{"because", "but", "and", "so", "then", "first", "after", "however", "although", "also", "when", "if"}

// rubricScore is the transparent open-answer rubric (ADR-6): word
// count + linking words. Labelled rubric, not an AI judgement.
func rubricScore(value string, points int) int {
	words := strings.Fields(strings.ToLower(value))
	if len(words) < 5 {
		return 0
	}
	score := points / 3
	if len(words) >= 15 {
		score = points * 2 / 3
	}
	if len(words) >= 30 {
		score = points * 4 / 5
	}
	links := 0
	wordSet := map[string]bool{}
	for _, w := range words {
		wordSet[strings.Trim(w, ".,!?;:")] = true
	}
	for _, lw := range linkingWords {
		if wordSet[lw] {
			links++
		}
	}
	if links >= 2 && score < points {
		score = points
	} else if links == 1 && score < points {
		score += points / 10
		if score > points {
			score = points
		}
	}
	// Repetition farming ("word word word because and ...") caps at
	// half points: most words must be distinct.
	if len(words) >= 10 && float64(len(wordSet))/float64(len(words)) < 0.5 && score > points/2 {
		score = points / 2
	}
	return score
}

// levelForScore maps a placement/periodic-review score (mixed-level
// bank) to an estimate. It must NOT be used for per-level
// assessments: 100% on the A1 bank proves A1, not B2 (audit 48 K-01).
func levelForScore(scorePercent int) string {
	switch {
	case scorePercent >= 90:
		return "B2"
	case scorePercent >= 75:
		return "B1"
	case scorePercent >= 55:
		return "A2"
	case scorePercent >= 35:
		return "A1"
	default:
		return "Pre-A1"
	}
}

var cefrLadder = []string{"Pre-A1", "A1", "A2", "B1", "B2", "C1"}

// estimatedLevelFor is relative to the assessment taken. A per-level
// assessment ("level-a1".."level-c1") can only evidence its own
// level: >=70% (the lesson pass bar) demonstrates that level —
// never the next one up — 50-69% evidences the level below, and
// below that two rungs down (floored at Pre-A1). Mixed banks
// (placement, periodic-review, skill-check, lesson-quiz) keep the
// absolute mapping.
func estimatedLevelFor(typeSlug string, scorePercent int) string {
	if strings.HasPrefix(typeSlug, "level-") {
		level := strings.ToUpper(strings.TrimPrefix(typeSlug, "level-"))
		for i, rung := range cefrLadder {
			if rung != level {
				continue
			}
			switch {
			case scorePercent >= 70:
				return level
			case scorePercent >= 50 && i > 0:
				return cefrLadder[i-1]
			case i > 1:
				return cefrLadder[i-2]
			default:
				return "Pre-A1"
			}
		}
	}
	return levelForScore(scorePercent)
}

// scoreAssessmentAnswer returns points earned and correctness
// (nil correctness = rubric-scored open answer).
func scoreAssessmentAnswer(q assessmentQuestion, value string) (int, *bool) {
	yes, no := true, false
	switch q.Kind {
	case "multiple-choice", "listening", "reading":
		idx, err := strconv.Atoi(strings.TrimSpace(value))
		if err == nil && q.CorrectIndex != nil && idx == *q.CorrectIndex {
			return q.Points, &yes
		}
		return 0, &no
	case "fill-in":
		given := strings.ToLower(strings.TrimSpace(value))
		for _, accepted := range q.AcceptedAnswers {
			if given == strings.ToLower(strings.TrimSpace(accepted)) {
				return q.Points, &yes
			}
		}
		return 0, &no
	case "matching":
		// Value: the client sends rights pipe-joined in left order
		// ("right1|right2|right3"); JSON object {left: right} and
		// "left=right;left=right" stay accepted for older clients.
		// PF07-T1: pipe format was unparsed, so a fully correct
		// matching answer always scored 0.
		given := map[string]string{}
		if strings.Contains(value, "|") {
			for i, right := range strings.Split(value, "|") {
				if i < len(q.Pairs) {
					given[q.Pairs[i].Left] = strings.TrimSpace(right)
				}
			}
		}
		if err := json.Unmarshal([]byte(value), &given); err != nil {
			for _, part := range strings.Split(value, ";") {
				if kv := strings.SplitN(part, "=", 2); len(kv) == 2 {
					given[strings.TrimSpace(kv[0])] = strings.TrimSpace(kv[1])
				}
			}
		}
		if len(q.Pairs) == 0 {
			return 0, &no
		}
		correct := 0
		for _, p := range q.Pairs {
			if strings.EqualFold(strings.TrimSpace(given[p.Left]), p.Right) {
				correct++
			}
		}
		earned := q.Points * correct / len(q.Pairs)
		if correct == len(q.Pairs) {
			return earned, &yes
		}
		return earned, &no
	default: // spoken, writing: rubric
		return rubricScore(value, q.Points), nil
	}
}

func (s *Server) submitAssessmentAttempt(w http.ResponseWriter, r *http.Request) {
	userID, attemptID := claims(r).Subject, r.PathValue("id")
	idem := r.Header.Get("Idempotency-Key")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var typeSlug, status string
	var slugsRaw, versionsRaw, resultRaw []byte
	var deadline *time.Time
	var submitKey *string
	err = tx.QueryRow(ctx, `SELECT type_slug,status,question_slugs,question_versions,deadline_at,result,submit_idempotency_key
		FROM assessment_attempts WHERE id=$1 AND user_id=$2 FOR UPDATE`, attemptID, userID).
		Scan(&typeSlug, &status, &slugsRaw, &versionsRaw, &deadline, &resultRaw, &submitKey)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if status == "submitted" {
		if idem != "" && submitKey != nil && *submitKey == idem && len(resultRaw) > 0 {
			var out map[string]any
			_ = json.Unmarshal(resultRaw, &out)
			out["idempotentReplay"] = true
			_ = tx.Commit(ctx)
			writeJSON(w, http.StatusOK, out)
			return
		}
		writeErr(w, r, http.StatusConflict, "CONFLICT", "This attempt has already been scored", nil)
		return
	}
	if status != "active" {
		writeErr(w, r, http.StatusConflict, "CONFLICT", "This attempt is already closed", nil)
		return
	}
	if deadline != nil && s.now().After(deadline.Add(assessmentDeadlineGrace)) {
		// Deadline is real (audit H-5): no score, no XP, no level
		// change from a late submit. The attempt closes as abandoned;
		// with no submitted result there is no cooldown (QA32 T1).
		if _, err := tx.Exec(ctx, `UPDATE assessment_attempts
			SET status='abandoned',abandoned_at=$2,submitted_late=true WHERE id=$1`,
			attemptID, s.now()); err != nil {
			s.fail(w, r, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		writeErr(w, r, http.StatusGone, "DEADLINE_PASSED",
			"The assessment deadline has passed; this attempt was closed without a score", nil)
		return
	}
	var slugs []string
	_ = json.Unmarshal(slugsRaw, &slugs)
	versions := map[string]int{}
	_ = json.Unmarshal(versionsRaw, &versions)
	questions, err := loadAssessmentQuestions(ctx, tx, slugs, versions)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	answers := map[string]string{}
	rows, err := tx.Query(ctx, `SELECT question_slug,value FROM assessment_answers WHERE attempt_id=$1`, attemptID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var slug, value string
		if err := rows.Scan(&slug, &value); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		answers[slug] = value
	}
	rows.Close()
	totalPoints, earnedPoints := 0, 0
	skillEarned, skillTotal := map[string]int{}, map[string]int{}
	answerList := []map[string]any{}
	for _, q := range questions {
		earned, correct := scoreAssessmentAnswer(q, answers[q.Slug])
		totalPoints += q.Points
		earnedPoints += earned
		skillEarned[q.Skill] += earned
		skillTotal[q.Skill] += q.Points
		var correctVal any
		if correct != nil {
			correctVal = *correct
		}
		answerList = append(answerList, map[string]any{
			"questionId": q.Slug, "value": answers[q.Slug],
			"correct": correctVal, "pointsEarned": earned,
		})
	}
	scorePercent := 0
	if totalPoints > 0 {
		scorePercent = earnedPoints * 100 / totalPoints
	}
	skillScores := map[string]int{}
	for skill, total := range skillTotal {
		if total > 0 {
			skillScores[skill] = skillEarned[skill] * 100 / total
		}
	}
	type skillScore struct {
		skill string
		score int
	}
	var ranked []skillScore
	for skill, score := range skillScores {
		ranked = append(ranked, skillScore{skill, score})
	}
	sort.Slice(ranked, func(i, j int) bool { return ranked[i].score > ranked[j].score })
	strengths, priorities := []string{}, []string{}
	for _, rs := range ranked {
		if rs.score >= 70 && len(strengths) < 3 {
			strengths = append(strengths, rs.skill)
		}
	}
	// PF07-R: priorities worst-first (ranked is best-first) and capped,
	// so the result does not list every skill as a "priority".
	for i := len(ranked) - 1; i >= 0 && len(priorities) < 3; i-- {
		if ranked[i].score < 55 {
			priorities = append(priorities, ranked[i].skill)
		}
	}
	estimated := estimatedLevelFor(typeSlug, scorePercent)
	late := deadline != nil && s.now().After(*deadline)
	now := s.now()
	// PF07-S1: retake-anytime types paid 30 XP per submit, empty
	// submits included — unlimited farming. XP is once per type per
	// day (ledger ref), and an attempt with no answers earns none.
	answered := 0
	for _, v := range answers {
		if strings.TrimSpace(v) != "" {
			answered++
		}
	}
	xp := 0
	if answered > 0 {
		xp, err = awardXP(ctx, tx, userID, 30, "assessment",
			typeSlug+":"+now.UTC().Format("2006-01-02"))
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := map[string]any{
		"id": attemptID, "typeId": typeSlug, "completedAt": iso(now),
		"scorePercent": scorePercent, "estimatedLevel": estimated,
		"skillScores": skillScores, "answers": answerList,
		"strengths": strengths, "priorities": priorities,
		"xpEarned": xp, "submittedLate": late,
		"scoringNote": translate(requestLang(r), "Open answers are rubric-scored (length + linking words), not AI-judged."),
	}
	resultJSON, _ := json.Marshal(out)
	skillJSON, _ := json.Marshal(skillScores)
	var idemKey any
	if idem != "" {
		idemKey = idem
	}
	if _, err := tx.Exec(ctx, `UPDATE assessment_attempts SET status='submitted',
		submitted_at=$2,submitted_late=$3,score_percent=$4,estimated_level=$5,
		skill_scores=$6,result=$7,submit_idempotency_key=$8,xp_awarded=$9 WHERE id=$1`,
		attemptID, now, late, scorePercent, estimated, skillJSON, resultJSON, idemKey, xp); err != nil {
		s.fail(w, r, err)
		return
	}
	// Placement / periodic review move the estimated level for real.
	if typeSlug == "placement" || typeSlug == "periodic-review" {
		if _, err := tx.Exec(ctx, `UPDATE learner_profiles SET estimated_level=$2,updated_at=now()
			WHERE user_id=$1`, userID, estimated); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	var started time.Time
	_ = tx.QueryRow(ctx, `SELECT started_at FROM assessment_attempts WHERE id=$1`, attemptID).Scan(&started)
	if err := s.recordActivity(ctx, tx, userID, "assessment", attemptID,
		"Assessment — "+typeSlug, int(now.Sub(started).Seconds()),
		&scorePercent, "", xp, ""); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// listAssessmentResults now returns only independent assessment
// results; the derived lesson-check shape is retired (lesson history
// lives in /me/history). This handler replaces the bootstrap one.
func (s *Server) listIndependentAssessmentResults(w http.ResponseWriter, r *http.Request) {
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT id,submitted_at,result FROM assessment_attempts
		WHERE user_id=$1 AND status='submitted' AND result IS NOT NULL
		AND ($2::timestamptz IS NULL OR (submitted_at, id) < ($2::timestamptz, NULLIF($3,'')::uuid)
		     OR ($3='' AND submitted_at < $2::timestamptz))
		ORDER BY submitted_at DESC, id DESC LIMIT $4`,
		claims(r).Subject, nullTime(cursorAt, cursor), cursorID, limit+1)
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
		var id string
		var submittedAt time.Time
		var raw []byte
		if err := rows.Scan(&id, &submittedAt, &raw); err != nil {
			s.fail(w, r, err)
			return
		}
		var item map[string]any
		_ = json.Unmarshal(raw, &item)
		items = append(items, item)
		stamps = append(stamps, stamp{submittedAt, id})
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

func (s *Server) getAssessmentResult(w http.ResponseWriter, r *http.Request) {
	var raw []byte
	err := s.pool.QueryRow(r.Context(), `SELECT result FROM assessment_attempts
		WHERE id=$1 AND user_id=$2 AND status='submitted'`,
		r.PathValue("id"), claims(r).Subject).Scan(&raw)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) reviewAssessmentResult(w http.ResponseWriter, r *http.Request) {
	userID, attemptID := claims(r).Subject, r.PathValue("id")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	var status string
	var slugsRaw, versionsRaw []byte
	err = tx.QueryRow(ctx, `SELECT status,question_slugs,question_versions FROM assessment_attempts
		WHERE id=$1 AND user_id=$2`, attemptID, userID).Scan(&status, &slugsRaw, &versionsRaw)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if status != "submitted" {
		writeErr(w, r, http.StatusConflict, "CONFLICT",
			"Review is available after submitting", nil)
		return
	}
	var slugs []string
	_ = json.Unmarshal(slugsRaw, &slugs)
	versions := map[string]int{}
	_ = json.Unmarshal(versionsRaw, &versions)
	questions, err := loadAssessmentQuestions(ctx, tx, slugs, versions)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	answers := map[string]string{}
	rows, err := tx.Query(ctx, `SELECT question_slug,value FROM assessment_answers WHERE attempt_id=$1`, attemptID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for rows.Next() {
		var slug, value string
		if err := rows.Scan(&slug, &value); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		answers[slug] = value
	}
	rows.Close()
	items := []map[string]any{}
	for _, q := range questions {
		earned, correct := scoreAssessmentAnswer(q, answers[q.Slug])
		var correctVal any
		if correct != nil {
			correctVal = *correct
		}
		// PF07-T2: options ship shuffled (displayed order) while
		// stored answers/correctIndex are canonical. Map both back
		// to displayed indices or the review shows the wrong option
		// text as "your answer" and "expected".
		yourAnswer := answers[q.Slug]
		correctIndex := q.CorrectIndex
		if len(q.Options) > 0 {
			perm := optionPermutation(attemptID, q.Slug, len(q.Options))
			toDisplayed := func(canonical int) int {
				for displayed, c := range perm {
					if c == canonical {
						return displayed
					}
				}
				return canonical
			}
			if canonical, err := strconv.Atoi(strings.TrimSpace(yourAnswer)); err == nil {
				yourAnswer = strconv.Itoa(toDisplayed(canonical))
			}
			if correctIndex != nil {
				displayed := toDisplayed(*correctIndex)
				correctIndex = &displayed
			}
		}
		item := map[string]any{
			"question":     publicQuestion(q, attemptID, true),
			"yourAnswer":   yourAnswer,
			"correct":      correctVal,
			"pointsEarned": earned,
			"explanation":  q.Explanation,
		}
		if correctIndex != nil {
			item["correctIndex"] = *correctIndex
		}
		if len(q.AcceptedAnswers) > 0 {
			item["acceptedAnswers"] = q.AcceptedAnswers
		}
		if len(q.Pairs) > 0 {
			pairs := []map[string]any{}
			for _, p := range q.Pairs {
				pairs = append(pairs, map[string]any{"left": p.Left, "right": p.Right})
			}
			item["pairs"] = pairs
		}
		items = append(items, item)
	}
	_ = tx.Commit(ctx)
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}
