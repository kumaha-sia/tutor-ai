package httpapi

// Gelombang 1 (docs/bmad/20 §4): server-versioned static catalogue —
// milestones, FAQs, legal documents, pronunciation phrases. Content
// lives in tables (migration 0005 seed), never hardcoded in the client.

import (
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (s *Server) listMilestones(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT slug,title,description,icon,target,metric
		FROM milestones WHERE status='published' ORDER BY sort_order,slug`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, title, desc, icon, metric string
		var target int
		if err := rows.Scan(&slug, &title, &desc, &icon, &target, &metric); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": slug, "title": title, "description": desc, "icon": icon,
			"target": target, "metric": metric,
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

// listMyMilestones returns definitions plus server-computed value and
// achievedAt. Evaluation runs lazily here too, so a milestone reached
// through any path is granted (once) with its notification.
func (s *Server) listMyMilestones(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	vals, err := s.milestoneValues(ctx, tx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rows, err := tx.Query(ctx, `SELECT m.slug,m.title,m.description,m.icon,m.target,m.metric,um.achieved_at
		FROM milestones m LEFT JOIN user_milestones um
		  ON um.milestone_slug=m.slug AND um.user_id=$1
		WHERE m.status='published' ORDER BY m.sort_order,m.slug`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	items := []map[string]any{}
	for rows.Next() {
		var slug, title, desc, icon, metric string
		var target int
		var achieved *time.Time
		if err := rows.Scan(&slug, &title, &desc, &icon, &target, &metric, &achieved); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		value := vals[metric]
		if value > target {
			value = target
		}
		var achievedAt any
		if achieved != nil {
			achievedAt = iso(*achieved)
		}
		items = append(items, map[string]any{
			"id": slug, "title": title, "description": desc, "icon": icon,
			"target": target, "metric": metric, "value": value,
			"achieved": achieved != nil, "achievedAt": achievedAt,
		})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

func (s *Server) listFaqs(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT slug,category,question,answer
		FROM faqs WHERE status='published' ORDER BY sort_order,slug`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, category, question, answer string
		if err := rows.Scan(&slug, &category, &question, &answer); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": slug, "category": category, "question": question, "answer": answer,
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

func (s *Server) getLegal(w http.ResponseWriter, r *http.Request) {
	doc := r.PathValue("doc")
	if doc != "terms" && doc != "privacy" {
		s.fail(w, r, errNotFound)
		return
	}
	var version, title, body string
	var updated time.Time
	err := s.pool.QueryRow(r.Context(), `SELECT version,title,body,updated_at
		FROM legal_documents WHERE doc=$1`, doc).Scan(&version, &title, &body, &updated)
	if isNoRows(err) {
		s.fail(w, r, errNotFound)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"doc": doc, "version": version, "title": title, "body": body,
		"updatedAt": iso(updated),
	})
}

func (s *Server) listPronunciationPhrases(w http.ResponseWriter, r *http.Request) {
	// Paginated like every other list: limit is honoured and the
	// composite cursor "<sortOrder>|<slug>" walks the whole bank
	// (the mobile apiList helper follows nextCursor).
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorOrder, cursorSlug := -1, ""
	if cursor != "" {
		orderStr, slug, found := strings.Cut(cursor, "|")
		if !found {
			writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
			return
		}
		n, err := strconv.Atoi(orderStr)
		if err != nil {
			writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
			return
		}
		cursorOrder, cursorSlug = n, slug
	}
	rows, err := s.pool.Query(r.Context(), `SELECT slug,phrase,focus,level,sort_order
		FROM pronunciation_phrases WHERE status='published'
		AND ($1<0 OR (sort_order,slug)>($1,$2))
		ORDER BY sort_order,slug LIMIT $3`, cursorOrder, cursorSlug, limit+1)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	type stamp struct {
		order int
		slug  string
	}
	var stamps []stamp
	for rows.Next() {
		var slug, phrase, focus, level string
		var sortOrder int
		if err := rows.Scan(&slug, &phrase, &focus, &level, &sortOrder); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": slug, "phrase": phrase, "focus": focus, "level": level,
		})
		stamps = append(stamps, stamp{sortOrder, slug})
	}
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
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": next})
}
