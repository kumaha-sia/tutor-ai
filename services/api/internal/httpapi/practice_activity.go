package httpapi

// Pronunciation practice and writing feedback are real learning
// events: they record activity (history + streak day), scored
// evidence for mastery when the provider returned a score, and a
// small XP award at most once per learner-local day, so repeating
// the same practice cannot farm XP or flood mastery evidence.

import (
	"context"

	"crypto/sha256"
	"encoding/hex"
	"github.com/jackc/pgx/v5"
)

// practiceRefKey hashes free text (reference phrase / writing) into
// a stable activity ref component without storing the text itself.
func practiceRefKey(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:6])
}

// recordPracticeActivity writes one activity event in its own
// transaction after a successful provider call. refBase is made
// unique per learner-local day by the helper, so the same phrase or
// text practised again today records no second evidence row.
// xpAmount > 0 awards that XP at most once per day under xpReason.
// Best-effort: a bookkeeping failure never hides the provider
// result the learner already paid quota for; it is logged instead.
func (s *Server) recordPracticeActivity(ctx context.Context, userID, kind, refBase, title string,
	durationSeconds int, score *int, skill, xpReason string, xpAmount int, lessonSlug string) int {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.log.Error("practice activity begin", "kind", kind, "err", err.Error())
		return 0
	}
	defer tx.Rollback(ctx)
	xp, err := s.recordPracticeActivityTx(ctx, tx, userID, kind, refBase, title,
		durationSeconds, score, skill, xpReason, xpAmount, lessonSlug)
	if err != nil {
		s.log.Error("practice activity record", "kind", kind, "err", err.Error())
		return 0
	}
	if err := tx.Commit(ctx); err != nil {
		s.log.Error("practice activity commit", "kind", kind, "err", err.Error())
		return 0
	}
	return xp
}

// recordPracticeActivityTx is recordPracticeActivity inside the
// caller's transaction (writing feedback settles atomically).
func (s *Server) recordPracticeActivityTx(ctx context.Context, tx pgx.Tx, userID, kind, refBase, title string,
	durationSeconds int, score *int, skill, xpReason string, xpAmount int, lessonSlug string) (int, error) {
	day := s.learnerDayStart(ctx, tx, userID).Format("2006-01-02")
	xp := 0
	if xpAmount > 0 && xpReason != "" {
		awarded, err := awardXP(ctx, tx, userID, xpAmount, xpReason, day)
		if err != nil {
			return 0, err
		}
		xp = awarded
	}
	if err := s.recordActivity(ctx, tx, userID, kind, refBase+":"+day,
		title, durationSeconds, score, skill, xp, lessonSlug); err != nil {
		return 0, err
	}
	if err := s.evaluateMilestones(ctx, tx, userID); err != nil {
		return 0, err
	}
	return xp, nil
}

// clampScorePercent rounds a provider score into 0..100.
func clampScorePercent(score float64) int {
	v := int(score + 0.5)
	if score < 0 {
		v = int(score - 0.5)
	}
	if v < 0 {
		v = 0
	}
	if v > 100 {
		v = 100
	}
	return v
}
