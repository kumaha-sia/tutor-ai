package httpapi

// Shared server-side event writers (docs/bmad/20 ADR-10): XP, history,
// notifications and milestones are only ever written here from real
// events — the client never claims them locally.

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kumaha-sia/tutor-ai/services/api/internal/platform"
)

// validationErr is the contract-04 shape: 400 VALIDATION_ERROR with
// details.fields (audit 19 §5).
func validationErr(fields map[string]string) *apiErr {
	f := map[string]any{}
	for k, v := range fields {
		f[k] = v
	}
	return &apiErr{http.StatusBadRequest, "VALIDATION_ERROR", "Validation failed",
		map[string]any{"fields": f}}
}

// notify stores the notification in the recipient's stored
// language (docs/bmad/52); callers pass the English source text.
// Inbox selalu dibuat; push delivery per perangkat aktif di-enqueue
// di transaksi yang sama sesuai preferensi kategori (push.go).
func (s *Server) notify(ctx context.Context, tx pgx.Tx, userID, kind, title, body string) error {
	_, err := s.notifyDeduped(ctx, tx, userID, kind, "", title, body)
	return err
}

// notifyDeduped sama seperti notify, tetapi dedupeKey non-kosong
// membuat notifikasi sekali per pengguna+kunci (reminder/streak/
// review per hari lokal). Mengembalikan false bila sudah ada
// (tidak ada inbox/delivery kedua).
func (s *Server) notifyDeduped(ctx context.Context, tx pgx.Tx, userID, kind, dedupeKey, title, body string) (bool, error) {
	var locale, uiLanguage, appLanguage string
	_ = tx.QueryRow(ctx, `SELECT u.locale,COALESCE(p.ui_language,''),
		COALESCE(up.prefs->'accessibility'->>'appLanguage','')
		FROM users u
		LEFT JOIN learner_profiles p ON p.user_id=u.id
		LEFT JOIN user_preferences up ON up.user_id=u.id
		WHERE u.id=$1`, userID).Scan(&locale, &uiLanguage, &appLanguage)
	lang := storedLang(appLanguage, uiLanguage, locale)
	if lang == "" {
		lang = langID
	}
	notificationID := platform.NewUUID()
	var dedupe any
	if dedupeKey != "" {
		dedupe = dedupeKey
	}
	tag, err := tx.Exec(ctx, `INSERT INTO notifications(id,user_id,title,body,kind,dedupe_key)
		VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, notificationID, userID,
		translate(lang, title), translate(lang, body), kind, dedupe)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	if err := s.enqueuePushDeliveries(ctx, tx, userID, notificationID, kind); err != nil {
		return false, err
	}
	return true, nil
}

// recordActivity writes one learning_activity_events row (idempotent on
// user+kind+ref) and marks the streak day in the learner's timezone.
func (s *Server) recordActivity(ctx context.Context, tx pgx.Tx, userID, kind, ref, title string,
	durationSeconds int, score *int, skill string, xp int, lessonSlug string) error {
	var scoreVal any
	if score != nil {
		scoreVal = *score
	}
	if _, err := tx.Exec(ctx, `INSERT INTO learning_activity_events
		(id,user_id,kind,ref,title,duration_seconds,score_percent,skill,xp,lesson_slug)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
		platform.NewUUID(), userID, kind, ref, title, durationSeconds, scoreVal, skill, xp, lessonSlug); err != nil {
		return err
	}
	var tz string
	_ = tx.QueryRow(ctx, `SELECT timezone FROM learner_profiles WHERE user_id=$1`, userID).Scan(&tz)
	loc := time.UTC
	if tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			loc = l
		}
	}
	day := s.now().In(loc).Format("2006-01-02")
	_, err := tx.Exec(ctx, `INSERT INTO daily_activity(user_id,activity_date) VALUES($1,$2)
		ON CONFLICT DO NOTHING`, userID, day)
	return err
}

// awardXP inserts one xp_ledger row; returns XP actually awarded (0 on
// idempotent replay via the unique user+reason+ref key).
func awardXP(ctx context.Context, tx pgx.Tx, userID string, delta int, reason, ref string) (int, error) {
	tag, err := tx.Exec(ctx, `INSERT INTO xp_ledger(id,user_id,delta,reason,ref)
		VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
		platform.NewUUID(), userID, delta, reason, ref)
	if err != nil {
		return 0, err
	}
	if tag.RowsAffected() == 1 {
		return delta, nil
	}
	return 0, nil
}

// milestoneValues computes the real metric values for one user.
func (s *Server) milestoneValues(ctx context.Context, q pgx.Tx, userID string) (map[string]int, error) {
	vals := map[string]int{"xp": 0, "lessons": 0, "streak": 0, "conversations": 0, "words": 0}
	var xp, lessons, words, convs int
	err := q.QueryRow(ctx, `SELECT
		COALESCE((SELECT SUM(delta) FROM xp_ledger WHERE user_id=$1),0),
		(SELECT COUNT(*) FROM lesson_progress WHERE user_id=$1 AND state='selesai'),
		(SELECT COUNT(*) FROM saved_vocabulary WHERE user_id=$1),
		(SELECT COUNT(*) FROM text_conversations WHERE user_id=$1 AND status='ended')
		 + (SELECT COUNT(*) FROM voice_sessions WHERE user_id=$1 AND status IN ('ended','cutoff'))`,
		userID).Scan(&xp, &lessons, &words, &convs)
	if err != nil {
		return nil, err
	}
	vals["xp"], vals["lessons"], vals["words"], vals["conversations"] = xp, lessons, words, convs
	var tz string
	_ = q.QueryRow(ctx, `SELECT timezone FROM learner_profiles WHERE user_id=$1`, userID).Scan(&tz)
	loc := time.UTC
	if tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			loc = l
		}
	}
	rows, err := q.Query(ctx, `SELECT activity_date::text FROM daily_activity WHERE user_id=$1`, userID)
	if err != nil {
		return nil, err
	}
	activity := map[string]bool{}
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			rows.Close()
			return nil, err
		}
		activity[d] = true
	}
	rows.Close()
	// Streak freeze lazy: hari terlewat kemarin diselamatkan dulu
	// (bila berhak), lalu freeze digabung ke hitungan streak.
	if _, err := s.maybeApplyStreakFreeze(ctx, q, userID, loc); err != nil {
		return nil, err
	}
	if err := freezeDates(ctx, q, userID, activity); err != nil {
		return nil, err
	}
	vals["streak"] = streakDays(activity, s.now(), loc)
	return vals, nil
}

// evaluateMilestones grants any newly-reached milestone exactly once
// and writes an inbox notification per grant. Runs inside the caller's
// transaction after a real event (and lazily on GET /me/milestones).
func (s *Server) evaluateMilestones(ctx context.Context, tx pgx.Tx, userID string) error {
	vals, err := s.milestoneValues(ctx, tx, userID)
	if err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT slug,title,target,metric FROM milestones
		WHERE status='published' ORDER BY sort_order`)
	if err != nil {
		return err
	}
	type ms struct {
		slug, title, metric string
		target              int
	}
	var all []ms
	for rows.Next() {
		var m ms
		if err := rows.Scan(&m.slug, &m.title, &m.target, &m.metric); err != nil {
			rows.Close()
			return err
		}
		all = append(all, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, m := range all {
		if vals[m.metric] < m.target {
			continue
		}
		tag, err := tx.Exec(ctx, `INSERT INTO user_milestones(user_id,milestone_slug)
			VALUES($1,$2) ON CONFLICT DO NOTHING`, userID, m.slug)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 1 {
			if err := s.notify(ctx, tx, userID, "system",
				"Milestone reached: "+m.title,
				"You reached the "+m.title+" milestone. Keep going!"); err != nil {
				return err
			}
		}
	}
	return nil
}

// isPremiumUser reports whether the user currently holds a paid plan
// (monthly or annual, including cancelled-but-not-yet-ended access).
func (s *Server) isPremiumUser(ctx context.Context, tx pgx.Tx, userID string) (bool, error) {
	ent, err := ensureEntitlement(ctx, tx, userID, s.now())
	if err != nil {
		return false, err
	}
	return ent.PlanSlug != "free", nil
}
