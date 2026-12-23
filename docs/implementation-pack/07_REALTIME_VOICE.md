# 07 --- Realtime Voice & Session

## Scope

Voice session lifecycle, provider abstraction, ephemeral credential
issuance, WebRTC signaling integration, transcript ingestion,
interruption/barge-in behavior, reconnect, and session finalization.

## Architecture

Mobile obtains a voice session from Go. Go authorizes entitlement,
checks quotas, creates session metadata, and requests a short-lived
provider credential through a server-side adapter. Mobile connects
directly to provider using ephemeral credential. Provider
callbacks/webhooks are verified and normalized. Transcript and session
summary are committed through Go APIs/events.

Python AI orchestrator may prepare tutor instructions or post-session
analysis, but Go owns session state and usage ledger.

## Session state machine

`created -> credential_issued -> connecting -> active -> ending -> completed`
Terminal alternatives: `failed`, `cancelled`, `expired`. Transitions
must be validated and timestamped.

## Security

-   Never expose permanent provider API keys.
-   Ephemeral token has narrow scope, short TTL, and one-session
    binding.
-   Webhooks require signature verification, replay protection, and
    idempotency.
-   Consent for audio processing/retention must be explicit and
    recorded.
-   Raw audio is not retained by default; if enabled, apply retention
    and deletion policy.

## API

-   `POST /v1/voice/sessions`
-   `POST /v1/voice/sessions/{id}/end`
-   `GET /v1/voice/sessions/{id}`
-   `POST /v1/voice/provider-webhooks/{provider}` (internal/public
    callback)
-   `GET /v1/voice/sessions/{id}/transcript`

## Acceptance criteria

-   [ ] Session creation checks authentication, entitlement, quota, and
    rate limits.
-   [ ] Provider credential is short-lived and never logged or persisted
    in plaintext.
-   [ ] Invalid state transitions are rejected.
-   [ ] Webhook signature and timestamp/replay checks are enforced.
-   [ ] Duplicate webhook delivery does not duplicate transcript or
    usage.
-   [ ] Session can recover from transient network interruption within
    documented policy.
-   [ ] User can end session and receive final state.
-   [ ] Transcript records speaker, timestamp, language, and provenance.
-   [ ] Session usage is reconciled against provider usage where
    available.
-   [ ] Audio retention defaults to off and consent is auditable.

## Tests

-   `VOICE-001`: authorized session creation.
-   `VOICE-002`: entitlement/quota denial.
-   `VOICE-003`: ephemeral credential expiry and scope.
-   `VOICE-004`: invalid state transition.
-   `VOICE-005`: webhook signature failure.
-   `VOICE-006`: webhook replay/idempotency.
-   `VOICE-007`: reconnect and terminal failure.
-   `VOICE-008`: transcript ordering and deduplication.
-   `VOICE-009`: audio deletion/retention policy.
-   `VOICE-010`: provider adapter contract tests.
