package httpapi

// Lesson prerequisite locking (audit 26 K1), inter-level gating and
// anti-farming credit rules (audit 26 K2 / 27 H-12). The learning
// path order is the lesson sort_order inside its course: a lesson is
// locked until the previous published lesson in the same course is
// completed. A course above the learner's estimated level is
// level-locked until the previous level's assessment is passed
// (score >= 70) or placement/onboarding places the learner at that
// level; A1 is always open (the entry level). A lesson the learner
// already started or completed — and any course they already have
// progress in — stays open (resume/grandfather), so locking never
// strands existing progress.

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// levelLockInfo is the inter-level gate verdict for one course.
type levelLockInfo struct {
	locked           bool
	requiredLevel    string // course level that must be reached
	unlockAssessment string // assessment type slug that unlocks it
}

// effectiveLevelRank floors the estimate at A1: a new learner with
// no estimate (or Pre-A1) can always start the A1 course.
func effectiveLevelRank(estimated string) int {
	rank, ok := levelRank[estimated]
	if !ok || rank < levelRank["A1"] {
		return levelRank["A1"]
	}
	return rank
}

var levelByRank = []string{"Pre-A1", "A1", "A2", "B1", "B2", "C1", "C2"}

// unlockedLevelRank is the highest course level rank open to the
// learner: their estimated level, raised one rung per passed
// level assessment (passing level-a1 opens A2, and so on).
func (s *Server) unlockedLevelRank(ctx context.Context, tx pgx.Tx, userID, estimated string) (int, error) {
	rank := effectiveLevelRank(estimated)
	rows, err := tx.Query(ctx, `SELECT DISTINCT type_slug FROM assessment_attempts
		WHERE user_id=$1 AND status='submitted' AND score_percent>=70
		AND type_slug LIKE 'level-%'`, userID)
	if err != nil {
		return rank, err
	}
	defer rows.Close()
	for rows.Next() {
		var typeSlug string
		if err := rows.Scan(&typeSlug); err != nil {
			return rank, err
		}
		level := strings.ToUpper(strings.TrimPrefix(typeSlug, "level-"))
		if r, ok := levelRank[level]; ok && r+1 > rank {
			rank = r + 1
		}
	}
	return rank, rows.Err()
}

// courseLevelLock decides the inter-level gate for one course.
func (s *Server) courseLevelLock(ctx context.Context, tx pgx.Tx, userID, courseSlug, level string) (levelLockInfo, error) {
	rank, ok := levelRank[level]
	if !ok || rank <= levelRank["A1"] {
		return levelLockInfo{}, nil
	}
	var estimated string
	_ = tx.QueryRow(ctx, `SELECT estimated_level FROM learner_profiles WHERE user_id=$1`,
		userID).Scan(&estimated)
	unlocked, err := s.unlockedLevelRank(ctx, tx, userID, estimated)
	if err != nil {
		return levelLockInfo{}, err
	}
	if rank <= unlocked {
		return levelLockInfo{}, nil
	}
	// Grandfather: existing progress anywhere in the course keeps
	// the whole course open for this learner.
	var hasProgress bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(
		SELECT 1 FROM lesson_progress lp
		JOIN lessons l ON l.slug=lp.lesson_slug
		WHERE lp.user_id=$1 AND l.course_slug=$2)`, userID, courseSlug).
		Scan(&hasProgress); err != nil {
		return levelLockInfo{}, err
	}
	if hasProgress {
		return levelLockInfo{}, nil
	}
	prev := levelByRank[rank-1]
	return levelLockInfo{
		locked:           true,
		requiredLevel:    level,
		unlockAssessment: "level-" + strings.ToLower(prev),
	}, nil
}

// lessonLockInfo is the full lock verdict for one lesson: either a
// prerequisite lesson, an inter-level gate, or open.
type lessonLockInfo struct {
	locked           bool
	prerequisite     string
	levelLocked      bool
	requiredLevel    string
	unlockAssessment string
}

// getLessonLock reports whether slug is locked for the user, and
// why: an inter-level gate, or a prerequisite lesson to finish.
func (s *Server) getLessonLock(ctx context.Context, tx pgx.Tx, userID, slug string) (lessonLockInfo, error) {
	var courseSlug, level string
	var sortOrder int
	err := tx.QueryRow(ctx, `SELECT course_slug,level,sort_order FROM lessons
		WHERE slug=$1 AND status='published' ORDER BY version DESC LIMIT 1`, slug).
		Scan(&courseSlug, &level, &sortOrder)
	if isNoRows(err) {
		return lessonLockInfo{}, errNotFound
	}
	if err != nil {
		return lessonLockInfo{}, err
	}
	// Already started/completed: always open.
	var ownState string
	err = tx.QueryRow(ctx, `SELECT state FROM lesson_progress WHERE user_id=$1 AND lesson_slug=$2`,
		userID, slug).Scan(&ownState)
	if err == nil {
		return lessonLockInfo{}, nil
	}
	if !isNoRows(err) {
		return lessonLockInfo{}, err
	}
	// Inter-level gate before the in-course chain: a course above
	// the learner's level is locked as a whole.
	gate, err := s.courseLevelLock(ctx, tx, userID, courseSlug, level)
	if err != nil {
		return lessonLockInfo{}, err
	}
	if gate.locked {
		return lessonLockInfo{
			locked: true, levelLocked: true,
			requiredLevel: gate.requiredLevel, unlockAssessment: gate.unlockAssessment,
		}, nil
	}
	// Previous published lesson in the same course (latest version
	// per slug), by path order.
	var prerequisite string
	err = tx.QueryRow(ctx, `SELECT slug FROM lessons l
		WHERE l.course_slug=$1 AND l.status='published' AND l.sort_order<$2
		AND l.version=(SELECT MAX(version) FROM lessons l2 WHERE l2.slug=l.slug AND l2.status='published')
		ORDER BY l.sort_order DESC, l.slug DESC LIMIT 1`, courseSlug, sortOrder).Scan(&prerequisite)
	if isNoRows(err) {
		return lessonLockInfo{}, nil // first lesson in the course
	}
	if err != nil {
		return lessonLockInfo{}, err
	}
	var prevState string
	err = tx.QueryRow(ctx, `SELECT state FROM lesson_progress WHERE user_id=$1 AND lesson_slug=$2`,
		userID, prerequisite).Scan(&prevState)
	if isNoRows(err) {
		return lessonLockInfo{locked: true, prerequisite: prerequisite}, nil
	}
	if err != nil {
		return lessonLockInfo{}, err
	}
	if prevState != "selesai" {
		return lessonLockInfo{locked: true, prerequisite: prerequisite}, nil
	}
	return lessonLockInfo{}, nil
}

// annotateLockFields writes the lock verdict into an API map.
func annotateLockFields(m map[string]any, lock lessonLockInfo) {
	m["locked"] = lock.locked
	m["levelLocked"] = lock.levelLocked
	if lock.prerequisite != "" && lock.locked {
		m["prerequisiteLessonId"] = lock.prerequisite
	}
	if lock.levelLocked {
		m["requiredLevel"] = lock.requiredLevel
		m["unlockAssessmentTypeId"] = lock.unlockAssessment
	}
}

// checkLessonAccess enforces Pro gating, inter-level gating and
// prerequisite locking.
func (s *Server) checkLessonAccess(ctx context.Context, tx pgx.Tx, userID, slug string) error {
	if err := s.checkLessonProAccess(ctx, tx, userID, slug); err != nil {
		return err
	}
	lock, err := s.getLessonLock(ctx, tx, userID, slug)
	if err != nil {
		return err
	}
	if lock.levelLocked {
		return &apiErr{http.StatusForbidden, "LEVEL_LOCKED",
			"This course is above your current level. Pass the previous level assessment or take placement to unlock it",
			map[string]any{
				"requiredLevel":          lock.requiredLevel,
				"unlockAssessmentTypeId": lock.unlockAssessment,
			}}
	}
	if lock.locked {
		return &apiErr{http.StatusForbidden, "LESSON_LOCKED",
			"Complete the previous lesson to unlock this one",
			map[string]any{"prerequisiteLessonId": lock.prerequisite}}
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
