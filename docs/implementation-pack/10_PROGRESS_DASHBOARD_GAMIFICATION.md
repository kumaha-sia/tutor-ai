# 10 --- Progress, Dashboard & Gamification

## Scope

Learning dashboard aggregates, skill progress, streaks, daily goals,
challenges, achievements, and notification triggers.

## Ownership

Progress domain owns derived progress snapshots and gamification state.
Learning Engine owns canonical attempts/mastery evidence. Dashboard
reads from domain projections and must not recalculate authoritative
scores independently.

## Entities

-   `daily_learning_activity(user_id, activity_date, active_minutes, completed_lessons, completed_exercises)`
-   `learning_streaks(user_id, current_streak, longest_streak, last_activity_date)`
-   `achievements(id, code, title, criteria JSONB)`
-   `user_achievements(user_id, achievement_id, unlocked_at)`
-   `daily_challenges(id, date, challenge_type, target JSONB, status)`
-   `user_challenge_progress(user_id, challenge_id, progress, completed_at)`

## API

-   `GET /v1/progress/dashboard` — totals, current streak, daily goal
    progress, and skill levels from canonical projections; includes a
    useful zero state for new learners.
-   `GET /v1/progress/activity` — paginated `daily_learning_activity`
    rows (cursor pagination, domain 14).
-   `GET /v1/progress/achievements` — achievement catalog with the
    caller's unlocked state.
-   `GET /v1/progress/challenges/current` — today's challenge and the
    caller's progress.

Draft v1 — endpoint paths to be frozen in the Wave 0 OpenAPI (domain 14).

## Acceptance criteria

-   [ ] Dashboard returns consistent totals from canonical
    event/projection sources.
-   [ ] Timezone determines user's learning day; UTC storage remains
    consistent.
-   [ ] Duplicate activity events do not double-count minutes or
    completions.
-   [ ] Streak boundary and missed-day rules are explicit and tested.
-   [ ] Achievement unlock is idempotent.
-   [ ] Challenge progress can be rebuilt from source events.
-   [ ] Empty/new learner dashboard has useful zero state.
-   [ ] Aggregation is paginated or bounded and meets agreed latency
    target.

## Tests

-   `PROG-001`: timezone day boundary.
-   `PROG-002`: duplicate event idempotency.
-   `PROG-003`: streak continuation and reset.
-   `PROG-004`: achievement unlock idempotency.
-   `PROG-005`: projection rebuild consistency.
-   `PROG-006`: dashboard performance under representative data.
