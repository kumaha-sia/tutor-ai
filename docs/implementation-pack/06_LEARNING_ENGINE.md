# 06 --- Learning Engine

## Scope

Placement assessment orchestration, lesson assignment, exercise attempt
lifecycle, scoring aggregation, mastery estimation, spaced repetition,
adaptive next-step recommendations, and learning plan.

## Core concepts

-   CEFR is a learning reference, not a certification claim.
-   Skill dimensions: speaking, listening, reading, writing, grammar,
    vocabulary, pronunciation.
-   Mastery is a versioned estimate with confidence and evidence, not a
    single unqualified score.
-   Learning engine owns canonical progression. AI service returns
    proposed assessment artifacts; Go validates and commits results.

## Entities

-   `learning_plans(id, user_id, target_level, daily_minutes, status, generated_at)`
-   `lesson_assignments(id, user_id, lesson_id, content_version, status, due_at, assigned_at)`
-   `exercise_attempts(id, user_id, exercise_id, content_version, status, response_ref, score, started_at, submitted_at)`
-   `skill_mastery(user_id, skill, level_estimate, confidence, evidence_count, updated_at)`
-   `review_items(id, user_id, concept_key, due_at, interval_days, ease_factor, repetitions, last_result)`

## Rules

-   Every submission is idempotent by `Idempotency-Key`.
-   Scoring rubric version is persisted with result.
-   Adaptive decisions must be explainable with reason codes.
-   Repeated failure should adjust difficulty/support, not punish user.
-   User can see why a lesson is recommended.
-   Do not promote level from one isolated AI answer; require minimum
    evidence/confidence policy.
-   Placement results conform to the assessment result schema in domain
    09 (`subject_type` = placement); domain 06 owns the placement
    session lifecycle, domain 09 owns the result/feedback schema.

## API

-   `POST /v1/placement/start`
-   `POST /v1/placement/{id}/answer`
-   `POST /v1/placement/{id}/complete`
-   `GET /v1/learning/next`
-   `POST /v1/exercises/{id}/attempts`
-   `POST /v1/attempts/{id}/submit`
-   `GET /v1/learning/plan`
-   `GET /v1/review/due`

## Acceptance criteria

-   [ ] Placement session persists progress and can resume after app
    restart.
-   [ ] Every attempt records content and rubric version.
-   [ ] Duplicate submission with same idempotency key returns same
    logical result.
-   [ ] Unauthorized user cannot submit or inspect another user's
    attempt.
-   [ ] Learning engine commits only schema-valid assessment results.
-   [ ] Mastery updates include evidence and confidence.
-   [ ] Adaptive recommendation returns a reason code and target skill.
-   [ ] Review scheduling is deterministic for same inputs and policy
    version.
-   [ ] Incomplete/failed AI assessment does not corrupt attempt state.
-   [ ] User can retrieve due review items with cursor pagination.

## Tests

-   `LEARNENG-001`: placement resume.
-   `LEARNENG-002`: idempotent attempt submission.
-   `LEARNENG-003`: wrong content version rejection.
-   `LEARNENG-004`: mastery minimum evidence threshold.
-   `LEARNENG-005`: adaptive recommendation reason code.
-   `LEARNENG-006`: review scheduler deterministic behavior.
-   `LEARNENG-007`: AI timeout leaves recoverable state.
-   `LEARNENG-008`: cross-user attempt access denied.
