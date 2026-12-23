# 16 --- AI Coding Agent Execution Plan

## 1. Operating model

Use one orchestrator/integrator agent and domain implementation agents.
The integrator owns architecture consistency, shared contracts, merge
sequencing, and end-to-end verification. Domain agents own only their
assigned domain.

## 2. Dependency graph

``` mermaid
flowchart TD
  A[01 Architecture & Standards] --> B[02 Go Platform Foundation]
  A --> C[14 Contracts & Event Catalog]
  B --> D[03 Identity]
  B --> E[04 Learner Profile]
  B --> F[05 Curriculum]
  C --> D
  C --> E
  C --> F
  F --> G[06 Learning Engine]
  D --> G
  E --> G
  B --> H[08 AI Orchestration]
  C --> H
  G --> I[09 Assessment & Feedback]
  H --> I
  D --> J[07 Realtime Voice]
  H --> J
  I --> K[10 Progress & Dashboard]
  G --> K
  D --> L[11 Subscription & Usage]
  J --> L
  B --> M[13 Admin Operations]
  F --> M
  D --> M
  E --> N[12 Mobile App]
  D --> N[12 Mobile App]
  F --> N
  G --> N
  J --> N
  I --> N
  K --> N
  L --> N
  N --> O[15 QA & Release]
  K --> O
  L --> O
```

**Voice/quota ordering note:** voice session creation (07) checks
entitlement and quota owned by 11, while session usage flows back into
11 after the session ends. Implement the minimal entitlement snapshot
and usage-reservation slice of 11 before declaring 07 complete; Wave 4
delivers them together.

## 3. Recommended agent waves

### Wave 0 --- Architecture

Integrator agent reviews architecture, resolves pending ADRs, freezes
API/event contracts v1.

### Wave 1 --- Platform and contracts

Agent A: Go platform foundation.\
Agent B: OpenAPI/event schemas and contract validation.\
Parallel only after repository conventions are agreed.

### Wave 2 --- Core user/content domains

Agent A: Identity.\
Agent B: Learner profile.\
Agent C: Curriculum/content.\
Agent D: Admin API skeleton after role contract is ready.

### Wave 3 --- Learning and AI

Agent A: Learning engine.\
Agent B: AI orchestration.\
Agent C: Assessment/feedback after AI schema is stable.

### Wave 4 --- Voice, progress, entitlement

Agent A: Realtime voice.\
Agent B: Progress/dashboard.\
Agent C: Subscription/usage.

### Wave 5 --- Mobile vertical slices

Mobile agent integrates only stable API contracts, using mocks until
backend integration tests pass.

### Wave 6 --- System verification

QA agent executes regression, load, security, privacy, AI eval, and
release gates.

## 4. Mandatory prompt template for each domain agent

``` text
You are the implementation agent for domain: <DOMAIN>.
Read 01_ARCHITECTURE_ENGINEERING_STANDARDS.md and 14_INTEGRATION_CONTRACTS_EVENTS.md first,
then read only your assigned domain specification and relevant ADRs.

Before coding:
1. Inspect the repository and report current state.
2. Identify dependencies and verify contracts exist.
3. Produce an implementation plan with files/packages/migrations/API/events.
4. List assumptions, risks, and unresolved questions.
5. Do not modify other domains or shared contracts without approval.

Implementation:
1. Implement only the assigned scope.
2. Add migrations and rollback strategy.
3. Add unit, integration, contract, and relevant E2E tests.
4. Add OpenAPI/event schema changes only if approved.
5. Add structured logs, metrics, traces, authorization, validation, idempotency.
6. Update docs and examples.

Verification:
1. Run formatter, linter, static analysis, unit and integration tests.
2. Run race detector for relevant Go packages.
3. Run security/dependency checks.
4. Report exact commands and pass/fail results.
5. Map every acceptance criterion to evidence.

Do not claim tests passed unless you executed them.
Do not use real provider secrets; use fakes/sandbox.
Do not introduce Laravel.
Do not let Python AI service own business state.
```

## 5. Agent handoff report

Every agent must return: - Domain and commit/branch. - Summary of
implemented behavior. - Files created/changed. - Migrations and rollback
instructions. - API endpoints/events changed. - Acceptance criteria
matrix (AC ID, status, evidence). - Test commands and actual results. -
Security/privacy considerations. - Known gaps and follow-up tasks. -
Contract changes requiring integrator approval.

## 6. Parallel work rules

-   Agents may work in parallel only on isolated packages or schema
    files.
-   Shared migration numbering, OpenAPI generation, event catalog, and
    root dependency files are integrator-owned.
-   If two agents need same file, agree interface first and assign a
    single owner.
-   Use feature branches and small PRs.
-   Integrator runs full suite after each merge wave.
-   Never merge based solely on agent self-report; CI evidence is
    required.

## 7. Suggested milestones

-   M0: Architecture and contracts frozen.
-   M1: Go platform bootstrapped.
-   M2: Identity/profile/content vertical slice.
-   M3: Lesson attempt and assessment vertical slice.
-   M4: AI tutor text/feedback.
-   M5: Realtime voice beta.
-   M6: Subscription, progress, mobile complete.
-   M7: Security, performance, release candidate.

## 8. Product owner decisions still required

-   Initial subscription plans, prices, quotas, and free tier.
-   Initial CEFR content scope and number of lessons.
-   Supported voice/AI provider and target languages/accents.
-   Audio/transcript retention and consent wording.
-   Payment provider and app-store purchase policy.
-   MVP device/OS support matrix.
-   Whether admin is web app and preferred frontend stack.
