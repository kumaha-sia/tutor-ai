package httpapi

// Adaptive engine (docs/bmad/52): mastery per skill, rekomendasi
// lesson berikutnya, dan review kosakata spaced repetition —
// semuanya dihitung dari data nyata tersimpan, tidak ada angka
// karangan:
//
//   - Bukti mastery: skor learning_activity_events per skill
//     (hasil lesson/conversation/writing yang dinilai server),
//     skill_scores asesmen terkumpul, dan grade review kosakata
//     (vocabulary_review_events, skill vocabulary). Mastery =
//     rata-rata tertimbang resensi (half-life 30 hari) dari skor
//     bukti; tanpa bukti mastery=null, bukan 0.
//   - Rekomendasi: lesson published yang belum selesai dan tidak
//     terkunci prasyarat (aturan kunci sama dengan lesson_access.go),
//     diurutkan resume -> dapat diakses (Pro) -> skill terlemah ->
//     kecocokan level estimasi -> urutan jalur kurikulum.
//   - SRS: deck = saved_vocabulary; jadwal SM-2 variant grade
//     0=again 1=hard 2=good 3=easy (lihat nextReviewState).

import (
	"encoding/json"
	"math"
	"net/http"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// --- mastery ---

type skillEvidence struct {
	score  int
	at     time.Time
	source string // lesson | assessment | review
}

type skillMastery struct {
	skill         string
	mastery       *int
	status        string
	evidenceCount int
	bySource      map[string]int
	lastAt        *time.Time
	trend         []int
}

// masteryStatus thresholds (documented contract, docs/bmad/52).
func masteryStatus(mastery *int) string {
	if mastery == nil {
		return "no_evidence"
	}
	switch {
	case *mastery < 55:
		return "emerging"
	case *mastery < 75:
		return "developing"
	case *mastery < 90:
		return "proficient"
	default:
		return "mastered"
	}
}

// computeMastery is the recency-weighted mean of evidence scores
// (30-day half-life): recent performance moves mastery more than
// old results, and stale evidence fades instead of pinning a
// learner to a months-old score.
func computeMastery(evidence []skillEvidence, now time.Time) *int {
	if len(evidence) == 0 {
		return nil
	}
	var weighted, weights float64
	for _, e := range evidence {
		ageDays := now.Sub(e.at).Hours() / 24
		if ageDays < 0 {
			ageDays = 0
		}
		w := math.Pow(0.5, ageDays/30)
		weighted += w * float64(e.score)
		weights += w
	}
	v := int(math.Round(weighted / weights))
	if v < 0 {
		v = 0
	}
	if v > 100 {
		v = 100
	}
	return &v
}

// reviewGradeScore maps an SRS grade to mastery evidence for the
// vocabulary skill: again=0, hard=40, good=75, easy=100.
func reviewGradeScore(grade int) int {
	return []int{0, 40, 75, 100}[grade]
}

func (s *Server) loadMastery(r *http.Request, tx pgx.Tx, userID string) ([]skillMastery, error) {
	ctx := r.Context()
	bySkill := map[string][]skillEvidence{}
	add := func(skill string, score int, at time.Time, source string) {
		for _, sk := range allSkills {
			if sk == skill {
				bySkill[skill] = append(bySkill[skill],
					skillEvidence{score: score, at: at, source: source})
				return
			}
		}
	}
	rows, err := tx.Query(ctx, `SELECT skill,score_percent,created_at
		FROM learning_activity_events
		WHERE user_id=$1 AND score_percent IS NOT NULL AND skill<>''
		ORDER BY created_at`, userID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var skill string
		var score int
		var at time.Time
		if err := rows.Scan(&skill, &score, &at); err != nil {
			rows.Close()
			return nil, err
		}
		add(skill, score, at, "lesson")
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	arows, err := tx.Query(ctx, `SELECT skill_scores,submitted_at
		FROM assessment_attempts
		WHERE user_id=$1 AND status='submitted' AND submitted_at IS NOT NULL
		ORDER BY submitted_at`, userID)
	if err != nil {
		return nil, err
	}
	for arows.Next() {
		var raw []byte
		var at time.Time
		if err := arows.Scan(&raw, &at); err != nil {
			arows.Close()
			return nil, err
		}
		var scores map[string]int
		_ = json.Unmarshal(raw, &scores)
		for skill, score := range scores {
			add(skill, score, at, "assessment")
		}
	}
	arows.Close()
	if err := arows.Err(); err != nil {
		return nil, err
	}
	rrows, err := tx.Query(ctx, `SELECT grade,created_at
		FROM vocabulary_review_events WHERE user_id=$1 ORDER BY created_at`, userID)
	if err != nil {
		return nil, err
	}
	for rrows.Next() {
		var grade int
		var at time.Time
		if err := rrows.Scan(&grade, &at); err != nil {
			rrows.Close()
			return nil, err
		}
		if grade >= 0 && grade <= 3 {
			add("vocabulary", reviewGradeScore(grade), at, "review")
		}
	}
	rrows.Close()
	if err := rrows.Err(); err != nil {
		return nil, err
	}

	now := s.now()
	out := make([]skillMastery, 0, len(allSkills))
	for _, skill := range allSkills {
		ev := bySkill[skill]
		sort.SliceStable(ev, func(i, j int) bool { return ev[i].at.Before(ev[j].at) })
		m := skillMastery{
			skill: skill, evidenceCount: len(ev),
			bySource: map[string]int{"lesson": 0, "assessment": 0, "review": 0},
			trend:    []int{},
		}
		for _, e := range ev {
			m.bySource[e.source]++
		}
		m.mastery = computeMastery(ev, now)
		m.status = masteryStatus(m.mastery)
		if len(ev) > 0 {
			last := ev[len(ev)-1].at
			m.lastAt = &last
			start := 0
			if len(ev) > 4 {
				start = len(ev) - 4
			}
			for _, e := range ev[start:] {
				m.trend = append(m.trend, e.score)
			}
		}
		out = append(out, m)
	}
	return out, nil
}

func (m skillMastery) json() map[string]any {
	var mastery, lastAt any
	if m.mastery != nil {
		mastery = *m.mastery
	}
	if m.lastAt != nil {
		lastAt = iso(*m.lastAt)
	}
	return map[string]any{
		"skill": m.skill, "mastery": mastery, "status": m.status,
		"evidenceCount": m.evidenceCount, "evidenceBySource": m.bySource,
		"lastEvidenceAt": lastAt, "trend": m.trend,
	}
}

// --- recommendation ---

var levelRank = map[string]int{
	"Pre-A1": 0, "A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6,
}

type pathLesson struct {
	slug, course, module, title, objective, level, kind, skill string
	moduleOrder, sortOrder, duration, xpReward                 int
	proOnly                                                    bool
	state                                                      string // "" | sedang | selesai
	bestScore                                                  int
	locked                                                     bool
}

func (s *Server) loadPathLessons(r *http.Request, tx pgx.Tx, userID string) ([]pathLesson, error) {
	rows, err := tx.Query(r.Context(), `
		SELECT l.slug,l.course_slug,l.module_slug,l.title,l.objective,l.level,
		       l.kind,l.skill,COALESCE(m.sort_order,0),l.sort_order,
		       l.duration_minutes,l.xp_reward,l.pro_only,
		       COALESCE(lp.state,''),COALESCE(lp.best_score,0)
		FROM lessons l
		LEFT JOIN modules m ON m.slug=l.module_slug AND m.status='published'
			AND m.version=(SELECT MAX(version) FROM modules m2
			               WHERE m2.slug=m.slug AND m2.status='published')
		LEFT JOIN lesson_progress lp ON lp.user_id=$1 AND lp.lesson_slug=l.slug
		WHERE l.status='published'
		AND l.version=(SELECT MAX(version) FROM lessons l2
		               WHERE l2.slug=l.slug AND l2.status='published')`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var lessons []pathLesson
	for rows.Next() {
		var l pathLesson
		if err := rows.Scan(&l.slug, &l.course, &l.module, &l.title, &l.objective,
			&l.level, &l.kind, &l.skill, &l.moduleOrder, &l.sortOrder,
			&l.duration, &l.xpReward, &l.proOnly, &l.state, &l.bestScore); err != nil {
			return nil, err
		}
		lessons = append(lessons, l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Prerequisite lock, mirroring lessonLockState: previous lesson
	// in the same course with a lower sort_order; a started or
	// completed lesson is always open.
	for i := range lessons {
		l := &lessons[i]
		if l.state != "" {
			continue
		}
		var prev *pathLesson
		for j := range lessons {
			c := &lessons[j]
			if c.course != l.course || c.sortOrder >= l.sortOrder {
				continue
			}
			if prev == nil || c.sortOrder > prev.sortOrder ||
				(c.sortOrder == prev.sortOrder && c.slug > prev.slug) {
				prev = c
			}
		}
		if prev != nil && prev.state != "selesai" {
			l.locked = true
		}
	}
	return lessons, nil
}

var skillLabelID = map[string]string{
	"speaking": "berbicara", "listening": "mendengarkan",
	"reading": "membaca", "writing": "menulis",
	"vocabulary": "kosakata", "grammar": "tata bahasa",
	"pronunciation": "pengucapan",
}

func skillLabel(lang, skill string) string {
	if lang == langID {
		if label, ok := skillLabelID[skill]; ok {
			return label
		}
	}
	return skill
}

// recommendLessons orders unlocked, unfinished lessons for this
// learner. Lessons above unlockedRank (estimated level raised by
// passed level assessments) are never recommended, except courses
// the learner already has progress in (grandfather/resume). Pure
// given its inputs, unit-tested directly.
func recommendLessons(lessons []pathLesson, mastery []skillMastery,
	estimatedLevel string, unlockedRank int, premium bool, lang string, limit int) []map[string]any {
	masteryOf := map[string]*int{}
	focusSkill := ""
	focusMastery := 101
	for _, m := range mastery {
		masteryOf[m.skill] = m.mastery
		if m.mastery != nil && *m.mastery < focusMastery {
			focusMastery = *m.mastery
			focusSkill = m.skill
		}
	}
	estRank := effectiveLevelRank(estimatedLevel)
	if unlockedRank < estRank {
		unlockedRank = estRank
	}
	grandfathered := map[string]bool{}
	for _, l := range lessons {
		if l.state != "" {
			grandfathered[l.course] = true
		}
	}
	type cand struct {
		l          pathLesson
		group      int // 0 resume, 1 new frontier
		proPenalty int
		weakMatch  int
		levelKey   int
		skillKey   int
	}
	var cands []cand
	for _, l := range lessons {
		if l.locked || l.state == "selesai" {
			continue
		}
		if rank, ok := levelRank[l.level]; ok && rank > unlockedRank &&
			l.state == "" && !grandfathered[l.course] {
			continue // inter-level gate: never recommend above level
		}
		c := cand{l: l, group: 1, weakMatch: 1, skillKey: 45}
		if l.state == "sedang" {
			c.group = 0
		}
		if l.proOnly && !premium {
			c.proPenalty = 1
		}
		if focusSkill != "" && focusMastery < 55 && l.skill == focusSkill {
			c.weakMatch = 0
		}
		rank, ok := levelRank[l.level]
		if !ok {
			rank = estRank
		}
		dist := rank - estRank
		if dist < 0 {
			c.levelKey = -dist * 2 // below level: remediation
		} else {
			c.levelKey = dist*2 + boolToInt(dist > 0) // above costs extra
			if dist == 0 {
				c.levelKey = 0
			}
		}
		if m := masteryOf[l.skill]; m != nil {
			c.skillKey = *m
		}
		cands = append(cands, c)
	}
	sort.SliceStable(cands, func(i, j int) bool {
		a, b := cands[i], cands[j]
		if a.group != b.group {
			return a.group < b.group
		}
		if a.proPenalty != b.proPenalty {
			return a.proPenalty < b.proPenalty
		}
		if a.weakMatch != b.weakMatch {
			return a.weakMatch < b.weakMatch
		}
		if a.levelKey != b.levelKey {
			return a.levelKey < b.levelKey
		}
		if a.skillKey != b.skillKey {
			return a.skillKey < b.skillKey
		}
		if levelRank[a.l.level] != levelRank[b.l.level] {
			return levelRank[a.l.level] < levelRank[b.l.level]
		}
		if a.l.course != b.l.course {
			return a.l.course < b.l.course
		}
		if a.l.moduleOrder != b.l.moduleOrder {
			return a.l.moduleOrder < b.l.moduleOrder
		}
		if a.l.sortOrder != b.l.sortOrder {
			return a.l.sortOrder < b.l.sortOrder
		}
		return a.l.slug < b.l.slug
	})
	if limit > 0 && len(cands) > limit {
		cands = cands[:limit]
	}
	out := []map[string]any{}
	for _, c := range cands {
		l := c.l
		reasonCode, reason := "next_in_path", ""
		switch {
		case c.group == 0:
			reasonCode = "resume_in_progress"
			reason = pick(lang, "Lanjutkan pelajaran yang sudah kamu mulai",
				"Continue the lesson you already started")
		case c.weakMatch == 0:
			reasonCode = "weak_skill_focus"
			reason = pick(lang,
				"Fokus memperkuat "+skillLabel(lang, l.skill)+" yang masih lemah",
				"Focus on strengthening your "+l.skill+", which is still weak")
		case masteryOf[l.skill] == nil:
			reasonCode = "explore_new_skill"
			reason = pick(lang,
				"Coba keterampilan "+skillLabel(lang, l.skill)+" yang belum terukur",
				"Try "+l.skill+", a skill you have not measured yet")
		case c.levelKey == 0:
			reasonCode = "level_fit"
			reason = pick(lang,
				"Sesuai levelmu saat ini ("+l.level+")",
				"Matches your current level ("+l.level+")")
		default:
			reason = pick(lang, "Berikutnya di jalur belajarmu",
				"Next on your learning path")
		}
		state := "not_started"
		if l.state == "sedang" {
			state = "in_progress"
		}
		out = append(out, map[string]any{
			"lessonId": l.slug, "title": l.title, "objective": l.objective,
			"level": l.level, "kind": l.kind, "skill": l.skill,
			"courseId": l.course, "moduleId": l.module,
			"durationMinutes": l.duration, "xpReward": l.xpReward,
			"proOnly": l.proOnly, "locked": false, "state": state,
			"bestScore":  l.bestScore,
			"reasonCode": reasonCode, "reason": reason,
		})
	}
	return out
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func pick(lang, id, en string) string {
	if lang == langID {
		return id
	}
	return en
}

// --- SRS ---

type reviewState struct {
	repetitions    int
	lapses         int
	easeFactor     float64
	intervalDays   int
	dueAt          time.Time
	lastGrade      *int
	lastReviewedAt *time.Time
}

// nextReviewState applies one grade (SM-2 variant, docs/bmad/52):
//
//	again (0): repetitions reset, lapses+1, ease-0.20, due in 10 min
//	hard  (1): ease-0.15; interval 1d, 3d, then prev*ease*0.7
//	good  (2): ease unchanged; interval 2d, 6d, then prev*ease
//	easy  (3): ease+0.15; interval 4d, 10d, then prev*ease*1.3
//
// Ease is clamped to [1.3, 2.8], interval to [1, 365] days on
// success. A late successful review earns credit for the elapsed
// days (base = max(prev interval, days since last review)).
func nextReviewState(cur reviewState, grade int, now time.Time) reviewState {
	next := cur
	next.lastGrade = &grade
	reviewed := now
	next.lastReviewedAt = &reviewed
	switch grade {
	case 0:
		next.repetitions = 0
		next.lapses++
		next.easeFactor = clampEase(cur.easeFactor - 0.20)
		next.intervalDays = 0
		next.dueAt = now.Add(10 * time.Minute)
		return next
	case 1:
		next.easeFactor = clampEase(cur.easeFactor - 0.15)
	case 3:
		next.easeFactor = clampEase(cur.easeFactor + 0.15)
	default: // 2
		next.easeFactor = clampEase(cur.easeFactor)
	}
	next.repetitions = cur.repetitions + 1
	switch next.repetitions {
	case 1:
		next.intervalDays = []int{0, 1, 2, 4}[grade]
	case 2:
		next.intervalDays = []int{0, 3, 6, 10}[grade]
	default:
		base := float64(cur.intervalDays)
		if cur.lastReviewedAt != nil {
			if elapsed := now.Sub(*cur.lastReviewedAt).Hours() / 24; elapsed > base {
				base = elapsed
			}
		}
		factor := []float64{0, 0.7, 1.0, 1.3}[grade]
		next.intervalDays = int(math.Round(base * next.easeFactor * factor))
		if next.intervalDays <= cur.intervalDays {
			next.intervalDays = cur.intervalDays + 1
		}
	}
	if next.intervalDays < 1 {
		next.intervalDays = 1
	}
	if next.intervalDays > 365 {
		next.intervalDays = 365
	}
	next.dueAt = now.AddDate(0, 0, next.intervalDays)
	return next
}

func clampEase(e float64) float64 {
	if e < 1.3 {
		e = 1.3
	}
	if e > 2.8 {
		e = 2.8
	}
	return math.Round(e*100) / 100
}

// --- handlers ---

func (s *Server) getAdaptive(w http.ResponseWriter, r *http.Request) {
	_, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	if limit > 50 {
		limit = 50
	}
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)

	var estimatedLevel string
	if err := tx.QueryRow(ctx, `SELECT estimated_level FROM learner_profiles
		WHERE user_id=$1`, userID).Scan(&estimatedLevel); err != nil {
		s.fail(w, r, err)
		return
	}
	mastery, err := s.loadMastery(r, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	lessons, err := s.loadPathLessons(r, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	premium, err := s.isPremiumUser(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	unlockedRank, err := s.unlockedLevelRank(ctx, tx, userID, estimatedLevel)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	lang := requestLang(r)
	recommendations := recommendLessons(lessons, mastery, estimatedLevel, unlockedRank, premium, lang, 5)
	var recommended any
	if len(recommendations) > 0 {
		recommended = recommendations[0]
	}
	completed, total := 0, len(lessons)
	for _, l := range lessons {
		if l.state == "selesai" {
			completed++
		}
	}
	focusSkill := ""
	focusMastery := 101
	for _, m := range mastery {
		if m.mastery != nil && *m.mastery < focusMastery {
			focusMastery = *m.mastery
			focusSkill = m.skill
		}
	}
	var focus any
	if focusSkill != "" {
		focus = focusSkill
	}
	masteryJSON := []map[string]any{}
	for _, m := range mastery {
		masteryJSON = append(masteryJSON, m.json())
	}

	now := s.now()
	var deckTotal, deckDue, deckMastered, deckLearning, deckNew int
	var nextDue *time.Time
	if err := tx.QueryRow(ctx, `SELECT COUNT(*),
		COUNT(*) FILTER (WHERE due_at<=$2),
		COUNT(*) FILTER (WHERE interval_days>=21),
		COUNT(*) FILTER (WHERE repetitions>0 AND interval_days<21),
		COUNT(*) FILTER (WHERE last_reviewed_at IS NULL),
		MIN(due_at) FILTER (WHERE due_at>$2)
		FROM vocabulary_reviews WHERE user_id=$1`, userID, now).
		Scan(&deckTotal, &deckDue, &deckMastered, &deckLearning, &deckNew, &nextDue); err != nil {
		s.fail(w, r, err)
		return
	}
	dueReviews, err := s.loadDueReviews(r, tx, userID, now, limit)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var nextDueJSON any
	if nextDue != nil {
		nextDueJSON = iso(*nextDue)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"language":          lang,
		"estimatedLevel":    estimatedLevel,
		"focusSkill":        focus,
		"mastery":           masteryJSON,
		"recommendedLesson": recommended,
		"recommendations":   recommendations,
		"pathComplete":      total > 0 && completed == total,
		"lessonsCompleted":  completed,
		"lessonsTotal":      total,
		"dueReviews":        dueReviews,
		"dueReviewCount":    deckDue,
		"nextReviewDueAt":   nextDueJSON,
		"reviewDeck": map[string]any{
			"total": deckTotal, "due": deckDue, "new": deckNew,
			"learning": deckLearning, "mastered": deckMastered,
		},
		"generatedAt": iso(now),
	})
}

func (s *Server) loadDueReviews(r *http.Request, tx pgx.Tx, userID string,
	now time.Time, limit int) ([]map[string]any, error) {
	rows, err := tx.Query(r.Context(), `
		SELECT v.id,v.word,v.part_of_speech,v.phonetic,v.definition,v.example,
		       v.translation_id,v.related,v.level,
		       vr.repetitions,vr.lapses,vr.ease_factor,vr.interval_days,
		       vr.due_at,vr.last_grade,vr.last_reviewed_at
		FROM vocabulary_reviews vr
		JOIN vocabulary_items v ON v.id=vr.vocabulary_id
			AND v.version=(SELECT MAX(version) FROM vocabulary_items WHERE id=v.id)
		WHERE vr.user_id=$1 AND vr.due_at<=$2
		ORDER BY vr.due_at, v.word LIMIT $3`, userID, now, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, word, pos, phon, def, ex, tr, level string
		var related []byte
		var st reviewState
		if err := rows.Scan(&id, &word, &pos, &phon, &def, &ex, &tr, &related,
			&level, &st.repetitions, &st.lapses, &st.easeFactor,
			&st.intervalDays, &st.dueAt, &st.lastGrade, &st.lastReviewedAt); err != nil {
			return nil, err
		}
		var rel []string
		_ = json.Unmarshal(related, &rel)
		if rel == nil {
			rel = []string{}
		}
		item := map[string]any{
			"id": id, "word": word, "partOfSpeech": pos, "phonetic": phon,
			"definition": def, "example": ex, "translationId": tr,
			"related": rel, "level": level,
			"repetitions": st.repetitions, "lapses": st.lapses,
			"easeFactor": st.easeFactor, "intervalDays": st.intervalDays,
			"dueAt": iso(st.dueAt),
		}
		if st.lastGrade != nil {
			item["lastGrade"] = *st.lastGrade
		} else {
			item["lastGrade"] = nil
		}
		if st.lastReviewedAt != nil {
			item["lastReviewedAt"] = iso(*st.lastReviewedAt)
		} else {
			item["lastReviewedAt"] = nil
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// postVocabularyReview records one SRS grade for a saved word and
// reschedules it. The word must be in the learner's saved deck.
func (s *Server) postVocabularyReview(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Grade *int `json:"grade"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Grade == nil || *req.Grade < 0 || *req.Grade > 3 {
		s.fail(w, r, validationErr(map[string]string{
			"grade": "Grade must be an integer between 0 and 3"}))
		return
	}
	idem := r.Header.Get("Idempotency-Key")
	if len(idem) > 128 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Idempotency-Key is too long", nil)
		return
	}
	userID := claims(r).Subject
	vocabID := r.PathValue("id")
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)

	// Idempotent replay: same key returns the stored outcome
	// without rescheduling again.
	if idem != "" {
		var evVocab string
		var evGrade, evInterval int
		var evDue time.Time
		err := tx.QueryRow(ctx, `SELECT vocabulary_id,grade,interval_days_after,due_at_after
			FROM vocabulary_review_events
			WHERE user_id=$1 AND idempotency_key=$2`, userID, idem).
			Scan(&evVocab, &evGrade, &evInterval, &evDue)
		if err == nil {
			if evVocab != vocabID {
				writeErr(w, r, http.StatusConflict, "CONFLICT",
					"Idempotency-Key was already used for a different vocabulary review", nil)
				return
			}
			s.writeReviewResult(w, r, tx, userID, vocabID, evGrade, true)
			return
		}
		if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}

	var cur reviewState
	err = tx.QueryRow(ctx, `SELECT vr.repetitions,vr.lapses,vr.ease_factor,
		vr.interval_days,vr.due_at,vr.last_grade,vr.last_reviewed_at
		FROM vocabulary_reviews vr
		JOIN saved_vocabulary sv ON sv.user_id=vr.user_id
			AND sv.vocabulary_id=vr.vocabulary_id
		WHERE vr.user_id=$1 AND vr.vocabulary_id=$2 FOR UPDATE OF vr`,
		userID, vocabID).
		Scan(&cur.repetitions, &cur.lapses, &cur.easeFactor, &cur.intervalDays,
			&cur.dueAt, &cur.lastGrade, &cur.lastReviewedAt)
	if isNoRows(err) {
		// Distinguish unknown word from word not in the deck; both
		// are 404, the message tells the learner which.
		var exists bool
		_ = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM vocabulary_items WHERE id=$1)`,
			vocabID).Scan(&exists)
		if exists {
			writeErr(w, r, http.StatusNotFound, "NOT_FOUND",
				"Vocabulary is not in your saved deck", nil)
		} else {
			writeErr(w, r, http.StatusNotFound, "NOT_FOUND",
				"Vocabulary not found", nil)
		}
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	now := s.now()
	next := nextReviewState(cur, *req.Grade, now)
	if _, err := tx.Exec(ctx, `UPDATE vocabulary_reviews SET
		repetitions=$3,lapses=$4,ease_factor=$5,interval_days=$6,due_at=$7,
		last_grade=$8,last_reviewed_at=$9,updated_at=now()
		WHERE user_id=$1 AND vocabulary_id=$2`,
		userID, vocabID, next.repetitions, next.lapses, next.easeFactor,
		next.intervalDays, next.dueAt, *req.Grade, now); err != nil {
		s.fail(w, r, err)
		return
	}
	var idemVal any
	if idem != "" {
		idemVal = idem
	}
	if _, err := tx.Exec(ctx, `INSERT INTO vocabulary_review_events
		(id,user_id,vocabulary_id,grade,interval_days_after,due_at_after,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6,$7)`,
		platform.NewUUID(), userID, vocabID, *req.Grade,
		next.intervalDays, next.dueAt, idemVal); err != nil {
		s.fail(w, r, err)
		return
	}
	// A review is real learning activity: it keeps the streak day,
	// in the learner's timezone. No XP (grade farming must not pay).
	var tz string
	_ = tx.QueryRow(ctx, `SELECT timezone FROM learner_profiles WHERE user_id=$1`,
		userID).Scan(&tz)
	loc := time.UTC
	if tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			loc = l
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO daily_activity(user_id,activity_date)
		VALUES($1,$2) ON CONFLICT DO NOTHING`,
		userID, now.In(loc).Format("2006-01-02")); err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeReviewResult(w, r, tx, userID, vocabID, *req.Grade, false)
}

// writeReviewResult commits tx and returns the word's review state
// plus the remaining due count, so the client can continue the
// review session without another fetch.
func (s *Server) writeReviewResult(w http.ResponseWriter, r *http.Request,
	tx pgx.Tx, userID, vocabID string, grade int, replayed bool) {
	ctx := r.Context()
	var st reviewState
	err := tx.QueryRow(ctx, `SELECT repetitions,lapses,ease_factor,interval_days,
		due_at,last_grade,last_reviewed_at FROM vocabulary_reviews
		WHERE user_id=$1 AND vocabulary_id=$2`, userID, vocabID).
		Scan(&st.repetitions, &st.lapses, &st.easeFactor, &st.intervalDays,
			&st.dueAt, &st.lastGrade, &st.lastReviewedAt)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var dueCount int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM vocabulary_reviews
		WHERE user_id=$1 AND due_at<=$2`, userID, s.now()).Scan(&dueCount); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	out := map[string]any{
		"vocabularyId": vocabID, "grade": grade,
		"repetitions": st.repetitions, "lapses": st.lapses,
		"easeFactor": st.easeFactor, "intervalDays": st.intervalDays,
		"dueAt": iso(st.dueAt), "dueReviewCount": dueCount,
		"replayed": replayed,
	}
	if st.lastReviewedAt != nil {
		out["lastReviewedAt"] = iso(*st.lastReviewedAt)
	} else {
		out["lastReviewedAt"] = nil
	}
	writeJSON(w, http.StatusOK, out)
}
