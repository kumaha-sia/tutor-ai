# 11 --- Subscription, Entitlement & Usage

## Scope

Plans, subscription state, entitlements, usage metering, quota
enforcement, purchase verification integration, and cost guardrails.

## Source of truth

Go owns normalized subscription and entitlement state. External
store/payment provider is the purchase evidence source. Client-reported
purchase success is never sufficient to grant entitlement.

## Entities

-   `plans(id, code, name, price_minor, currency, billing_period, active)`
-   `plan_entitlements(plan_id, feature_code, limit_value, period)`
-   `subscriptions(id, user_id, provider, provider_reference, status, period_start, period_end)`
-   `usage_ledger(id, user_id, feature_code, quantity, unit, source_ref, occurred_at, idempotency_key)`
-   `entitlement_snapshots(user_id, feature_code, limit_value, used_value, period_start, period_end)`

## Rules

-   Usage ledger is append-only; corrections use compensating entries.
-   Quota check and usage reservation must be atomic.
-   Define behavior for concurrent requests near quota boundary.
-   Provider webhooks are signature-verified and idempotent.
-   Grace period, refund, chargeback, cancellation, and renewal
    semantics are documented.
-   Cost attribution per AI provider/model/feature/user is required.

## API

Learner-facing endpoints; entitlement state is always resolved
server-side from `entitlement_snapshots`:

-   `GET /v1/subscription/plans` — active plans with entitlements and
    prices in integer minor units plus currency (domain 01).
-   `GET /v1/subscription/current` — caller's subscription status.
-   `POST /v1/subscription/purchases/verify` — submits store/provider
    purchase evidence for server-to-server verification; idempotent
    via `Idempotency-Key`. Client-reported success alone never grants
    entitlement.
-   `GET /v1/subscription/entitlements` — current snapshot: per-feature
    limit, used value, and period.
-   `GET /v1/subscription/usage` — caller usage summary derived from
    the append-only usage ledger.

Draft v1 — endpoint paths to be frozen in the Wave 0 OpenAPI (domain 14).

## Acceptance criteria

-   [ ] Entitlement is resolved server-side for every protected feature.
-   [ ] Purchase verification occurs server-to-server.
-   [ ] Duplicate webhook cannot duplicate subscription state
    transition.
-   [ ] Usage reservation prevents concurrent quota overspend.
-   [ ] Failed/cancelled operation releases or reconciles reservation.
-   [ ] Usage ledger is immutable with compensating adjustment support.
-   [ ] Plan changes take effect according to explicit proration policy.
-   [ ] Admin can inspect usage without exposing payment secrets.
-   [ ] AI spend threshold can trigger feature throttling/alerts.

## Tests

-   `BILL-001`: valid purchase verification.
-   `BILL-002`: forged client purchase rejected.
-   `BILL-003`: webhook replay idempotency.
-   `BILL-004`: concurrent quota reservation.
-   `BILL-005`: failed session usage reconciliation.
-   `BILL-006`: refund/cancel/renewal transitions.
-   `BILL-007`: usage ledger auditability.
