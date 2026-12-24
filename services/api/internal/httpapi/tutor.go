package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
)

// Tutor catalogue (docs/bmad/04 §6): modes + scenarios for D1/D2/D4.
// Payloads match the mobile TutorMode/Scenario domain types exactly and
// never carry a system prompt (built server-side per session).

func (s *Server) listTutorModes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT slug,title,description,icon,pro_only,default_scenario_slug
		FROM tutor_modes WHERE status='published' ORDER BY sort_order, slug`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, title, desc, icon, defScenario string
		var proOnly bool
		if err := rows.Scan(&slug, &title, &desc, &icon, &proOnly, &defScenario); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{
			"id": slug, "title": title, "description": desc, "icon": icon,
			"proOnly": proOnly, "defaultScenarioId": defScenario,
		})
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

const scenarioColumns = `slug,mode_slug,title,context,learner_role,tutor_role,objective,hints,opening_line,level`

func scanScenario(scan func(dest ...any) error) (map[string]any, error) {
	var slug, mode, title, ctx, learner, tutor, objective, opening, level string
	var hintsRaw []byte
	if err := scan(&slug, &mode, &title, &ctx, &learner, &tutor, &objective, &hintsRaw, &opening, &level); err != nil {
		return nil, err
	}
	hints := []string{}
	_ = json.Unmarshal(hintsRaw, &hints)
	return map[string]any{
		"id": slug, "modeId": mode, "title": title, "context": ctx,
		"learnerRole": learner, "tutorRole": tutor, "objective": objective,
		"hints": hints, "openingLine": opening, "level": level,
	}, nil
}

func (s *Server) listTutorScenarios(w http.ResponseWriter, r *http.Request) {
	modeID := r.URL.Query().Get("modeId")
	rows, err := s.pool.Query(r.Context(), `SELECT `+scenarioColumns+`
		FROM tutor_scenarios WHERE status='published' AND ($1='' OR mode_slug=$1)
		ORDER BY sort_order, slug`, modeID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		item, err := scanScenario(rows.Scan)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

func (s *Server) getTutorScenario(w http.ResponseWriter, r *http.Request) {
	row := s.pool.QueryRow(r.Context(), `SELECT `+scenarioColumns+`
		FROM tutor_scenarios WHERE status='published' AND slug=$1`, r.PathValue("id"))
	item, err := scanScenario(row.Scan)
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "skenario tidak ditemukan", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}
