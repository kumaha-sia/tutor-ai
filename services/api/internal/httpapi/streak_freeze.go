package httpapi

// Streak freeze Premium (keputusan Juragan 27 Des 2026): 1 per
// bulan kalender lokal, otomatis. Lazy saat streak dibaca
// (getProgress, milestoneValues, scheduler reminder, subscription):
// kemarin lokal kosong, hari sebelumnya ada aktivitas/freeze,
// entitlement non-free (termasuk trial dan cancelled-belum-berakhir)
// mencakup hari terlewat, dan belum ada freeze bulan lokal hari
// terlewat itu. Gap 2 hari tidak mengonsumsi freeze; free tidak
// dapat. daily_activity tidak pernah diisi hari palsu — freeze
// hanya digabung ke hitungan streak.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// userTimezoneTx reads the learner timezone inside tx (UTC fallback).
func userTimezoneTx(ctx context.Context, tx pgx.Tx, userID string) *time.Location {
	var tz string
	_ = tx.QueryRow(ctx, `SELECT timezone FROM learner_profiles WHERE user_id=$1`, userID).Scan(&tz)
	return learnerLocation(tz)
}

// maybeApplyStreakFreeze consumes this month's freeze for a missed
// yesterday when every condition holds. Returns true when a freeze
// row was newly written (notification + analytics ride along).
// Caller transaction: the user row is locked here so concurrent
// readers cannot double-consume; UNIQUE(user_id, month_key) and
// PK(user_id, freeze_date) are the database fences.
func (s *Server) maybeApplyStreakFreeze(ctx context.Context, tx pgx.Tx, userID string, loc *time.Location) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT id FROM users WHERE id=$1 FOR UPDATE`, userID); err != nil {
		return false, err
	}
	nowLocal := s.now().In(loc)
	yesterday := time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, loc).
		AddDate(0, 0, -1)
	yesterdayStr := yesterday.Format("2006-01-02")
	dayBeforeStr := yesterday.AddDate(0, 0, -1).Format("2006-01-02")
	var yesterdayCovered, dayBeforeCovered bool
	if err := tx.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM daily_activity WHERE user_id=$1 AND activity_date=$2::date)
		  OR EXISTS(SELECT 1 FROM streak_freezes WHERE user_id=$1 AND freeze_date=$2::date),
		EXISTS(SELECT 1 FROM daily_activity WHERE user_id=$1 AND activity_date=$3::date)
		  OR EXISTS(SELECT 1 FROM streak_freezes WHERE user_id=$1 AND freeze_date=$3::date)`,
		userID, yesterdayStr, dayBeforeStr).Scan(&yesterdayCovered, &dayBeforeCovered); err != nil {
		return false, err
	}
	if yesterdayCovered || !dayBeforeCovered {
		return false, nil // tidak ada yang terlewat / gap >= 2 hari
	}
	// Entitlement non-free yang mencakup hari terlewat (lokal).
	// Cancelled-belum-berakhir tetap berhak; revoked tidak.
	var entID string
	err := tx.QueryRow(ctx, `SELECT id FROM entitlements
		WHERE user_id=$1 AND plan_slug<>'free' AND revoked_at IS NULL
		  AND starts_at < $3 AND ends_at > $2
		ORDER BY created_at DESC LIMIT 1`,
		userID, yesterday, yesterday.AddDate(0, 0, 1)).Scan(&entID)
	if isNoRows(err) {
		return false, nil // free pada hari terlewat: tidak dapat freeze
	}
	if err != nil {
		return false, err
	}
	monthKey := yesterday.Format("2006-01")
	tag, err := tx.Exec(ctx, `INSERT INTO streak_freezes(user_id,freeze_date,month_key,entitlement_id)
		VALUES($1,$2::date,$3,$4) ON CONFLICT DO NOTHING`,
		userID, yesterdayStr, monthKey, entID)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() == 0 {
		return false, nil // freeze bulan itu sudah terpakai
	}
	if _, err := s.notifyDeduped(ctx, tx, userID, "streak", "freeze:"+yesterdayStr,
		"Your streak is safe",
		"You missed yesterday, so your monthly streak freeze kept your streak alive."); err != nil {
		return false, err
	}
	if err := recordServerAnalytics(ctx, tx, userID, "streak_freeze_used",
		"streak_freeze_used:"+yesterdayStr); err != nil {
		return false, err
	}
	return true, nil
}

// freezeDates merges streak_freezes into an activity-day set for
// streak counting (freeze days count, but are never activity).
func freezeDates(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, userID string, activity map[string]bool) error {
	rows, err := q.Query(ctx, `SELECT freeze_date::text FROM streak_freezes WHERE user_id=$1`, userID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			return err
		}
		activity[d] = true
	}
	return rows.Err()
}

// streakFreezeJSON is the client shape shared by subscription and
// progress: {available, usedThisMonth, usedOn, resetDate}.
// available = Premium aktif (termasuk trial) dan freeze bulan lokal
// berjalan belum terpakai; resetDate = tanggal 1 bulan lokal
// berikutnya untuk Premium, null untuk free.
func (s *Server) streakFreezeJSON(ctx context.Context, tx pgx.Tx, userID string, premium bool, loc *time.Location) (map[string]any, error) {
	nowLocal := s.now().In(loc)
	monthKey := nowLocal.Format("2006-01")
	var usedOn *string
	err := tx.QueryRow(ctx, `SELECT freeze_date::text FROM streak_freezes
		WHERE user_id=$1 AND month_key=$2`, userID, monthKey).Scan(&usedOn)
	if err != nil && !isNoRows(err) {
		return nil, err
	}
	var usedOnVal any
	if usedOn != nil {
		usedOnVal = *usedOn
	}
	var resetDate any
	if premium {
		resetDate = time.Date(nowLocal.Year(), nowLocal.Month(), 1, 0, 0, 0, 0, loc).
			AddDate(0, 1, 0).Format("2006-01-02")
	}
	return map[string]any{
		"available":     premium && usedOn == nil,
		"usedThisMonth": usedOn != nil,
		"usedOn":        usedOnVal,
		"resetDate":     resetDate,
	}, nil
}
