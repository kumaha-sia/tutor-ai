package httpapi

// Gelombang 1 (docs/bmad/20 §4): server-versioned static catalogue —
// milestones, FAQs, legal documents, pronunciation phrases. Content
// lives in tables (migration 0005 seed), never hardcoded in the client.

import (
	"net/http"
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
	rows, err := s.pool.Query(r.Context(), `SELECT slug,phrase,focus,level
		FROM pronunciation_phrases WHERE status='published' ORDER BY sort_order,slug`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, phrase, focus, level string
		if err := rows.Scan(&slug, &phrase, &focus, &level); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": slug, "phrase": phrase, "focus": focus, "level": level,
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}
