package httpapi

// Catalog payloads carry the full contract metadata (outcome, topics,
// skills, kind, duration, xpReward, vocabularyIds, proOnly) from the
// database — the client no longer synthesises "Grammar · 5 min ·
// 20 XP" defaults. Answer keys are never selected before submit.
// pro_only courses/lessons are enforced server-side (403 PRO_REQUIRED).

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

func jsonStringList(raw []byte) []string {
	var out []string
	_ = json.Unmarshal(raw, &out)
	if out == nil {
		out = []string{}
	}
	return out
}

const courseCols = `slug,version,title,level,description,outcome,level_from,level_to,topics,skills,icon,pro_only,prerequisites`

func scanCourse(scan func(...any) error) (map[string]any, error) {
	var slug, title, level, desc, outcome, levelFrom, levelTo, icon, prereq string
	var version int
	var topics, skills []byte
	var proOnly bool
	if err := scan(&slug, &version, &title, &level, &desc, &outcome, &levelFrom, &levelTo,
		&topics, &skills, &icon, &proOnly, &prereq); err != nil {
		return nil, err
	}
	if levelFrom == "" {
		levelFrom = level
	}
	if levelTo == "" {
		levelTo = level
	}
	return map[string]any{
		"id": slug, "version": version, "title": title, "level": level,
		"description": desc, "outcome": outcome, "levelFrom": levelFrom,
		"levelTo": levelTo, "topics": jsonStringList(topics),
		"skills": jsonStringList(skills), "icon": icon, "proOnly": proOnly,
		"prerequisites": prereq,
	}, nil
}

func (s *Server) listCourses(w http.ResponseWriter, r *http.Request) {
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT `+courseCols+` FROM courses
		WHERE status='published' AND version=(SELECT MAX(version) FROM courses c2 WHERE c2.slug=courses.slug AND c2.status='published')
		AND ($1='' OR slug>$1) ORDER BY slug LIMIT $2`, cursor, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	items := []map[string]any{}
	for rows.Next() {
		item, err := scanCourse(rows.Scan)
		if err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		items = append(items, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		next = items[limit-1]["id"]
	}
	// lessonIds for the whole page in one query (no N+1 inside an
	// open rows cursor holding a pool connection).
	if len(items) > 0 {
		slugs := make([]string, len(items))
		for i, item := range items {
			slugs[i] = item["id"].(string)
			item["lessonIds"] = []string{}
		}
		lessonRows, err := s.pool.Query(r.Context(), `SELECT course_slug,slug FROM lessons
			WHERE course_slug=ANY($1) AND status='published'
			AND version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=lessons.slug AND l2.status='published')
			ORDER BY course_slug,sort_order,slug`, slugs)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		byCourse := map[string][]string{}
		for lessonRows.Next() {
			var courseSlug, slug string
			if err := lessonRows.Scan(&courseSlug, &slug); err != nil {
				lessonRows.Close()
				s.fail(w, r, err)
				return
			}
			byCourse[courseSlug] = append(byCourse[courseSlug], slug)
		}
		lessonRows.Close()
		if err := lessonRows.Err(); err != nil {
			s.fail(w, r, err)
			return
		}
		for _, item := range items {
			if ids := byCourse[item["id"].(string)]; ids != nil {
				item["lessonIds"] = ids
			}
		}
	}
	if err := s.annotateCourseLevelLocks(r, items); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}

func (s *Server) getCourse(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	course, err := scanCourse(s.pool.QueryRow(r.Context(), `SELECT `+courseCols+` FROM courses
		WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).Scan)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT m.slug,m.title,l.slug,l.title,l.objective,l.level,l.sort_order,
		l.kind,l.skill,l.duration_minutes,l.xp_reward,l.pro_only
		FROM modules m LEFT JOIN lessons l ON l.module_slug=m.slug AND l.status='published'
			AND l.version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=l.slug AND l2.status='published')
		WHERE m.course_slug=$1 AND m.status='published'
		ORDER BY m.sort_order,l.sort_order`, slug)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	modules := []map[string]any{}
	bySlug := map[string]map[string]any{}
	lessonIDs := []string{}
	for rows.Next() {
		var mSlug, mTitle string
		var lSlug, lTitle, lObj, lLevel, lKind, lSkill *string
		var sortOrder, duration, xpReward *int
		var proOnly *bool
		if err := rows.Scan(&mSlug, &mTitle, &lSlug, &lTitle, &lObj, &lLevel, &sortOrder,
			&lKind, &lSkill, &duration, &xpReward, &proOnly); err != nil {
			s.fail(w, r, err)
			return
		}
		mod, ok := bySlug[mSlug]
		if !ok {
			mod = map[string]any{"id": mSlug, "title": mTitle, "lessons": []map[string]any{}}
			bySlug[mSlug] = mod
			modules = append(modules, mod)
		}
		if lSlug != nil {
			lessonIDs = append(lessonIDs, *lSlug)
			mod["lessons"] = append(mod["lessons"].([]map[string]any), map[string]any{
				"id": *lSlug, "title": *lTitle, "objective": *lObj, "level": *lLevel,
				"kind": *lKind, "skill": *lSkill, "durationMinutes": *duration,
				"xpReward": *xpReward, "proOnly": *proOnly,
			})
		}
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	// Per-lesson lock state so course detail can show the same locks
	// as the learning path (audit 26 K1).
	if err := s.annotateLessonLocks(r, lessonIDs, modules); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.annotateCourseLevelLocks(r, []map[string]any{course}); err != nil {
		s.fail(w, r, err)
		return
	}
	course["modules"] = modules
	course["lessonIds"] = lessonIDs
	writeJSON(w, http.StatusOK, course)
}

const lessonCols = `slug,version,course_slug,module_slug,title,objective,level,kind,skill,duration_minutes,xp_reward,vocabulary_ids,pro_only`

func scanLesson(scan func(...any) error) (map[string]any, error) {
	var slug, course, module, title, obj, level, kind, skill string
	var version, duration, xpReward int
	var vocab []byte
	var proOnly bool
	if err := scan(&slug, &version, &course, &module, &title, &obj, &level,
		&kind, &skill, &duration, &xpReward, &vocab, &proOnly); err != nil {
		return nil, err
	}
	return map[string]any{
		"id": slug, "version": version, "courseId": course, "moduleId": module,
		"title": title, "objective": obj, "level": level, "kind": kind,
		"skill": skill, "durationMinutes": duration, "xpReward": xpReward,
		"vocabularyIds": jsonStringList(vocab), "proOnly": proOnly,
	}, nil
}

// annotateLessonLocks adds lock fields (prerequisite and/or
// inter-level gate) to lesson maps inside course modules.
func (s *Server) annotateLessonLocks(r *http.Request, lessonIDs []string, modules []map[string]any) error {
	if len(lessonIDs) == 0 {
		return nil
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	locks := map[string]lessonLockInfo{}
	for _, id := range lessonIDs {
		lock, err := s.getLessonLock(r.Context(), tx, claims(r).Subject, id)
		if err != nil {
			return err
		}
		locks[id] = lock
	}
	for _, mod := range modules {
		for _, lesson := range mod["lessons"].([]map[string]any) {
			if lock, ok := locks[lesson["id"].(string)]; ok {
				annotateLockFields(lesson, lock)
			}
		}
	}
	return tx.Rollback(r.Context())
}

// annotateCourseLevelLocks marks each course map with the
// inter-level gate verdict for this learner (server-side truth the
// catalog UI renders; enforcement is in checkLessonAccess).
func (s *Server) annotateCourseLevelLocks(r *http.Request, courses []map[string]any) error {
	if len(courses) == 0 {
		return nil
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	for _, course := range courses {
		gate, err := s.courseLevelLock(r.Context(), tx, claims(r).Subject,
			course["id"].(string), course["level"].(string))
		if err != nil {
			return err
		}
		course["levelLocked"] = gate.locked
		course["locked"] = gate.locked
		if gate.locked {
			course["requiredLevel"] = gate.requiredLevel
			course["unlockAssessmentTypeId"] = gate.unlockAssessment
		}
	}
	return tx.Rollback(r.Context())
}

func (s *Server) listLessons(w http.ResponseWriter, r *http.Request) {
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	courseID := r.URL.Query().Get("courseId")
	// Composite cursor "<sortOrder>|<slug>" matching ORDER BY
	// sort_order,slug; a bare slug cursor from older clients is
	// treated as sortOrder=-1 slug comparison fallback via slug only.
	cursorOrder, cursorSlug := -1, ""
	if cursor != "" {
		if orderStr, slug, found := strings.Cut(cursor, "|"); found {
			n, err := strconv.Atoi(orderStr)
			if err != nil {
				writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
				return
			}
			cursorOrder, cursorSlug = n, slug
		} else {
			cursorSlug = cursor
		}
	}
	rows, err := s.pool.Query(r.Context(), `SELECT `+lessonCols+`,sort_order
		FROM lessons WHERE status='published'
		AND version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=lessons.slug AND l2.status='published')
		AND ($1='' OR course_slug=$1)
		AND ($2<0 AND ($3='' OR slug>$3) OR $2>=0 AND (sort_order,slug)>($2,$3))
		ORDER BY sort_order,slug LIMIT $4`, courseID, cursorOrder, cursorSlug, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	items := []map[string]any{}
	type stamp struct {
		order int
		slug  string
	}
	var stamps []stamp
	for rows.Next() {
		// scanLesson consumes lessonCols; sort_order trails it.
		var slug, course, module, title, obj, level, kind, skill string
		var version, duration, xpReward, sortOrder int
		var vocab []byte
		var proOnly bool
		if err := rows.Scan(&slug, &version, &course, &module, &title, &obj, &level,
			&kind, &skill, &duration, &xpReward, &vocab, &proOnly, &sortOrder); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": slug, "version": version, "courseId": course, "moduleId": module,
			"title": title, "objective": obj, "level": level, "kind": kind,
			"skill": skill, "durationMinutes": duration, "xpReward": xpReward,
			"vocabularyIds": jsonStringList(vocab), "proOnly": proOnly,
		})
		stamps = append(stamps, stamp{sortOrder, slug})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		last := stamps[limit-1]
		next = strconv.Itoa(last.order) + "|" + last.slug
	}
	// Lock state per lesson.
	if len(items) > 0 {
		tx, err := s.pool.Begin(r.Context())
		if err != nil {
			s.fail(w, r, err)
			return
		}
		defer tx.Rollback(r.Context())
		for _, item := range items {
			lock, err := s.getLessonLock(r.Context(), tx, claims(r).Subject, item["id"].(string))
			if err != nil {
				s.fail(w, r, err)
				return
			}
			annotateLockFields(item, lock)
		}
		_ = tx.Rollback(r.Context())
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}

// lessonExercises returns exercises WITHOUT the answer key.
func (s *Server) lessonExercises(r *http.Request, lessonSlug string, version int) ([]map[string]any, error) {
	rows, err := s.pool.Query(r.Context(), `SELECT slug,prompt,options FROM exercises
		WHERE lesson_slug=$1 AND lesson_version=$2 ORDER BY sort_order`, lessonSlug, version)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var slug, prompt string
		var opts json.RawMessage
		if err := rows.Scan(&slug, &prompt, &opts); err != nil {
			return nil, err
		}
		var options []string
		_ = json.Unmarshal(opts, &options)
		out = append(out, map[string]any{"id": slug, "prompt": prompt, "options": options})
	}
	return out, rows.Err()
}

// lessonBlocks returns content blocks; question blocks embed the
// exercise without its answer key. When no blocks are seeded yet the
// MCQ exercises are the blocks (honest starter content).
func (s *Server) lessonBlocks(ctx context.Context, lessonSlug string, version int, exercises []map[string]any) ([]map[string]any, error) {
	rows, err := s.pool.Query(ctx, `SELECT slug,kind,title,body,detail,vocabulary_id,exercise_slug
		FROM lesson_blocks WHERE lesson_slug=$1 AND lesson_version=$2 ORDER BY sort_order`, lessonSlug, version)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byExercise := map[string]map[string]any{}
	for _, ex := range exercises {
		byExercise[ex["id"].(string)] = ex
	}
	blocks := []map[string]any{}
	for rows.Next() {
		var slug, kind, title, body, detail, vocabID, exerciseSlug string
		if err := rows.Scan(&slug, &kind, &title, &body, &detail, &vocabID, &exerciseSlug); err != nil {
			return nil, err
		}
		block := map[string]any{"id": slug, "kind": kind, "title": title, "body": body}
		if detail != "" {
			block["detail"] = detail
		}
		if vocabID != "" {
			block["vocabularyId"] = vocabID
		}
		if exerciseSlug != "" {
			if ex, ok := byExercise[exerciseSlug]; ok {
				block["question"] = ex
			}
		}
		blocks = append(blocks, block)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(blocks) == 0 {
		for i, ex := range exercises {
			blocks = append(blocks, map[string]any{
				"id": ex["id"], "kind": "question",
				"title": "Question " + itoa(i+1), "body": "", "question": ex,
			})
		}
	}
	return blocks, nil
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	digits := ""
	for n > 0 {
		digits = string(rune('0'+n%10)) + digits
		n /= 10
	}
	return digits
}

// checkLessonProAccess enforces pro_only on lesson or its course.
func (s *Server) checkLessonProAccess(ctx context.Context, tx pgx.Tx, userID, lessonSlug string) error {
	var lessonPro, coursePro bool
	err := tx.QueryRow(ctx, `SELECT l.pro_only, COALESCE(c.pro_only,false)
		FROM lessons l LEFT JOIN courses c ON c.slug=l.course_slug
			AND c.version=(SELECT MAX(version) FROM courses c2 WHERE c2.slug=c.slug)
		WHERE l.slug=$1 AND l.status='published' ORDER BY l.version DESC LIMIT 1`, lessonSlug).
		Scan(&lessonPro, &coursePro)
	if isNoRows(err) {
		return errNotFound
	}
	if err != nil {
		return err
	}
	if lessonPro || coursePro {
		premium, err := s.isPremiumUser(ctx, tx, userID)
		if err != nil {
			return err
		}
		if !premium {
			return errf(http.StatusForbidden, "PRO_REQUIRED", "This lesson is Premium only")
		}
	}
	return nil
}

func (s *Server) getLesson(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	lesson, err := scanLesson(s.pool.QueryRow(r.Context(), `SELECT `+lessonCols+`
		FROM lessons WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).Scan)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// Pro gating on content access; locked lessons return metadata
	// plus lock state but no exercises/blocks (audit 26 K1).
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(r.Context())
	if err := s.checkLessonProAccess(r.Context(), tx, claims(r).Subject, slug); err != nil {
		s.fail(w, r, err)
		return
	}
	lock, err := s.getLessonLock(r.Context(), tx, claims(r).Subject, slug)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	_ = tx.Rollback(r.Context())
	annotateLockFields(lesson, lock)
	if lock.locked {
		lesson["exercises"] = []map[string]any{}
		lesson["blocks"] = []map[string]any{}
		lesson["draftAnswers"] = map[string]string{}
		writeJSON(w, http.StatusOK, lesson)
		return
	}
	// Q34-S1: own saved draft answers (no keys) so overview/player
	// resume cross-context with answers selected and Resume shown.
	draftAnswers := map[string]string{}
	var draftRaw []byte
	var progressState string
	err = s.pool.QueryRow(r.Context(), `SELECT state,draft_answers FROM lesson_progress
		WHERE user_id=$1 AND lesson_slug=$2`, claims(r).Subject, slug).
		Scan(&progressState, &draftRaw)
	if err == nil && progressState != "selesai" {
		_ = json.Unmarshal(draftRaw, &draftAnswers)
	} else if err != nil && !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	lesson["draftAnswers"] = draftAnswers
	ex, err := s.lessonExercises(r, slug, lesson["version"].(int))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	blocks, err := s.lessonBlocks(r.Context(), slug, lesson["version"].(int), ex)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	lesson["exercises"] = ex
	lesson["blocks"] = blocks
	writeJSON(w, http.StatusOK, lesson)
}
