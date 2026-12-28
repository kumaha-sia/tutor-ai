package httpapi

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Admin overview + user directory (read-only aggregates for the admin
// dashboard). Every number comes from real rows; empty days are 0.
//
// Source semantics, from the schema:
//   - active users: daily_activity rows (activity_date is recorded in
//     the learner's timezone by recordActivity; it is the only activity
//     day stored, so it is counted as stored).
//   - voice minutes: quota_ledger kind='settle' seconds joined to the
//     reservation, capability='realtime_conversation' only, attributed
//     to the reservation spend_date (the same date provider spend uses).
//     The ledger is the authoritative settle record (idempotent
//     settle:<reservation>); voice_sessions.settled_seconds mirrors it
//     for live sessions only.
//   - voice sessions: voice_sessions that actually started and settled
//     (started_at and settled_seconds both set), same spend_date.
//   - estimated cost: provider_daily_spend.spent_micro_usd summed over
//     all capabilities (voice + text + ...); reserved is not spent yet
//     and is excluded.
//   - premium: an entitlement with plan_slug<>'free', not revoked, and
//     starts_at<=now<ends_at (cancelled-but-not-ended still counts),
//     EXCLUDING the free trial (source='trial' is counted separately
//     as trialUsers; buying during the trial flips source to
//     midtrans and then counts as premium). Plan is reported
//     normalized as "premium"/"trial"/"free", never the raw slug.
//   - revenue: payment_orders with paid_at set, net of refunds
//     (amount_minor - refund_amount_minor), attributed to the UTC
//     paid_at date. A later refund restates the paid day; an order
//     in refund_requested still counts until the gateway webhook
//     confirms the refund. Manual grants are not revenue.
//   - lastActiveAt: MAX(auth_sessions.last_active_at), null when the
//     user has no auth session.
//   - displayName: learner_profiles.display_name, falling back to
//     users.name.

const adminPremiumExists = `EXISTS(SELECT 1 FROM entitlements e
	WHERE e.user_id=u.id AND e.plan_slug<>'free' AND e.source<>'trial'
	AND e.revoked_at IS NULL
	AND e.starts_at<=$NOW AND e.ends_at>$NOW)`

const adminTrialExists = `EXISTS(SELECT 1 FROM entitlements e
	WHERE e.user_id=u.id AND e.plan_slug<>'free' AND e.source='trial'
	AND e.revoked_at IS NULL
	AND e.starts_at<=$NOW AND e.ends_at>$NOW)`

// adminUserCols is the shared user-row projection; $NOW must be bound by
// the caller (see adminPremiumExists). Callers replace $NOW with their
// parameter position.
const adminUserCols = `u.id,u.email,
	COALESCE(NULLIF(p.display_name,''),u.name),u.role,
	CASE WHEN ` + adminPremiumExists + ` THEN 'premium'
	     WHEN ` + adminTrialExists + ` THEN 'trial' ELSE 'free' END,
	u.created_at,
	(SELECT MAX(s.last_active_at) FROM auth_sessions s WHERE s.user_id=u.id)`

func adminUserJSON(id, email, displayName, role, plan string, createdAt time.Time, lastActiveAt *time.Time) map[string]any {
	var last any
	if lastActiveAt != nil {
		last = iso(*lastActiveAt)
	}
	return map[string]any{
		"id": id, "email": email, "displayName": displayName, "role": role,
		"plan": plan, "createdAt": iso(createdAt), "lastActiveAt": last,
	}
}

func voiceMinutes(seconds int64) float64 {
	return math.Round(float64(seconds)/60*100) / 100
}

func adminParamErr(w http.ResponseWriter, r *http.Request, msg string) {
	writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", msg, nil)
}

func (s *Server) adminOverview(w http.ResponseWriter, r *http.Request) {
	days := 14
	if v := r.URL.Query().Get("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 90 {
			adminParamErr(w, r, "days must be an integer between 1 and 90")
			return
		}
		days = n
	}
	ctx := r.Context()
	now := s.now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	start := today.AddDate(0, 0, -(days - 1))
	weekStart := today.AddDate(0, 0, -6)

	// Totals. Voice/cost windows use spend_date; the 7d window is
	// today-6..today inclusive, same as the daily series would sum.
	var totalUsers, activeToday, active7d, premiumUsers, trialUsers int64
	var voiceSecToday, voiceSec7d, sessionsToday, sessions7d int64
	var costToday, cost7d int64
	var revenueToday, revenue7d, revenueTotal int64
	err := s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT COUNT(*) FROM users),
		  (SELECT COUNT(*) FROM daily_activity WHERE activity_date=$1),
		  (SELECT COUNT(DISTINCT user_id) FROM daily_activity
		     WHERE activity_date BETWEEN $2 AND $1),
		  (SELECT COUNT(DISTINCT e.user_id) FROM entitlements e
		     WHERE e.plan_slug<>'free' AND e.source<>'trial'
		       AND e.revoked_at IS NULL
		       AND e.starts_at<=$3 AND e.ends_at>$3),
		  (SELECT COUNT(DISTINCT e.user_id) FROM entitlements e
		     WHERE e.plan_slug<>'free' AND e.source='trial'
		       AND e.revoked_at IS NULL
		       AND e.starts_at<=$3 AND e.ends_at>$3),
		  COALESCE((SELECT SUM(q.seconds) FROM quota_ledger q
		     JOIN quota_reservations qr ON qr.id=q.reservation_id
		     WHERE q.kind='settle' AND qr.capability='realtime_conversation'
		       AND qr.spend_date=$1),0),
		  COALESCE((SELECT SUM(q.seconds) FROM quota_ledger q
		     JOIN quota_reservations qr ON qr.id=q.reservation_id
		     WHERE q.kind='settle' AND qr.capability='realtime_conversation'
		       AND qr.spend_date BETWEEN $2 AND $1),0),
		  (SELECT COUNT(*) FROM voice_sessions vs
		     JOIN quota_reservations qr ON qr.id=vs.reservation_id
		     WHERE vs.started_at IS NOT NULL AND vs.settled_seconds IS NOT NULL
		       AND qr.spend_date=$1),
		  (SELECT COUNT(*) FROM voice_sessions vs
		     JOIN quota_reservations qr ON qr.id=vs.reservation_id
		     WHERE vs.started_at IS NOT NULL AND vs.settled_seconds IS NOT NULL
		       AND qr.spend_date BETWEEN $2 AND $1),
		  COALESCE((SELECT SUM(spent_micro_usd) FROM provider_daily_spend
		     WHERE spend_date=$1),0),
		  COALESCE((SELECT SUM(spent_micro_usd) FROM provider_daily_spend
		     WHERE spend_date BETWEEN $2 AND $1),0),
		  COALESCE((SELECT SUM(amount_minor-refund_amount_minor) FROM payment_orders
		     WHERE paid_at IS NOT NULL
		       AND (paid_at AT TIME ZONE 'UTC')::date=$1),0),
		  COALESCE((SELECT SUM(amount_minor-refund_amount_minor) FROM payment_orders
		     WHERE paid_at IS NOT NULL
		       AND (paid_at AT TIME ZONE 'UTC')::date BETWEEN $2 AND $1),0),
		  COALESCE((SELECT SUM(amount_minor-refund_amount_minor) FROM payment_orders
		     WHERE paid_at IS NOT NULL),0)`,
		today, weekStart, now).Scan(
		&totalUsers, &activeToday, &active7d, &premiumUsers, &trialUsers,
		&voiceSecToday, &voiceSec7d, &sessionsToday, &sessions7d,
		&costToday, &cost7d, &revenueToday, &revenue7d, &revenueTotal)
	if err != nil {
		s.fail(w, r, err)
		return
	}

	// Daily series: every day in [start, today], zero-filled.
	rows, err := s.pool.Query(ctx, `
		SELECT d::date,
		  COALESCE(a.active_users,0), COALESCE(n.new_users,0),
		  COALESCE(v.voice_seconds,0), COALESCE(vs.voice_sessions,0),
		  COALESCE(c.est_cost,0), COALESCE(rv.revenue,0)
		FROM generate_series($1::date,$2::date,interval '1 day') AS d
		LEFT JOIN (SELECT activity_date, COUNT(*) AS active_users
		             FROM daily_activity
		             WHERE activity_date BETWEEN $1 AND $2
		             GROUP BY activity_date) a ON a.activity_date=d::date
		LEFT JOIN (SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
		                  COUNT(*) AS new_users
		             FROM users
		             WHERE (created_at AT TIME ZONE 'UTC')::date BETWEEN $1 AND $2
		             GROUP BY day) n ON n.day=d::date
		LEFT JOIN (SELECT qr.spend_date, SUM(q.seconds) AS voice_seconds
		             FROM quota_ledger q
		             JOIN quota_reservations qr ON qr.id=q.reservation_id
		             WHERE q.kind='settle' AND qr.capability='realtime_conversation'
		               AND qr.spend_date BETWEEN $1 AND $2
		             GROUP BY qr.spend_date) v ON v.spend_date=d::date
		LEFT JOIN (SELECT qr.spend_date, COUNT(*) AS voice_sessions
		             FROM voice_sessions vs
		             JOIN quota_reservations qr ON qr.id=vs.reservation_id
		             WHERE vs.started_at IS NOT NULL AND vs.settled_seconds IS NOT NULL
		               AND qr.spend_date BETWEEN $1 AND $2
		             GROUP BY qr.spend_date) vs ON vs.spend_date=d::date
		LEFT JOIN (SELECT spend_date, SUM(spent_micro_usd) AS est_cost
		             FROM provider_daily_spend
		             WHERE spend_date BETWEEN $1 AND $2
		             GROUP BY spend_date) c ON c.spend_date=d::date
		LEFT JOIN (SELECT (paid_at AT TIME ZONE 'UTC')::date AS day,
		                  SUM(amount_minor-refund_amount_minor) AS revenue
		             FROM payment_orders
		             WHERE paid_at IS NOT NULL
		               AND (paid_at AT TIME ZONE 'UTC')::date BETWEEN $1 AND $2
		             GROUP BY day) rv ON rv.day=d::date
		ORDER BY d`, start, today)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	daily := []map[string]any{}
	for rows.Next() {
		var date time.Time
		var active, newUsers, voiceSec, sessions, cost, revenue int64
		if err := rows.Scan(&date, &active, &newUsers, &voiceSec, &sessions, &cost, &revenue); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		daily = append(daily, map[string]any{
			"date": date.Format("2006-01-02"), "activeUsers": active,
			"newUsers": newUsers, "voiceMinutes": voiceMinutes(voiceSec),
			"voiceSessions": sessions, "estCostMicroUsd": cost,
			"revenueMinor": revenue,
		})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}

	// Recent users: 10 newest accounts.
	recent, err := s.adminUserRows(ctx, now, "", "all", 10, 0, false)
	if err != nil {
		s.fail(w, r, err)
		return
	}

	// Alert pasif dari tabel nyata (docs/bmad/78); selalu array.
	alerts, err := s.computeAlerts(ctx, now)
	if err != nil {
		s.fail(w, r, err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"generatedAt": iso(now),
		"days":        days,
		"totals": map[string]any{
			"totalUsers": totalUsers, "activeUsersToday": activeToday,
			"activeUsers7d": active7d, "premiumUsers": premiumUsers,
			"trialUsers":         trialUsers,
			"voiceMinutesToday":  voiceMinutes(voiceSecToday),
			"voiceMinutes7d":     voiceMinutes(voiceSec7d),
			"voiceSessionsToday": sessionsToday, "voiceSessions7d": sessions7d,
			"estCostTodayMicroUsd": costToday, "estCost7dMicroUsd": cost7d,
			"revenueTodayMinor": revenueToday, "revenue7dMinor": revenue7d,
			"revenueTotalMinor": revenueTotal, "revenueCurrency": "IDR",
		},
		"daily":       daily,
		"recentUsers": recent,
		"alerts":      alerts,
	})
}

// adminUserWhere is shared by the page and count queries. Parameters:
// $1=now, $2=escaped ILIKE pattern (” = no search), $3=plan filter.
func adminUserWhere() string {
	premium := strings.ReplaceAll(adminPremiumExists, "$NOW", "$1")
	trial := strings.ReplaceAll(adminTrialExists, "$NOW", "$1")
	return `WHERE ($2='' OR u.email ILIKE $2 ESCAPE '\'
		OR COALESCE(NULLIF(p.display_name,''),u.name) ILIKE $2 ESCAPE '\')
	AND ($3='all' OR ($3='premium' AND ` + premium + `)
		OR ($3='trial' AND ` + trial + ` AND NOT ` + premium + `)
		OR ($3='free' AND NOT ` + premium + ` AND NOT ` + trial + `))`
}

func adminSearchPattern(q string) string {
	if q == "" {
		return ""
	}
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	return "%" + esc + "%"
}

// adminUserRows returns one page of users (created_at DESC, id DESC).
// q is a case-insensitive substring over email/displayName with LIKE
// wildcards escaped; plan is all|free|premium|trial (already validated).
// withVoiceTotal adds voiceMinutesTotal (all-time settled realtime
// minutes) to each row.
func (s *Server) adminUserRows(ctx context.Context, now time.Time, q, plan string, limit, offset int, withVoiceTotal bool) ([]map[string]any, error) {
	cols := strings.ReplaceAll(adminUserCols, "$NOW", "$1")
	if withVoiceTotal {
		cols += `,COALESCE((SELECT SUM(ql.seconds) FROM quota_ledger ql
			JOIN quota_reservations qr ON qr.id=ql.reservation_id
			WHERE ql.user_id=u.id AND ql.kind='settle'
			  AND qr.capability='realtime_conversation'),0)`
	}
	rows, err := s.pool.Query(ctx, `SELECT `+cols+`
		FROM users u LEFT JOIN learner_profiles p ON p.user_id=u.id
		`+adminUserWhere()+`
		ORDER BY u.created_at DESC,u.id DESC LIMIT $4 OFFSET $5`,
		now, adminSearchPattern(q), plan, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, email, displayName, role, userPlan string
		var createdAt time.Time
		var lastActiveAt *time.Time
		var voiceSec int64
		dest := []any{&id, &email, &displayName, &role, &userPlan, &createdAt, &lastActiveAt}
		if withVoiceTotal {
			dest = append(dest, &voiceSec)
		}
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		row := adminUserJSON(id, email, displayName, role, userPlan, createdAt, lastActiveAt)
		if withVoiceTotal {
			row["voiceMinutesTotal"] = voiceMinutes(voiceSec)
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *Server) adminListUsers(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	plan := query.Get("plan")
	if plan == "" {
		plan = "all"
	}
	if plan != "all" && plan != "free" && plan != "premium" && plan != "trial" {
		adminParamErr(w, r, "plan must be all, free, premium or trial")
		return
	}
	limit := 25
	if v := query.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			adminParamErr(w, r, "limit must be an integer between 1 and 100")
			return
		}
		limit = n
	}
	offset := 0
	if v := query.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			adminParamErr(w, r, "offset must be an integer >= 0")
			return
		}
		offset = n
	}
	q := strings.TrimSpace(query.Get("q"))
	ctx := r.Context()
	now := s.now().UTC()
	var total int64
	if err := s.pool.QueryRow(ctx, `SELECT COUNT(*)
		FROM users u LEFT JOIN learner_profiles p ON p.user_id=u.id
		`+adminUserWhere(), now, adminSearchPattern(q), plan).Scan(&total); err != nil {
		s.fail(w, r, err)
		return
	}
	users, err := s.adminUserRows(ctx, now, q, plan, limit, offset, true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"users": users, "total": total, "limit": limit, "offset": offset,
	})
}
