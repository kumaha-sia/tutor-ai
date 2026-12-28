package httpapi

import (
	"context"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// Quota voice: append-only ledger + atomic reservation (PRD §4.7).
// Live sessions (voice.go) reserve/settle through this same engine;
// settle for them is server-measured, never client-claimed.

const (
	maxSessionSeconds = 900
	minSessionSeconds = 60
)

type entitlement struct {
	ID          string
	PlanSlug    string
	Source      string
	StartsAt    time.Time
	EndsAt      time.Time
	PlanSecs    int
	PlanName    string
	Price       int64
	Interval    string
	CancelledAt *time.Time
	// GrantKey is grant_idempotency_key: 'trial:<userID>' marks the
	// once-per-account trial (it survives buying during the trial,
	// when source flips to midtrans), 'free-once:<userID>' marks
	// the one-time free quota after the trial.
	GrantKey string
}

// isTrial: the active 7-day Premium trial (source flips away from
// 'trial' when the learner buys during it, so source is the test).
func (e *entitlement) isTrial() bool { return e.Source == "trial" }

// isFreeOnce: the one-time 20-minute free quota after the trial.
func (e *entitlement) isFreeOnce() bool {
	return e.PlanSlug == "free" && strings.HasPrefix(e.GrantKey, "free-once:")
}

// voiceQuotaKind names the voice-quota regime for the client:
// 'trial' (7 hari, kuota Premium penuh), 'one-time' (20 menit
// sekali sesudah trial, tanpa refill), 'monthly' (Premium berbayar
// / grant manual / legacy free bulanan admin).
func (e *entitlement) voiceQuotaKind() string {
	switch {
	case e.isTrial():
		return "trial"
	case e.isFreeOnce():
		return "one-time"
	default:
		return "monthly"
	}
}

// monthlyRefill reports whether an entitlement refills voice
// seconds every calendar month: annual plans, and any manual grant
// longer than a single period (audit 47 H5 — a 365-day grant of the
// monthly plan must not strand the learner after month one).
func monthlyRefill(ent *entitlement) bool {
	if ent.isTrial() || ent.isFreeOnce() {
		return false // trial 7 hari / free-once: tidak pernah refill
	}
	return ent.Interval == "year" ||
		(ent.PlanSlug != "free" && ent.EndsAt.Sub(ent.StartsAt) > 35*24*time.Hour)
}

// voiceResetDate (PF13): when the current voice-quota window ends.
// Monthly-refill entitlements reset on the 1st of next month
// (capped at entitlement end), not at the end of the grant.
// One-time free quota never refills: resetDate is null, honestly.
func voiceResetDate(ent *entitlement, now time.Time) any {
	if ent.isFreeOnce() {
		return nil
	}
	end := ent.EndsAt
	if monthlyRefill(ent) {
		next := time.Date(now.UTC().Year(), now.UTC().Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, 1, 0)
		if next.Before(end) {
			end = next
		}
	}
	return end.UTC().Format("2006-01-02")
}

// Aktivasi (keputusan Juragan 27 Des 2026):
//   - Trial Premium 7x24 jam sejak register, sekali seumur akun:
//     entitlement plan 'premium', source 'trial',
//     grant_idempotency_key 'trial:<userID>' (marker tetap ada
//     walau source berubah saat beli di tengah trial), kuota voice
//     Premium penuh. Pengguna lama learner yang belum pernah trial
//     dan belum pernah membayar mendapat trial lazy pada
//     ensureEntitlement pertama sesudah deploy; admin tidak dapat
//     trial; Premium aktif tidak ditumpuk trial; pernah membayar
//     tidak dapat trial.
//   - Sesudah trial: free-once, entitlement free/auto mulai tepat
//     di akhir trial sampai 9999, grant 20 menit sekali saja
//     (key 'free-once:<userID>'), tanpa refill bulanan.
//   - Ordering: Premium aktif > free-once > legacy free bulanan.
//     Legacy hanya tersisa untuk admin (tanpa trial); learner yang
//     sudah masuk rezim baru tidak pernah kembali ke legacy.
const trialDuration = 7 * 24 * time.Hour

var freeOnceEndsAt = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)

const entitlementCols = `e.id,e.plan_slug,e.source,e.starts_at,e.ends_at,
	p.voice_seconds,p.name,p.price_minor,p.billing_interval,e.cancelled_at,
	COALESCE(e.grant_idempotency_key,'')`

func scanEntitlement(row pgx.Row, e *entitlement) error {
	return row.Scan(&e.ID, &e.PlanSlug, &e.Source, &e.StartsAt, &e.EndsAt,
		&e.PlanSecs, &e.PlanName, &e.Price, &e.Interval, &e.CancelledAt, &e.GrantKey)
}

// everPaid reports whether the account has ever paid for Premium
// (order pernah paid — termasuk yang kemudian di-refund — atau
// entitlement store/midtrans pernah ada). Pembayar tidak dapat trial.
func everPaid(ctx context.Context, tx pgx.Tx, userID string) (bool, error) {
	var paid bool
	err := tx.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM payment_orders WHERE user_id=$1 AND paid_at IS NOT NULL)
		OR EXISTS(SELECT 1 FROM entitlements WHERE user_id=$1
			AND source IN ('midtrans','app_store','google_play'))`,
		userID).Scan(&paid)
	return paid, err
}

// ensureEntitlement returns the entitlement covering now, creating
// the trial / free-once / legacy-free entitlement lazily and
// idempotently when the regime requires it (see block above).
func ensureEntitlement(ctx context.Context, tx pgx.Tx, userID string, now time.Time) (*entitlement, error) {
	// Serialize per-user quota decisions on the user row.
	var role string
	if err := tx.QueryRow(ctx, `SELECT role FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&role); err != nil {
		return nil, err
	}
	var e entitlement
	err := scanEntitlement(tx.QueryRow(ctx, `SELECT `+entitlementCols+`
		FROM entitlements e JOIN plans p ON p.slug=e.plan_slug
		WHERE e.user_id=$1 AND e.revoked_at IS NULL AND e.starts_at<=$2 AND e.ends_at>$2
		ORDER BY (e.plan_slug<>'free') DESC,
			(COALESCE(e.grant_idempotency_key,'') LIKE 'free-once:%') DESC,
			e.created_at DESC LIMIT 1`,
		userID, now), &e)
	if err != nil && !isNoRows(err) {
		return nil, err
	}
	if err == nil && (e.PlanSlug != "free" || e.isFreeOnce()) {
		// Premium aktif (termasuk trial) atau free-once: rezim
		// berjalan, tidak ditumpuk apa pun.
		if err := monthlyRefillGrant(ctx, tx, userID, &e, now); err != nil {
			return nil, err
		}
		return &e, nil
	}
	// Tidak ada Premium/free-once aktif. Legacy free bulanan yang
	// masih aktif (pengguna lama / admin) hanya dipertahankan untuk
	// admin; learner masuk rezim baru sekarang juga (trial lazy
	// atau free-once mengalahkan legacy).
	if role != "admin" {
		var trialEnds *time.Time
		err := tx.QueryRow(ctx, `SELECT ends_at FROM entitlements
			WHERE user_id=$1 AND grant_idempotency_key=$2`,
			userID, "trial:"+userID).Scan(&trialEnds)
		if err != nil && !isNoRows(err) {
			return nil, err
		}
		paid, err := everPaid(ctx, tx, userID)
		if err != nil {
			return nil, err
		}
		switch {
		case trialEnds == nil && !paid:
			return createTrial(ctx, tx, userID, now)
		default:
			// Pernah trial (berakhir/dicabut) atau pernah membayar:
			// free-once sekali saja, mulai di akhir trial.
			start := now
			if trialEnds != nil && trialEnds.Before(now) {
				start = *trialEnds
			}
			return createFreeOnce(ctx, tx, userID, start, trialEnds != nil)
		}
	}
	if err == nil {
		return &e, nil // legacy free admin yang masih aktif
	}
	// Legacy free bulanan (admin saja): plan free bulan berjalan.
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	end := start.AddDate(0, 1, 0)
	e = entitlement{ID: platform.NewUUID(), PlanSlug: "free", Source: "auto", StartsAt: start, EndsAt: end}
	if err := tx.QueryRow(ctx, `SELECT voice_seconds,name,price_minor,billing_interval FROM plans WHERE slug='free'`).
		Scan(&e.PlanSecs, &e.PlanName, &e.Price, &e.Interval); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO entitlements(id,user_id,plan_slug,source,starts_at,ends_at)
		VALUES($1,$2,'free','auto',$3,$4)`, e.ID, userID, start, end); err != nil {
		return nil, err
	}
	if err := ledgerInsert(ctx, tx, userID, e.ID, "", "grant", e.PlanSecs, "grant:"+e.ID, "plan free periode berjalan"); err != nil {
		return nil, err
	}
	return &e, nil
}

// createTrial grants the once-per-account 7-day Premium trial.
// Caller holds the user-row lock; the unique grant_idempotency_key
// is the second fence against a duplicate trial.
func createTrial(ctx context.Context, tx pgx.Tx, userID string, now time.Time) (*entitlement, error) {
	e := entitlement{
		ID: platform.NewUUID(), PlanSlug: "premium", Source: "trial",
		StartsAt: now, EndsAt: now.Add(trialDuration), GrantKey: "trial:" + userID,
	}
	if err := tx.QueryRow(ctx, `SELECT voice_seconds,name,price_minor,billing_interval FROM plans WHERE slug='premium'`).
		Scan(&e.PlanSecs, &e.PlanName, &e.Price, &e.Interval); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO entitlements
		(id,user_id,plan_slug,source,reason,starts_at,ends_at,grant_idempotency_key)
		VALUES($1,$2,'premium','trial','trial Premium 7 hari',$3,$4,$5)`,
		e.ID, userID, e.StartsAt, e.EndsAt, e.GrantKey); err != nil {
		return nil, err
	}
	if err := ledgerInsert(ctx, tx, userID, e.ID, "", "grant", e.PlanSecs,
		"grant:"+e.ID, "trial Premium 7 hari"); err != nil {
		return nil, err
	}
	if err := recordServerAnalytics(ctx, tx, userID, "trial_started",
		"trial_started:"+userID); err != nil {
		return nil, err
	}
	return &e, nil
}

// createFreeOnce grants the one-time post-trial free quota
// (20 menit, tanpa refill). hadTrial distinguishes trial_ended
// analytics from the ever-paid-without-trial path.
func createFreeOnce(ctx context.Context, tx pgx.Tx, userID string, start time.Time, hadTrial bool) (*entitlement, error) {
	// Baris free-once yang sudah ada (mis. pernah dicabut manual di
	// DB) dipakai lagi, bukan insert kedua yang menabrak unique key.
	var existing entitlement
	err := scanEntitlement(tx.QueryRow(ctx, `SELECT `+entitlementCols+`
		FROM entitlements e JOIN plans p ON p.slug=e.plan_slug
		WHERE e.user_id=$1 AND e.grant_idempotency_key=$2`,
		userID, "free-once:"+userID), &existing)
	if err == nil {
		if _, err := tx.Exec(ctx, `UPDATE entitlements
			SET revoked_at=NULL, starts_at=LEAST(starts_at,$2) WHERE id=$1`,
			existing.ID, start); err != nil {
			return nil, err
		}
		if existing.StartsAt.After(start) {
			existing.StartsAt = start
		}
		return &existing, nil
	} else if !isNoRows(err) {
		return nil, err
	}
	e := entitlement{
		ID: platform.NewUUID(), PlanSlug: "free", Source: "auto",
		StartsAt: start, EndsAt: freeOnceEndsAt, GrantKey: "free-once:" + userID,
	}
	if err := tx.QueryRow(ctx, `SELECT voice_seconds,name,price_minor,billing_interval FROM plans WHERE slug='free'`).
		Scan(&e.PlanSecs, &e.PlanName, &e.Price, &e.Interval); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO entitlements
		(id,user_id,plan_slug,source,reason,starts_at,ends_at,grant_idempotency_key)
		VALUES($1,$2,'free','auto','kuota gratis 20 menit sekali sesudah trial',$3,$4,$5)`,
		e.ID, userID, e.StartsAt, e.EndsAt, e.GrantKey); err != nil {
		return nil, err
	}
	if err := ledgerInsert(ctx, tx, userID, e.ID, "", "grant", e.PlanSecs,
		"free-once:"+userID, "kuota gratis 20 menit sekali sesudah trial"); err != nil {
		return nil, err
	}
	if hadTrial {
		if err := recordServerAnalytics(ctx, tx, userID, "trial_ended",
			"trial_ended:"+userID); err != nil {
			return nil, err
		}
	}
	return &e, nil
}

// monthlyRefillGrant tops up the current month's voice grant for
// monthly-refill entitlements (annual plans and long manual
// grants), idempotently. PF13: unused seconds from earlier months
// expire at the rollover instead of silently accumulating past the
// advertised monthly limit (available excludes active
// reservations, so a live session crossing midnight on the 1st
// keeps its reserved seconds). Cancelled entitlements keep access
// (and monthly grants) until ends_at.
func monthlyRefillGrant(ctx context.Context, tx pgx.Tx, userID string, e *entitlement, now time.Time) error {
	if !monthlyRefill(e) {
		return nil
	}
	idem := "grant:" + e.ID + ":" + now.UTC().Format("2006-01")
	var granted bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM quota_ledger
		WHERE idempotency_key=$1)`, idem).Scan(&granted); err != nil {
		return err
	}
	if granted {
		return nil
	}
	q, err := quotaOf(ctx, tx, e.ID)
	if err != nil {
		return err
	}
	if q.Available > 0 {
		if err := ledgerInsert(ctx, tx, userID, e.ID, "", "adjust", -q.Available,
			"expire:"+e.ID+":"+now.UTC().Format("2006-01"),
			"sisa kuota bulan sebelumnya kedaluwarsa"); err != nil {
			return err
		}
	}
	return ledgerInsert(ctx, tx, userID, e.ID, "", "grant", e.PlanSecs, idem,
		"grant bulanan plan tahunan")
}

func ledgerInsert(ctx context.Context, tx pgx.Tx, userID, entID, reservationID, kind string, seconds int, idem, reason string) error {
	var resID, idemKey any
	if reservationID != "" {
		resID = reservationID
	}
	if idem != "" {
		idemKey = idem
	}
	_, err := tx.Exec(ctx, `INSERT INTO quota_ledger(id,user_id,entitlement_id,reservation_id,kind,seconds,idempotency_key,reason)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING`,
		platform.NewUUID(), userID, entID, resID, kind, seconds, idemKey, reason)
	return err
}

type quotaState struct {
	Granted, Settled, ReservedActive, Available int
}

func quotaOf(ctx context.Context, tx pgx.Tx, entID string) (quotaState, error) {
	var q quotaState
	err := tx.QueryRow(ctx, `SELECT
		COALESCE(SUM(seconds) FILTER (WHERE kind='grant'),0),
		COALESCE(SUM(seconds) FILTER (WHERE kind='settle'),0),
		COALESCE(SUM(CASE kind WHEN 'grant' THEN seconds WHEN 'release' THEN seconds
			WHEN 'adjust' THEN seconds WHEN 'reserve' THEN -seconds ELSE 0 END),0)
		FROM quota_ledger WHERE entitlement_id=$1`, entID).Scan(&q.Granted, &q.Settled, &q.Available)
	if err != nil {
		return q, err
	}
	err = tx.QueryRow(ctx, `SELECT COALESCE(SUM(reserved_seconds),0) FROM quota_reservations
		WHERE entitlement_id=$1 AND status='active'`, entID).Scan(&q.ReservedActive)
	return q, err
}

type reservation struct {
	ID, UserID, EntitlementID, Capability, ProviderKey, Status string
	ReservedSeconds                                            int
	SettledSeconds                                             *int
	EstCostMicro                                               int64
	SpendDate                                                  time.Time
	HeartbeatAt, ExpiresAt, CreatedAt                          time.Time
}

func scanReservation(row pgx.Row) (*reservation, error) {
	var r reservation
	err := row.Scan(&r.ID, &r.UserID, &r.EntitlementID, &r.Capability, &r.ProviderKey,
		&r.ReservedSeconds, &r.SettledSeconds, &r.EstCostMicro, &r.SpendDate, &r.Status,
		&r.HeartbeatAt, &r.ExpiresAt, &r.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &r, nil
}

const reservationCols = `id,user_id,entitlement_id,capability,provider_key,reserved_seconds,
	settled_seconds,est_cost_micro_usd,spend_date,status,heartbeat_at,expires_at,created_at`

// closeReservation settles usedSeconds (capped at reserved) and releases
// the remainder. Idempotent: a closed reservation is returned unchanged.
func closeReservation(ctx context.Context, tx pgx.Tx, r *reservation, status string, used int, reason string) error {
	return closeReservationCost(ctx, tx, r, status, used, reason, nil)
}

// closeReservationCost is closeReservation with an explicit actual
// provider cost (micro-USD); nil computes duration x configured
// cost/minute at settle time. Live sessions pass the rate copied when
// the session ran, so an admin tariff change mid-session cannot move
// the cost of a session already in flight.
func closeReservationCost(ctx context.Context, tx pgx.Tx, r *reservation, status string, used int, reason string, actualCost *int64) error {
	if r.Status != "active" {
		return nil
	}
	if used < 0 {
		used = 0
	}
	if used > r.ReservedSeconds {
		used = r.ReservedSeconds // cutoff invariant: never settle beyond reserve
	}
	tag, err := tx.Exec(ctx, `UPDATE quota_reservations SET status=$2, settled_seconds=$3, closed_at=now()
		WHERE id=$1 AND status='active'`, r.ID, status, used)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		// Another path already closed it: ledger and provider spend
		// must not be mutated a second time.
		r.Status = status
		return nil
	}
	if err := ledgerInsert(ctx, tx, r.UserID, r.EntitlementID, r.ID, "settle", used, "settle:"+r.ID, reason); err != nil {
		return err
	}
	if rem := r.ReservedSeconds - used; rem > 0 {
		if err := ledgerInsert(ctx, tx, r.UserID, r.EntitlementID, r.ID, "release", rem, "release:"+r.ID, reason); err != nil {
			return err
		}
	}
	// Provider spend: estimate out, actual in.
	var actual int64
	if actualCost != nil {
		actual = *actualCost
	} else {
		var costPerMin int64
		_ = tx.QueryRow(ctx, `SELECT cost_per_minute_micro_usd FROM provider_configs
			WHERE capability=$1 AND provider_key=$2`, r.Capability, r.ProviderKey).Scan(&costPerMin)
		actual = int64(used) * costPerMin / 60
	}
	_, err = tx.Exec(ctx, `INSERT INTO provider_daily_spend(spend_date,capability,provider_key,spent_micro_usd,reserved_micro_usd)
		VALUES($1,$2,$3,$4,$5) ON CONFLICT (spend_date,capability,provider_key) DO UPDATE
		SET spent_micro_usd=provider_daily_spend.spent_micro_usd+EXCLUDED.spent_micro_usd,
		    reserved_micro_usd=GREATEST(0,provider_daily_spend.reserved_micro_usd+EXCLUDED.reserved_micro_usd)`,
		r.SpendDate, r.Capability, r.ProviderKey, actual, -r.EstCostMicro)
	if err != nil {
		return err
	}
	r.Status, r.SettledSeconds = status, &used
	return nil
}

// expireStale closes the user's active reservation if its heartbeat TTL
// passed: usage is committed only up to the last heartbeat.
func (s *Server) expireStale(ctx context.Context, tx pgx.Tx, userID string) error {
	rows, err := tx.Query(ctx,
		`SELECT `+reservationCols+` FROM quota_reservations WHERE user_id=$1 AND status='active' FOR UPDATE`, userID)
	if err != nil {
		return err
	}
	var stale []*reservation
	for rows.Next() {
		r, err := scanReservation(rows)
		if err != nil {
			rows.Close()
			return err
		}
		stale = append(stale, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, r := range stale {
		if err := s.expireOne(ctx, tx, r); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) expireOne(ctx context.Context, tx pgx.Tx, r *reservation) error {
	if s.now().After(r.ExpiresAt) {
		// Live session: the quota clock starts at connect, not at
		// reservation; a never-connected session settles 0.
		var sessionID, sessionStatus string
		var startedAt *time.Time
		err := tx.QueryRow(ctx, `SELECT id,status,started_at FROM voice_sessions
			WHERE reservation_id=$1 FOR UPDATE`, r.ID).Scan(&sessionID, &sessionStatus, &startedAt)
		if err == nil && (sessionStatus == "reserved" || sessionStatus == "active") {
			used := 0
			if startedAt != nil {
				used = int(r.HeartbeatAt.Sub(*startedAt).Seconds())
				if used < 0 {
					used = 0
				}
			}
			status, reason := "expired", "expired"
			if sessionStatus == "active" {
				status, reason = "ended", "heartbeat_expired"
			}
			if err := closeReservation(ctx, tx, r, "expired", used, "heartbeat TTL lewat (cutoff)"); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `UPDATE voice_sessions SET status=$2,end_reason=$3,
				ended_at=now(),active_seconds=$4,settled_seconds=$4,updated_at=now()
				WHERE id=$1`, sessionID, status, reason, used)
			return err
		}
		used := int(r.HeartbeatAt.Sub(r.CreatedAt).Seconds())
		return closeReservation(ctx, tx, r, "expired", used, "heartbeat TTL lewat (cutoff)")
	}
	return nil
}

// isLiveReservation reports whether a reservation backs a voice live
// session. Those settle only from server-measured duration: client
// settle/heartbeat and provider webhooks must not touch them.
func isLiveReservation(ctx context.Context, tx pgx.Tx, reservationID string) (bool, error) {
	var live bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM voice_sessions WHERE reservation_id=$1)`,
		reservationID).Scan(&live)
	return live, err
}

func reservationJSON(r *reservation, q quotaState) map[string]any {
	out := map[string]any{
		"id": r.ID, "capability": r.Capability, "providerKey": r.ProviderKey,
		"status": r.Status, "reservedSeconds": r.ReservedSeconds,
		"heartbeatAt": iso(r.HeartbeatAt), "expiresAt": iso(r.ExpiresAt),
		"quota": map[string]any{
			"grantedSeconds": q.Granted, "settledSeconds": q.Settled,
			"reservedSeconds": q.ReservedActive, "availableSeconds": q.Available,
		},
	}
	if r.SettledSeconds != nil {
		out["settledSeconds"] = *r.SettledSeconds
		out["releasedSeconds"] = r.ReservedSeconds - *r.SettledSeconds
	}
	return out
}

type reserveReq struct {
	Capability       string `json:"capability"`
	RequestedSeconds int    `json:"requestedSeconds"`
}

func (s *Server) createReservation(w http.ResponseWriter, r *http.Request) {
	// Burst fence per akun+IP (docs/bmad/78). Heartbeat/settle
	// sengaja tidak dibatasi: memutus sesi live yang sah lebih buruk.
	if !s.rateLimitExpensive(w, r, "voice-reserve", 20) {
		return
	}
	var req reserveReq
	if r.ContentLength > 0 && !decode(w, r, &req) {
		return
	}
	if req.Capability == "" {
		req.Capability = "realtime_conversation"
	}
	switch req.Capability {
	case "realtime_conversation", "pronunciation_assessment", "tts_material":
		// Adapters are compiled for all three; routing below only
		// picks enabled + adapter-registered + valid-model + keyed
		// providers, so quota/budget is never reserved for a
		// service that cannot run.
	default:
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "Unknown capability", nil)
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
	ent, err := ensureEntitlement(ctx, tx, userID, s.now()) // locks user row: serializes reserves
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if idem != "" {
		existing, err := scanReservation(tx.QueryRow(ctx,
			`SELECT `+reservationCols+` FROM quota_reservations WHERE user_id=$1 AND idempotency_key=$2`, userID, idem))
		if err == nil {
			q, err := quotaOf(ctx, tx, ent.ID)
			if err != nil {
				s.fail(w, r, err)
				return
			}
			if err := tx.Commit(ctx); err != nil {
				s.fail(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, reservationJSON(existing, q))
			return
		} else if !isNoRows(err) {
			s.fail(w, r, err)
			return
		}
	}
	if err := s.expireStale(ctx, tx, userID); err != nil {
		s.fail(w, r, err)
		return
	}
	var activeID string
	err = tx.QueryRow(ctx, `SELECT id FROM quota_reservations WHERE user_id=$1 AND status='active'`, userID).Scan(&activeID)
	if err == nil {
		writeErr(w, r, http.StatusConflict, "SESSION_ALREADY_ACTIVE", "Another reservation is still active", map[string]any{"reservationId": activeID})
		return
	} else if !isNoRows(err) {
		s.fail(w, r, err)
		return
	}
	q, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	want := maxSessionSeconds
	if req.RequestedSeconds > 0 && req.RequestedSeconds < want {
		want = req.RequestedSeconds
	}
	reserve := want
	if q.Available < reserve {
		reserve = q.Available
	}
	if reserve < minSessionSeconds {
		writeErr(w, r, http.StatusForbidden, "QUOTA_EXHAUSTED", "Voice quota for this period is used up",
			map[string]any{"feature": "voice_seconds", "availableSeconds": q.Available, "resetDate": voiceResetDate(ent, s.now())})
		return
	}
	// Provider routing + daily budget fence, same transaction.
	rows, err := tx.Query(ctx, `SELECT provider_key,model,voice,cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded,api_key_ciphertext IS NOT NULL
		FROM provider_configs WHERE capability=$1 AND enabled=true ORDER BY priority,provider_key FOR UPDATE`, req.Capability)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type prov struct {
		key, model, voice, onBudget string
		cost, budget                int64
		hasKey                      bool
	}
	var provs []prov
	for rows.Next() {
		var p prov
		if err := rows.Scan(&p.key, &p.model, &p.voice, &p.cost, &p.budget, &p.onBudget, &p.hasKey); err != nil {
			rows.Close()
			s.fail(w, r, err)
			return
		}
		provs = append(provs, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.fail(w, r, err)
		return
	}
	if len(provs) == 0 {
		writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "This capability is disabled by the admin (kill switch)", nil)
		return
	}
	today := s.now().UTC().Truncate(24 * time.Hour)
	var chosen *prov
	var estCost int64
	budgetBlocked := false
	for i := range provs {
		p := &provs[i]
		if p.cost <= 0 || p.budget <= 0 {
			continue // zero cost/budget is misconfiguration, not unlimited
		}
		if !s.adapters.HasAdapter(p.key) || !s.adapters.ValidModelFor(p.key, p.model) {
			continue
		}
		if req.Capability == ttsCapability && p.voice == "" {
			continue
		}
		// Gemini key may come from dev env override at stream time;
		// every other provider must have its encrypted key stored.
		if !p.hasKey && p.key != "gemini_live" {
			continue
		}
		est := int64(reserve) * p.cost / 60
		if _, err := tx.Exec(ctx, `INSERT INTO provider_daily_spend(spend_date,capability,provider_key)
			VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, today, req.Capability, p.key); err != nil {
			s.fail(w, r, err)
			return
		}
		var spent, reservedCost int64
		if err := tx.QueryRow(ctx, `SELECT spent_micro_usd,reserved_micro_usd FROM provider_daily_spend
			WHERE spend_date=$1 AND capability=$2 AND provider_key=$3 FOR UPDATE`,
			today, req.Capability, p.key).Scan(&spent, &reservedCost); err != nil {
			s.fail(w, r, err)
			return
		}
		if spent+reservedCost+est <= p.budget {
			chosen, estCost = p, est
			break
		}
		budgetBlocked = true
		if p.onBudget == "reject" {
			break
		}
	}
	if chosen == nil {
		if budgetBlocked {
			writeErr(w, r, http.StatusServiceUnavailable, "PROVIDER_BUDGET_EXHAUSTED",
				"The daily provider budget is reached and no fallback is within budget", nil)
		} else {
			writeErr(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE",
				"This capability is not configured with a priced provider and daily budget", nil)
		}
		return // no ledger entry written
	}
	res := &reservation{
		ID: platform.NewUUID(), UserID: userID, EntitlementID: ent.ID,
		Capability: req.Capability, ProviderKey: chosen.key, Status: "active",
		ReservedSeconds: reserve, EstCostMicro: estCost, SpendDate: today,
		HeartbeatAt: s.now(), ExpiresAt: s.now().Add(s.cfg.ReservationTTL), CreatedAt: s.now(),
	}
	var idemKey any
	if idem != "" {
		idemKey = idem
	}
	if _, err := tx.Exec(ctx, `INSERT INTO quota_reservations
		(id,user_id,entitlement_id,capability,provider_key,reserved_seconds,est_cost_micro_usd,spend_date,heartbeat_at,expires_at,idempotency_key)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
		res.ID, userID, ent.ID, res.Capability, res.ProviderKey, reserve, estCost, today,
		res.HeartbeatAt, res.ExpiresAt, idemKey); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := ledgerInsert(ctx, tx, userID, ent.ID, res.ID, "reserve", reserve, "reserve:"+res.ID, "reservasi sesi voice"); err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE provider_daily_spend SET reserved_micro_usd=reserved_micro_usd+$4
		WHERE spend_date=$1 AND capability=$2 AND provider_key=$3`, today, req.Capability, chosen.key, estCost); err != nil {
		s.fail(w, r, err)
		return
	}
	q2, err := quotaOf(ctx, tx, ent.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, reservationJSON(res, q2))
}

func (s *Server) loadOwnReservation(ctx context.Context, tx pgx.Tx, userID, id string) (*reservation, error) {
	r, err := scanReservation(tx.QueryRow(ctx,
		`SELECT `+reservationCols+` FROM quota_reservations WHERE id=$1 AND user_id=$2 FOR UPDATE`, id, userID))
	if isNoRows(err) {
		return nil, errNotFound
	}
	return r, err
}

func (s *Server) heartbeat(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	res, err := s.loadOwnReservation(ctx, tx, claims(r).Subject, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if live, err := isLiveReservation(ctx, tx, res.ID); err != nil {
		s.fail(w, r, err)
		return
	} else if live {
		writeErr(w, r, http.StatusForbidden, "FORBIDDEN",
			"Live session heartbeat is held by the server over the stream connection", nil)
		return
	}
	if res.Status != "active" {
		writeErr(w, r, http.StatusGone, "SESSION_EXPIRED", "Reservation is already closed", nil)
		return
	}
	// A reservation can never outlive its reserved seconds (plus a
	// small settle grace): heartbeat cannot extend it forever.
	hardDeadline := res.CreatedAt.Add(time.Duration(res.ReservedSeconds)*time.Second + 30*time.Second)
	if s.now().After(res.ExpiresAt) || s.now().After(hardDeadline) {
		used := int(res.HeartbeatAt.Sub(res.CreatedAt).Seconds())
		if err := closeReservation(ctx, tx, res, "expired", used, "heartbeat TTL lewat (cutoff)"); err != nil {
			s.fail(w, r, err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		writeErr(w, r, http.StatusGone, "SESSION_EXPIRED", "Heartbeat TTL passed; reservation closed", nil)
		return
	}
	res.HeartbeatAt = s.now()
	res.ExpiresAt = s.now().Add(s.cfg.ReservationTTL)
	if res.ExpiresAt.After(hardDeadline) {
		res.ExpiresAt = hardDeadline
	}
	if _, err := tx.Exec(ctx, `UPDATE quota_reservations SET heartbeat_at=$2, expires_at=$3 WHERE id=$1`,
		res.ID, res.HeartbeatAt, res.ExpiresAt); err != nil {
		s.fail(w, r, err)
		return
	}
	q, err := quotaOf(ctx, tx, res.EntitlementID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	out := reservationJSON(res, q)
	out["action"] = "continue"
	writeJSON(w, http.StatusOK, out)
}

type settleReq struct {
	UsedSeconds int `json:"usedSeconds"`
}

func (s *Server) settleReservation(w http.ResponseWriter, r *http.Request) {
	var req settleReq
	if !decode(w, r, &req) {
		return
	}
	if req.UsedSeconds < 0 {
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE", "usedSeconds must not be negative", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	res, err := s.loadOwnReservation(ctx, tx, claims(r).Subject, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if live, err := isLiveReservation(ctx, tx, res.ID); err != nil {
		s.fail(w, r, err)
		return
	} else if live {
		// Closing the client-claimed-duration hole (docs/bmad/08 §7.1):
		// a live session settles only from server-measured duration.
		writeErr(w, r, http.StatusForbidden, "FORBIDDEN",
			"Live sessions are settled by the server from active duration, not client claims", nil)
		return
	}
	// The client claim is bounded by server evidence both ways: it
	// cannot exceed elapsed wall time since creation (+5s grace),
	// and it cannot under-claim below the last heartbeat the client
	// itself sent (usedSeconds:0 after heartbeating for minutes does
	// not make the session free).
	elapsed := int(s.now().Sub(res.CreatedAt).Seconds()) + 5
	heartbeatElapsed := int(res.HeartbeatAt.Sub(res.CreatedAt).Seconds())
	used := req.UsedSeconds
	if used < heartbeatElapsed {
		used = heartbeatElapsed
	}
	if used > elapsed {
		used = elapsed
	}
	if err := closeReservation(ctx, tx, res, "settled", used, "settle akhir sesi"); err != nil {
		s.fail(w, r, err)
		return
	}
	q, err := quotaOf(ctx, tx, res.EntitlementID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, reservationJSON(res, q))
}

// voiceWebhook: signed usage report from a provider adapter.
// Idempotent via external event id; bad signature changes nothing.
// NOTE: no live provider sends this yet in this slice (PRD §4.7).
func (s *Server) voiceWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Request body could not be read", nil)
		return
	}
	if !platform.VerifyWebhookHMAC(s.cfg.WebhookSecret, body, r.Header.Get("X-Signature")) {
		writeErr(w, r, http.StatusUnauthorized, "UNAUTHENTICATED", "Invalid webhook signature", nil)
		return
	}
	var req struct {
		EventID       string `json:"eventId"`
		ReservationID string `json:"reservationId"`
		UsedSeconds   int    `json:"usedSeconds"`
	}
	if err := jsonUnmarshalStrict(body, &req); err != nil || req.EventID == "" || req.ReservationID == "" || req.UsedSeconds < 0 {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid webhook payload", nil)
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `INSERT INTO webhook_events(external_event_id,provider_key,reservation_id,seconds)
		VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
		req.EventID, r.PathValue("providerKey"), req.ReservationID, req.UsedSeconds)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 {
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "duplicate": true})
		return
	}
	res, err := scanReservation(tx.QueryRow(ctx,
		`SELECT `+reservationCols+` FROM quota_reservations WHERE id=$1 FOR UPDATE`, req.ReservationID))
	if isNoRows(err) {
		writeErr(w, r, http.StatusNotFound, "NOT_FOUND", "Reservation not found", nil)
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if res.ProviderKey != r.PathValue("providerKey") {
		// Signed but for a different provider than the reservation:
		// refuse and roll back so the event id is not burned.
		writeErr(w, r, http.StatusUnprocessableEntity, "UNPROCESSABLE",
			"Webhook provider does not match the reservation provider", nil)
		return
	}
	if live, err := isLiveReservation(ctx, tx, res.ID); err != nil {
		s.fail(w, r, err)
		return
	} else if live {
		// Live sessions report usage in-stream to the backend and settle
		// server-side; a webhook must never double-settle one.
		if err := tx.Commit(ctx); err != nil {
			s.fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "ignored": "live_session"})
		return
	}
	if err := closeReservation(ctx, tx, res, "settled", req.UsedSeconds, "settle webhook usage provider"); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "duplicate": false,
		"settledSeconds": *res.SettledSeconds, "releasedSeconds": res.ReservedSeconds - *res.SettledSeconds})
}

func (s *Server) quotaLedger(w http.ResponseWriter, r *http.Request) {
	cursor, limit, ok := paginationOK(w, r)
	if !ok {
		return
	}
	cursorAt, cursorID, err := parseTimeCursor(cursor)
	if err != nil {
		writeErr(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor", nil)
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT id,kind,seconds,COALESCE(reservation_id::text,''),reason,created_at
		FROM quota_ledger WHERE user_id=$1
		AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, NULLIF($3,'')::uuid)
		     OR ($3='' AND created_at < $2::timestamptz))
		ORDER BY created_at DESC, id DESC LIMIT $4`,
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
		var id, kind, resID, reason string
		var secs int
		var at time.Time
		if err := rows.Scan(&id, &kind, &secs, &resID, &reason, &at); err != nil {
			s.fail(w, r, err)
			return
		}
		items = append(items, map[string]any{"id": id, "kind": kind, "seconds": secs,
			"reservationId": resID, "reason": reason, "createdAt": iso(at)})
		stamps = append(stamps, stamp{at, id})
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

// nullTime returns nil for an empty cursor so SQL can branch on NULL.
func nullTime(at time.Time, cursor string) any {
	if cursor == "" {
		return nil
	}
	return at
}
