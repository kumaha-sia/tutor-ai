package httpapi

// Lesson prerequisite locking (audit 26 K1) and anti-farming credit
// rules (audit 26 K2 / 27 H-12). The learning path order is the
// lesson sort_order inside its course: a lesson is locked until the
// previous published lesson in the same course is completed. A
// lesson the learner already started or completed stays open
// (resume/grandfather), so locking never strands existing progress.

import (
	"context"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

// lessonLockState reports whether slug is locked for the user and
// which lesson must be completed first.
func (s *Server) lessonLockState(ctx context.Context, tx pgx.Tx, userID, slug string) (locked bool, prerequisite string, err error) {
	var courseSlug string
	var sortOrder int
	err = tx.QueryRow(ctx, `SELECT course_slug,sort_order FROM lessons
		WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).
		Scan(&courseSlug, &sortOrder)
	if isNoRows(err) {
		return false, "", errNotFound
	}
	if err != nil {
		return false, "", err
	}
	// Already started/completed: always open.
	var ownState string
	err = tx.QueryRow(ctx, `SELECT state FROM lesson_progress WHERE user_id=$1 AND lesson_slug=$2`,
		userID, slug).Scan(&ownState)
	if err == nil {
		return false, "", nil
	}
	if !isNoRows(err) {
		return false, "", err
	}
	// Previous published lesson in the same course (latest version
	// per slug), by path order.
	err = tx.QueryRow(ctx, `SELECT slug FROM lessons l
		WHERE l.course_slug=$1 AND l.status='published' AND l.sort_order<$2
		AND l.version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=l.slug AND l2.status='published')
		ORDER BY l.sort_order DESC, l.slug DESC LIMIT 1`, courseSlug, sortOrder).Scan(&prerequisite)
	if isNoRows(err) {
		return false, "", nil // first lesson in the course
	}
	if err != nil {
		return false, "", err
	}
	var prevState string
	err = tx.QueryRow(ctx, `SELECT state FROM lesson_progress WHERE user_id=$1 AND lesson_slug=$2`,
		userID, prerequisite).Scan(&prevState)
	if isNoRows(err) {
		return true, prerequisite, nil
	}
	if err != nil {
		return false, "", err
	}
	return prevState != "selesai", prerequisite, nil
}

// checkLessonAccess enforces Pro gating and prerequisite locking.
func (s *Server) checkLessonAccess(ctx context.Context, tx pgx.Tx, userID, slug string) error {
	if err := s.checkLessonProAccess(ctx, tx, userID, slug); err != nil {
		return err
	}
	locked, prerequisite, err := s.lessonLockState(ctx, tx, userID, slug)
	if err != nil {
		return err
	}
	if locked {
		return &apiErr{http.StatusForbidden, "LESSON_LOCKED",
			"Complete the previous lesson to unlock this one",
			map[string]any{"prerequisiteLessonId": prerequisite}}
	}
	return nil
}

// learnerDayStart is the start of today in the learner's timezone.
func (s *Server) learnerDayStart(ctx context.Context, tx pgx.Tx, userID string) time.Time {
	var tz string
	_ = tx.QueryRow(ctx, `SELECT timezone FROM learner_profiles WHERE user_id=$1`, userID).Scan(&tz)
	loc := time.UTC
	if tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			loc = l
		}
	}
	nowLocal := s.now().In(loc)
	return time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, loc)
}

// lessonCredit decides how many seconds a lesson submission may
// credit today and whether it earns a history/activity row at all.
// Claimed duration is capped at the lesson's nominal duration, and
// total credited seconds per lesson per day are capped at that same
// duration: pressing Finish twenty times credits one lesson, not
// twenty (audit 26 K2). The first submission of the day always
// records activity (even at 0 claimed seconds, e.g. legacy attempt
// submit); repeats record only when they credit new seconds.
func (s *Server) lessonCredit(ctx context.Context, tx pgx.Tx, userID, slug string,
	claimedSeconds, lessonDurationMinutes int) (credited int, record bool, err error) {
	capSeconds := lessonDurationMinutes * 60
	if capSeconds <= 0 {
		capSeconds = 3600
	}
	if claimedSeconds > capSeconds {
		claimedSeconds = capSeconds
	}
	if claimedSeconds < 0 {
		claimedSeconds = 0
	}
	dayStart := s.learnerDayStart(ctx, tx, userID)
	var alreadyCredited, rowsToday int
	err = tx.QueryRow(ctx, `SELECT COALESCE(SUM(duration_seconds),0),COUNT(*)
		FROM learning_activity_events
		WHERE user_id=$1 AND kind='lesson' AND lesson_slug=$2 AND created_at>=$3`,
		userID, slug, dayStart).Scan(&alreadyCredited, &rowsToday)
	if err != nil {
		return 0, false, err
	}
	credited = claimedSeconds
	if remaining := capSeconds - alreadyCredited; credited > remaining {
		credited = remaining
	}
	if credited < 0 {
		credited = 0
	}
	return credited, rowsToday == 0 || credited > 0, nil
}

// repeatPassXPEarnedToday reports whether the +5 repeat-pass XP for
// this lesson was already awarded today (audit H-12: no unbounded
// repeat-pass farming).
func (s *Server) repeatPassXPEarnedToday(ctx context.Context, tx pgx.Tx, userID, slug string) (bool, error) {
	dayStart := s.learnerDayStart(ctx, tx, userID)
	var exists bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(
		SELECT 1 FROM xp_ledger x JOIN attempts a ON a.id::text=x.ref
		WHERE x.user_id=$1 AND x.reason='attempt_pass' AND a.lesson_slug=$2
		AND x.created_at>=$3)`, userID, slug, dayStart).Scan(&exists)
	return exists, err
}
