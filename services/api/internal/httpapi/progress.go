package httpapi

import (
	"net/http"
	"time"
)

// streakDays counts consecutive activity days ending today or yesterday
// in the learner's timezone. Pure function, unit-tested at midnight
// boundaries in two timezones.
func streakDays(activity map[string]bool, now time.Time, loc *time.Location) int {
	day := now.In(loc)
	if !activity[day.Format("2006-01-02")] {
		day = day.AddDate(0, 0, -1)
		if !activity[day.Format("2006-01-02")] {
			return 0
		}
	}
	streak := 0
	for activity[day.Format("2006-01-02")] {
		streak++
		day = day.AddDate(0, 0, -1)
	}
	return streak
}

func (s *Server) getProgress(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	var xp int
	if err := s.pool.QueryRow(ctx, `SELECT COALESCE(SUM(delta),0) FROM xp_ledger WHERE user_id=$1`, userID).Scan(&xp); err != nil {
		s.fail(w, r, err)
		return
	}
	p, err := s.loadProfile(r, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	loc := time.UTC
	if p.Timezone != "" {
		if l, err := time.LoadLocation(p.Timezone); err == nil {
			loc = l
		}
	}
	rows, err := s.pool.Query(ctx, `SELECT activity_date::text FROM daily_activity WHERE user_id=$1`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	activity := map[string]bool{}
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		activity[d] = true
	}
	rows.Close()
	prows, err := s.pool.Query(ctx, `SELECT lesson_slug,state,best_score,attempts FROM lesson_progress
		WHERE user_id=$1 ORDER BY lesson_slug`, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer prows.Close()
	lessons := []map[string]any{}
	completed := 0
	for prows.Next() {
		var slug, state string
		var best, attempts int
		if err := prows.Scan(&slug, &state, &best, &attempts); err != nil {
			s.fail(w, r, err)
			return
		}
		if state == "selesai" {
			completed++
		}
		lessons = append(lessons, map[string]any{"lessonId": slug, "state": state,
			"bestScore": best, "attempts": attempts})
	}
	today := s.now().In(loc).Format("2006-01-02")
	writeJSON(w, http.StatusOK, map[string]any{
		"xp": xp, "streakDays": streakDays(activity, s.now(), loc),
		"lessonsCompleted": completed, "lessons": lessons,
		"dailyTargetMinutes": p.DailyTargetMinutes,
		"activeToday":        activity[today],
		"timezone":           p.Timezone,
	})
}

func (s *Server) listPlans(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT slug,name,voice_seconds,price_minor,currency,billing_interval
		FROM plans ORDER BY price_minor`)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var slug, name, currency, interval string
		var secs int
		var price int64
		if err := rows.Scan(&slug, &name, &secs, &price, &currency, &interval); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"id": slug, "name": name,
			"voiceSecondsPerPeriod": secs, "amountMinor": price,
			"currency": currency, "interval": interval})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "nextCursor": nil})
}

func (s *Server) getSubscription(w http.ResponseWriter, r *http.Request) {
	userID := claims(r).Subject
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	ent, err := ensureEntitlement(ctx, tx, userID, s.now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.expireStale(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	q, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	status := "free"
	if ent.PlanSlug != "free" {
		status = "active"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"planId": ent.PlanSlug, "planName": ent.PlanName, "status": status,
		"source": ent.Source, "periodStart": iso(ent.StartsAt), "periodEnd": iso(ent.EndsAt),
		"resetDate": ent.EndsAt.UTC().Format("2006-01-02"),
		"quota": map[string]any{
			"limitSeconds": ent.PlanSecs, "grantedSeconds": q.Granted,
			"settledSeconds": q.Settled, "reservedSeconds": q.ReservedActive,
			"availableSeconds": q.Available,
		},
	})
}
