# 15 --- QA, Security & Release Engineering

## Test pyramid

1.  Unit tests: domain invariants, validators, schedulers, quota
    calculations.
2.  Integration tests: PostgreSQL, Redis, queue, object storage,
    provider adapters.
3.  Contract tests: OpenAPI, JSON Schema, webhook fixtures, Go-Python
    boundary.
4.  E2E tests: onboarding, lesson, voice, assessment, subscription.
5.  Non-functional: load, soak, chaos, security, privacy, accessibility,
    mobile device matrix.
6.  AI evaluation: fixed datasets, rubric-based scoring,
    hallucination/safety checks, regression comparisons.

## Required test environments

-   Local: Docker Compose and deterministic fake providers.
-   CI: ephemeral DB/cache and provider mocks.
-   Staging: production-like topology, sandbox purchase/voice providers.
-   Production: canary/gradual rollout, feature flags, synthetic checks.

## Security checklist

-   Threat model for auth, voice, AI tools, admin, billing, data
    export/deletion.
-   TLS in transit and encryption at rest.
-   Secrets manager; rotation procedure.
-   Least privilege DB/service identities.
-   Rate limiting and abuse controls.
-   Signed webhook validation and replay prevention.
-   PII minimization and masking.
-   Audio/transcript consent and retention policy.
-   Account export/deletion workflow.
-   Dependency/container scanning and SBOM.
-   Backup restore drills.
-   Audit log integrity and access restrictions.

## AI QA

-   Golden dataset by CEFR level, native language context, task type,
    and common learner error.
-   Metrics: task success, correction precision, explanation
    helpfulness, unsafe output rate, schema validity, latency, cost per
    successful task.
-   Human review for sampled outputs before broad release.
-   Compare prompt/model versions before rollout; use canary and
    rollback.

## Release gates

-   All P0/P1 acceptance criteria pass.
-   No open critical/high security issue.
-   Migration and rollback tested.
-   API/event backward compatibility verified.
-   Load test meets agreed SLO.
-   AI eval meets approved thresholds and no material regression.
-   Privacy/consent and deletion flows verified.
-   Monitoring, alerts, dashboards, and runbooks exist.
-   Product owner and engineering owner sign off.

## Test IDs

-   `QA-SEC-001`: auth abuse/rate limit.
-   `QA-SEC-002`: IDOR and tenant/user isolation.
-   `QA-SEC-003`: secret scanning.
-   `QA-SEC-004`: webhook signature/replay.
-   `QA-SEC-005`: prompt injection/tool abuse.
-   `QA-PRIV-001`: data export and deletion.
-   `QA-LOAD-001`: core API load.
-   `QA-LOAD-002`: concurrent voice sessions.
-   `QA-REC-001`: backup restore.
-   `QA-AI-001`: golden dataset regression.
