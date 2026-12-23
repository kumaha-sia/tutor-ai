# 09 --- Assessment & Feedback

## Scope

Grammar correction, writing feedback, vocabulary extraction, speaking
feedback, pronunciation scoring adapter, rubric management, and feedback
presentation data.

## Design

Assessment is asynchronous where possible. The AI service proposes
structured results; Go validates, stores, and associates results with
attempt/session and rubric version. Scores must be explainable and avoid
false precision.

## Assessment result schema

-   `assessment_id`, `subject_type`, `subject_id`
-   `skill`, `rubric_id`, `rubric_version`
-   `score` and `score_scale`
-   `criteria[]`: criterion, score, evidence, explanation
-   `corrections[]`: original, suggested, explanation, category
-   `vocabulary[]`: term, meaning, example, level estimate
-   `confidence`, `provider`, `model_version`, `created_at`

## Pronunciation

Pronunciation assessment provider is an adapter. Do not claim
phoneme-level accuracy unless provider and language/accent support are
validated. Show confidence and actionable guidance.

## API

Assessment creation is internal: Learning Engine (06) and Voice (07)
commit assessment requests; this domain owns the result schema. Mobile
reads and reports only:

-   `GET /v1/assessments/{assessmentId}` — result for the owner, with
    criteria, corrections, and vocabulary (result schema above).
-   `GET /v1/attempts/{attemptId}/assessment` — latest assessment for
    an exercise attempt.
-   `POST /v1/assessments/{assessmentId}/reports` — user reports
    incorrect feedback; idempotent via `Idempotency-Key`.

Draft v1 — endpoint paths to be frozen in the Wave 0 OpenAPI (domain 14).

## Acceptance criteria

-   [ ] Assessment result references exact attempt/session and rubric
    version.
-   [ ] Invalid schema, out-of-range scores, and missing evidence are
    rejected.
-   [ ] Feedback distinguishes objective error from stylistic
    suggestion.
-   [ ] Vocabulary extraction deduplicates and provides context.
-   [ ] Low-confidence assessment is labeled and does not update mastery
    automatically.
-   [ ] User can report incorrect feedback.
-   [ ] Provider/model provenance is retained.
-   [ ] Pronunciation capability is feature-flagged by provider/language
    support.

## Tests

-   `ASSESS-001`: grammar correction schema.
-   `ASSESS-002`: score range and rubric validation.
-   `ASSESS-003`: low confidence does not change mastery.
-   `ASSESS-004`: vocabulary deduplication.
-   `ASSESS-005`: provider unsupported locale fallback.
-   `ASSESS-006`: feedback report workflow.
-   `ASSESS-007`: provenance persisted.
