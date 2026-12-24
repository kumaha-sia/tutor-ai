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
	cursor, limit := pagination(r)
	rows, err := s.pool.Query(r.Context(), `SELECT `+courseCols+` FROM courses
		WHERE status='published' AND version=(SELECT MAX(version) FROM courses c2 WHERE c2.slug=courses.slug AND c2.status='published')
		AND ($1='' OR slug>$1) ORDER BY slug LIMIT $2`, cursor, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	last := ""
	for rows.Next() {
		item, err := scanCourse(rows.Scan)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		// lessonIds so the client needs no subset normalisation.
		lessonRows, err := s.pool.Query(r.Context(), `SELECT slug FROM lessons
			WHERE course_slug=$1 AND status='published'
			AND version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=lessons.slug AND l2.status='published')
			ORDER BY sort_order,slug`, item["id"])
		if err != nil {
			s.fail(w, r, err)
			return
		}
		lessonIDs := []string{}
		for lessonRows.Next() {
			var slug string
			if err := lessonRows.Scan(&slug); err == nil {
				lessonIDs = append(lessonIDs, slug)
			}
		}
		lessonRows.Close()
		item["lessonIds"] = lessonIDs
		items = append(items, item)
		last = item["id"].(string)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		next = last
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
		WHERE m.course_slug=$1 ORDER BY m.sort_order,l.sort_order`, slug)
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

func (s *Server) listLessons(w http.ResponseWriter, r *http.Request) {
	cursor, limit := pagination(r)
	courseID := r.URL.Query().Get("courseId")
	rows, err := s.pool.Query(r.Context(), `SELECT `+lessonCols+`
		FROM lessons WHERE status='published'
		AND version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=lessons.slug AND l2.status='published')
		AND ($1='' OR course_slug=$1) AND ($2='' OR slug>$2)
		ORDER BY sort_order,slug LIMIT $3`, courseID, cursor, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	last := ""
	for rows.Next() {
		item, err := scanLesson(rows.Scan)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, item)
		last = item["id"].(string)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	var next any
	if len(items) > limit {
		items = items[:limit]
		next = last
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
	// Pro gating on content access.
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
	_ = tx.Rollback(r.Context())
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
