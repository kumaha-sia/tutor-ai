package httpapi

import (
	"encoding/json"
	"net/http"
)

// Catalog payloads never select correct_index/explanation (answer key
// stays server-side until an attempt is submitted).

func (s *Server) listCourses(w http.ResponseWriter, r *http.Request) {
	cursor, limit := pagination(r)
	rows, err := s.pool.Query(r.Context(), `SELECT slug,version,title,level,description FROM courses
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
		var slug, title, level, desc string
		var version int
		if err := rows.Scan(&slug, &version, &title, &level, &desc); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"id": slug, "version": version, "title": title,
			"level": level, "description": desc})
		last = slug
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
	var version int
	var title, level, desc string
	err := s.pool.QueryRow(r.Context(), `SELECT version,title,level,description FROM courses
		WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).
		Scan(&version, &title, &level, &desc)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT m.slug,m.title,l.slug,l.title,l.objective,l.level,l.sort_order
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
	for rows.Next() {
		var mSlug, mTitle string
		var lSlug, lTitle, lObj, lLevel *string
		var sortOrder *int
		if err := rows.Scan(&mSlug, &mTitle, &lSlug, &lTitle, &lObj, &lLevel, &sortOrder); err != nil {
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
			mod["lessons"] = append(mod["lessons"].([]map[string]any), map[string]any{
				"id": *lSlug, "title": *lTitle, "objective": *lObj, "level": *lLevel})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": slug, "version": version, "title": title, "level": level,
		"description": desc, "modules": modules,
	})
}

func (s *Server) listLessons(w http.ResponseWriter, r *http.Request) {
	cursor, limit := pagination(r)
	courseID := r.URL.Query().Get("courseId")
	rows, err := s.pool.Query(r.Context(), `SELECT slug,version,course_slug,module_slug,title,objective,level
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
		var slug, course, module, title, obj, level string
		var version int
		if err := rows.Scan(&slug, &version, &course, &module, &title, &obj, &level); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"id": slug, "version": version, "courseId": course,
			"moduleId": module, "title": title, "objective": obj, "level": level})
		last = slug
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

func (s *Server) getLesson(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	var version int
	var course, module, title, obj, level string
	err := s.pool.QueryRow(r.Context(), `SELECT version,course_slug,module_slug,title,objective,level
		FROM lessons WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).
		Scan(&version, &course, &module, &title, &obj, &level)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ex, err := s.lessonExercises(r, slug, version)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": slug, "version": version, "courseId": course, "moduleId": module,
		"title": title, "objective": obj, "level": level, "exercises": ex,
	})
}
