# 01 --- Architecture & Engineering Standards

## 1. Target architecture

-   Mobile: React Native + TypeScript.
-   Core backend: Go modular monolith, REST API.
-   AI workload service: Python + FastAPI, internal-only.
-   Database: PostgreSQL.
-   Cache/session/ephemeral coordination: Redis.
-   Async processing: transactional outbox + queue adapter; start with a
    managed queue or Redis Streams only after reliability requirements
    are validated.
-   Object storage: private S3-compatible bucket.
-   Voice: WebRTC client and server-side provider/session adapter.
-   Observability: OpenTelemetry traces/metrics/logs; Sentry or
    equivalent for mobile errors.
-   Push: FCM/APNs.
-   Deployment: containers, CI/CD, managed PostgreSQL/Redis where
    possible.

## 2. Go modular monolith boundaries

Go modules/packages must be organized by business capability, not
technical layer alone: `identity`, `learner`, `curriculum`, `learning`,
`voice`, `assessment`, `progress`, `subscription`, `content_admin`,
`platform`.

Each domain owns its application logic and persistence repository.
Cross-domain calls go through exported application interfaces or
documented internal contracts. Do not import another domain's repository
implementation directly.

## 3. Suggested repository layout

``` text
ai-english-companion/
  apps/mobile/
  services/core-api/
    cmd/api/
    cmd/worker/
    internal/platform/
    internal/modules/{identity,learner,curriculum,learning,voice,assessment,progress,subscription,contentadmin}/
    migrations/
    api/openapi/
  services/ai-orchestrator/
    app/
    tests/
  packages/contracts/
    openapi/
    events/
    json-schema/
  infra/
    docker/
    k8s-or-deploy/
    terraform/
  docs/
    architecture/
    runbooks/
    adr/
```

## 4. Engineering standards

-   Go version: pin supported stable version in `go.mod` and CI image.
-   HTTP: `net/http` or one consistently adopted router; avoid
    framework-specific business logic.
-   Validation: validate at API boundary and enforce invariants in
    domain layer.
-   DB: PostgreSQL, migrations versioned and reviewed.
-   SQL: explicit columns, parameterized queries, transaction boundaries
    documented.
-   IDs: UUIDv7 or UUID; choose one and use consistently.
-   Time: UTC in storage, ISO-8601 UTC in API.
-   Money: integer minor units plus ISO currency; never float.
-   API version: `/v1`.
-   Errors: stable machine-readable `code`, human-readable `message`,
    optional `details`, `request_id`.
-   Pagination: cursor-based for potentially large collections.
-   Idempotency: required for payment, session creation, submission, and
    externally retried commands.
-   Security: deny by default; authorization in server, never trust
    mobile UI.
-   AI outputs: schema-validated, provenance-tagged, never directly
    execute arbitrary generated code/SQL.
-   Feature flags for risky/expensive capabilities.

## 5. Architecture rules

1.  Go core is source of truth for business data.
2.  AI service cannot connect directly to core DB in production; use
    internal APIs/events.
3.  AI service cannot grant entitlements or alter canonical learning
    progress.
4.  Realtime credentials are short-lived and scoped; permanent provider
    keys never reach mobile.
5.  All provider integrations are behind interfaces/adapters.
6.  Use outbox for reliable domain event publication.
7.  Avoid microservices until scaling, isolation, or team ownership
    justifies extraction.

## 6. Cross-cutting quality targets

-   Non-AI API P95 \<= 500 ms under agreed load profile.
-   Dashboard P95 \<= 2 sec under agreed mobile/network profile.
-   Initial availability objective 99.5% monthly.
-   Initial load test target 100 concurrent voice sessions, then revise
    using cost/provider constraints.
-   Crash-free mobile sessions \>= 99.5%.
-   No unresolved critical/high security finding at release.
-   All targets require reproducible benchmark reports.

## 7. Required architecture decision records

Create ADRs for: - Router and Go dependency injection strategy. - SQL
access strategy (sqlc/pgx or equivalent). - Queue provider and delivery
guarantees. - WebRTC provider and session topology. - AI model/provider
routing. - Audio retention and consent. - Subscription source of truth
across app stores/payment providers. - Deployment topology and secrets
management.

## Acceptance criteria

-   [ ] C4 context/container diagrams reflect Go core and Python AI
    service.
-   [ ] Every domain has a named owner and data ownership statement.
-   [ ] Dependency direction and cross-domain communication rules
    documented.
-   [ ] ADRs exist for all decisions listed above or are explicitly
    marked pending.
-   [ ] No Laravel components remain in target diagrams, repo templates,
    or implementation instructions.

## Test plan

-   `ARCH-001`: architecture lint/check verifies package dependency
    direction.
-   `ARCH-002`: contract schemas validate in CI.
-   `ARCH-003`: security scan checks secrets and vulnerable
    dependencies.
-   `ARCH-004`: architecture docs and OpenAPI are generated/validated in
    CI.
-   `ARCH-005`: build proves Go core and Python AI service can be built
    independently.
