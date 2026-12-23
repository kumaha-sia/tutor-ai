# 02 --- Platform Foundation & Go Core

## Scope

Build the executable foundation for Go API and worker processes. This
domain does not implement product business features.

## Responsibilities

-   Go project bootstrap, configuration, dependency wiring.
-   HTTP server lifecycle, health/readiness endpoints.
-   PostgreSQL connection pool and migration runner.
-   Redis client and health check.
-   Queue/outbox abstraction interfaces.
-   Structured logging, request IDs, tracing, metrics.
-   Standard middleware: recovery, timeout, request logging, CORS, rate
    limit hook.
-   Error response and validation primitives.
-   Docker local development and CI baseline.

## Non-responsibilities

No user registration, lesson logic, billing rules, AI prompts, or mobile
screens.

## Required interfaces

-   `Database`: transaction and query access.
-   `Clock`: injectable time source for deterministic tests.
-   `IDGenerator`: UUID generation.
-   `EventPublisher`: publish event from outbox.
-   `ObjectStorage`: private upload/download interface.
-   `SecretsProvider`: runtime secret resolution.
-   `Logger`, `Tracer`, `Metrics`.

## Configuration

Use environment variables or secret manager. Validate configuration at
startup. Fail fast for missing required secrets in non-local
environments. Never log secret values.

## Health endpoints

-   `GET /health/live`: process is alive.
-   `GET /health/ready`: DB, Redis, and required dependencies are ready.
-   `GET /metrics`: protected/internal metrics endpoint.

## Acceptance criteria

-   [ ] `go test ./...` passes from clean checkout.
-   [ ] `go run ./cmd/api` starts with documented local dependencies.
-   [ ] API exposes live and readiness checks with correct HTTP status.
-   [ ] Graceful shutdown stops accepting requests and drains in-flight
    work.
-   [ ] DB migrations run deterministically and fail safely on invalid
    migration.
-   [ ] Request ID is returned and propagated to logs/traces.
-   [ ] Logs are structured JSON in deployed environments and redact
    sensitive fields.
-   [ ] Redis/DB outages produce degraded readiness, not false healthy
    status.
-   [ ] Docker Compose starts core API, PostgreSQL, Redis, and local
    object storage emulator.
-   [ ] CI runs format, vet, unit tests, race tests where appropriate,
    and vulnerability scan.

## Tests

-   `PLAT-001`: config validation (missing/invalid/valid).
-   `PLAT-002`: health live and readiness behavior.
-   `PLAT-003`: graceful shutdown with active request.
-   `PLAT-004`: DB transaction rollback.
-   `PLAT-005`: migration clean install and upgrade.
-   `PLAT-006`: Redis unavailable readiness.
-   `PLAT-007`: request ID propagation and PII redaction.
-   `PLAT-008`: container build reproducibility.
