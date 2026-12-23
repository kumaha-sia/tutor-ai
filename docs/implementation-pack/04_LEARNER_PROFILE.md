# 04 --- Learner Profile & Preferences

## Scope

Learner profile, native language, learning goals, schedule, preferred
topics, tutor preferences, accessibility preferences, and baseline skill
profile.

## Ownership

Owns learner preferences and user learning profile. Identity owns
authentication identity. Learning Engine owns assessed mastery and
progression history.

## Data model

-   `learner_profiles(user_id PK/FK, display_name, native_language, timezone, target_level, current_level, learning_goal, daily_goal_minutes, created_at, updated_at)`
-   `learner_preferences(user_id PK/FK, preferred_topics JSONB, tutor_style, correction_intensity, speech_speed, notification_preferences JSONB)`
-   `learner_skill_baselines(id, user_id, skill, estimated_level, confidence, source, assessed_at)`

Use controlled enums for skills and tutor style; JSONB only for flexible
preferences with schema validation.

## Baseline vs mastery synchronization

`learner_skill_baselines` is the initial estimate (self-reported level
or first placement). `skill_mastery` (domain 06) is canonical once the
minimum evidence threshold is met. Profile updates never overwrite
assessed history; dashboard reads `skill_mastery` and falls back to
the baseline for learners without mastery evidence yet.

## API

-   `GET /v1/learner/profile`
-   `PUT /v1/learner/profile`
-   `GET /v1/learner/preferences`
-   `PUT /v1/learner/preferences`
-   `GET /v1/learner/skill-profile`

## Acceptance criteria

-   [ ] Authenticated user can create/read/update only their own
    profile.
-   [ ] Required fields and enum values are validated.
-   [ ] Timezone is validated against IANA timezone database.
-   [ ] Preferences have safe defaults and backward-compatible schema
    versioning.
-   [ ] Profile updates do not overwrite assessed skill history.
-   [ ] Audit trail captures security-sensitive preference changes.
-   [ ] API returns explicit null/omitted-field semantics documented in
    OpenAPI.

## Tests

-   `PROF-001`: create profile after registration.
-   `PROF-002`: invalid CEFR level and skill enum.
-   `PROF-003`: cross-user authorization.
-   `PROF-004`: partial update semantics.
-   `PROF-005`: timezone validation.
-   `PROF-006`: preferences schema compatibility.
