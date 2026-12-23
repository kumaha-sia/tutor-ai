# 08 --- AI Orchestration & Tutor Agents

## Scope

Internal AI gateway, model routing, prompt registry/versioning, tutor
persona composition, tool registry, structured outputs, learner context
retrieval, cost/latency tracking, and evaluation hooks.

## Service boundary

Python FastAPI is an internal service. It does not expose public mobile
endpoints and does not own canonical user, billing, or progress data. Go
calls it using authenticated service-to-service requests. Use mTLS or
equivalent workload identity where supported.

## Logical components

-   AI Gateway: request validation, provider routing, timeout/retry
    policy.
-   Tutor Planner: selects teaching objective and response mode.
-   Conversation Tutor: generates conversational response.
-   Feedback Analyzer: proposes corrections and explanations.
-   Vocabulary Extractor: proposes useful vocabulary.
-   Context Builder: receives scoped learner context from Go.
-   Prompt Registry: immutable prompt versions and rollout labels.
-   Tool Registry: allowlisted tools with typed JSON schema.
-   Evaluation Pipeline: offline datasets and online quality signals.

Do not run every agent on every turn. Use a deterministic orchestration
policy to select the minimum required components.

## Request contract

Every request includes `request_id`, `user_id` (internal identifier),
`session_id`, `task_type`, `locale`, `learner_context`, `input`,
`constraints`, and `schema_version`. Responses include `output`,
`model_provider`, `model_id`, `prompt_version`, `latency_ms`,
`token_usage`, `safety_flags`, and `trace_id`.

## Tool safety

-   Tool calls are allowlisted and schema validated.
-   Tools have explicit permission scope and timeout.
-   AI-generated tool arguments are treated as untrusted.
-   No arbitrary shell, SQL, filesystem, or unrestricted HTTP tools.
-   Business mutations must be performed by Go after authorization and
    validation.

## Learner memory

Use minimal, purpose-bound learning memory: recurring language errors,
preferred correction style, vocabulary goals, and learning objectives.
Avoid inferring sensitive attributes. Memory entries have source,
confidence, created/updated time, expiry, and user deletion path.

## Acceptance criteria

-   [ ] Go can call AI service through authenticated internal contract.
-   [ ] Every output validates against requested JSON schema.
-   [ ] Provider failures map to stable internal error categories.
-   [ ] Prompt/model version and token usage are recorded for every
    completed request.
-   [ ] Timeout, retry, circuit breaker, and fallback behavior are
    bounded.
-   [ ] Tool calls are allowlisted, schema validated, and permission
    checked.
-   [ ] Agent selection policy is deterministic and testable.
-   [ ] Learner context is minimized and scoped to the current task.
-   [ ] No AI service route grants entitlement or mutates canonical
    progress.
-   [ ] Offline evaluation dataset and regression thresholds exist
    before production rollout.

## Tests

-   `AI-001`: valid structured response.
-   `AI-002`: malformed model output rejected/repaired within bounded
    attempts.
-   `AI-003`: provider timeout and circuit breaker.
-   `AI-004`: prompt version traceability.
-   `AI-005`: tool schema rejection and permission denial.
-   `AI-006`: prompt injection attempts do not bypass tool policy.
-   `AI-007`: context minimization and user isolation.
-   `AI-008`: cost/latency telemetry.
-   `AI-009`: model regression evaluation.
