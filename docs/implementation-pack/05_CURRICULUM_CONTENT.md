# 05 --- Curriculum & Content

## Scope

CEFR-oriented curriculum, courses, modules, lessons, exercises, answer
keys, media references, content versioning, and publication lifecycle.

## Content model

-   `courses(id, slug, title, description, target_cefr_min, target_cefr_max, status, version)`
-   `course_modules(id, course_id, position, title)`
-   `lessons(id, module_id, position, title, objective, skill, estimated_minutes, level)`
-   `exercises(id, lesson_id, type, prompt, instructions, payload JSONB, scoring_rubric JSONB, version, status)`
-   `exercise_assets(id, exercise_id, asset_type, storage_key, metadata JSONB)`
-   `content_revisions(id, entity_type, entity_id, version, author_id, change_summary, published_at)`

Content must be versioned. A learner's attempt references the exact
exercise/content version used.

## Exercise types

Reading comprehension, listening comprehension, vocabulary, grammar,
writing, speaking, and mixed practice. Payloads use typed JSON schemas
per exercise type.

## Admin workflow

Draft -\> Review -\> Approved -\> Published -\> Archived. Published
content is immutable; edits create a new revision. Rollback means
republishing a prior approved revision.

## API

Learner: - `GET /v1/courses` - `GET /v1/courses/{courseId}` -
`GET /v1/lessons/{lessonId}` - `GET /v1/lessons/{lessonId}/exercises`

Admin APIs specified in domain 13.

## Acceptance criteria

-   [ ] Content can be authored as draft and validated against
    type-specific schema.
-   [ ] Only approved content can be published.
-   [ ] Published revisions cannot be silently mutated.
-   [ ] Learner APIs expose only published/eligible content.
-   [ ] Exercise response excludes answer key and private rubric fields.
-   [ ] Every attempt can reference immutable content version.
-   [ ] CEFR level and skill metadata are validated.
-   [ ] Media assets use private storage and signed access where needed.

## Tests

-   `CONTENT-001`: draft validation.
-   `CONTENT-002`: invalid exercise payload rejection.
-   `CONTENT-003`: publish approval requirement.
-   `CONTENT-004`: immutable published revision.
-   `CONTENT-005`: answer-key leakage test.
-   `CONTENT-006`: learner cannot access draft/archived restricted
    content.
-   `CONTENT-007`: asset authorization and expiry.
