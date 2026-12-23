# 14 --- Integration Contracts & Event Catalog

## API conventions

-   Base path `/v1`.
-   JSON request/response; UTF-8.
-   UTC ISO-8601 timestamps.
-   UUID identifiers.
-   Cursor pagination: `items`, `next_cursor`.
-   Mutation endpoints accept `Idempotency-Key` where retries can
    duplicate effects.
-   Every response includes or echoes `request_id`.
-   Error schema:

``` json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{"field":"email","reason":"invalid_format"}],
    "request_id": "uuid"
  }
}
```

## Event envelope

``` json
{
  "event_id": "uuid",
  "event_type": "learning.attempt.completed",
  "event_version": 1,
  "occurred_at": "2026-12-15T10:00:00Z",
  "producer": "learning",
  "aggregate_id": "uuid",
  "user_id": "uuid",
  "trace_id": "string",
  "data": {}
}
```

## Initial event catalog

-   `identity.user.registered.v1`
-   `learner.profile.updated.v1`
-   `curriculum.content.published.v1`
-   `learning.placement.completed.v1`
-   `learning.attempt.submitted.v1`
-   `learning.attempt.completed.v1`
-   `voice.session.started.v1`
-   `voice.session.completed.v1`
-   `assessment.completed.v1`
-   `progress.achievement.unlocked.v1`
-   `subscription.entitlement.changed.v1`
-   `usage.recorded.v1`

## Reliability rules

-   At-least-once delivery is assumed.
-   Consumers must be idempotent using `event_id` and/or aggregate
    sequence.
-   Use transactional outbox for DB change + event publication.
-   Dead-letter queue and replay process must be documented.
-   Event schemas are versioned; breaking changes require new version.
-   PII/audio/transcript must not be placed in generic event payloads.

## Internal AI contract

Go -\> Python request must include service identity, trace ID, schema
version, purpose, and minimum necessary context. Python -\> Go returns
typed proposal and provenance. Go validates and persists.

## Acceptance criteria

-   [ ] OpenAPI and JSON Schema are committed and validated in CI.
-   [ ] Event envelope schema is shared across Go and Python.
-   [ ] Every event has owner, producer, consumer, retention, and PII
    classification.
-   [ ] Duplicate event processing is safe.
-   [ ] Outbox publisher retries with bounded backoff and DLQ.
-   [ ] Breaking schema changes fail CI.
-   [ ] Contract tests run between core API, AI service, and mobile mock
    server.

## Tests

-   `CONTRACT-001`: OpenAPI lint.
-   `CONTRACT-002`: JSON Schema validation.
-   `CONTRACT-003`: duplicate event delivery.
-   `CONTRACT-004`: outbox crash between commit and publish.
-   `CONTRACT-005`: consumer replay.
-   `CONTRACT-006`: backward compatibility.
