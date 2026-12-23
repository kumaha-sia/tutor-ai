# 03 --- Identity & Access

## Scope

Registration, login, logout, token refresh/revocation, account
verification, password reset, session management, and authorization
primitives.

## Domain ownership

Owns user identity, credentials, sessions, verification state, and
role/permission assignments. Learner profile/preferences belong to
domain 04.

## Core entities

-   `users(id, email_normalized, phone_e164 nullable, password_hash nullable, status, email_verified_at, created_at, updated_at)`
-   `auth_sessions(id, user_id, refresh_token_hash, device_id, expires_at, revoked_at, created_at)`
-   `verification_tokens(id, user_id, purpose, token_hash, expires_at, consumed_at)`
-   `roles`, `permissions`, `user_roles`, `role_permissions` (admin
    capabilities only).

Never store raw passwords or raw refresh tokens. Password hashing uses a
modern password hashing algorithm with calibrated parameters.

## API

-   `POST /v1/auth/register`
-   `POST /v1/auth/login`
-   `POST /v1/auth/refresh`
-   `POST /v1/auth/logout`
-   `POST /v1/auth/forgot-password`
-   `POST /v1/auth/reset-password`
-   `POST /v1/auth/verify-email`
-   `GET /v1/me`

Use short-lived access tokens and rotating refresh tokens. Exact TTLs
must be selected in ADR. Refresh token reuse must revoke the affected
token family/session set.

## Security rules

-   Rate limit login, registration, verification, and password reset.
-   Avoid account enumeration in public responses.
-   Verify ownership for all account-scoped resources.
-   Device/session listing and remote revocation are supported.
-   MFA is a future extension; design session model to permit it.
-   Admin roles require stronger controls and audit logs.

## Acceptance criteria

-   [ ] User can register with validated email and password policy.
-   [ ] Duplicate normalized email is rejected without leaking account
    data.
-   [ ] Login returns access token and refresh token once; refresh token
    is stored hashed.
-   [ ] Refresh rotates token and rejects reuse of previous token.
-   [ ] Logout revokes current session and subsequent refresh fails.
-   [ ] Password reset tokens are one-time, hashed at rest, and expire.
-   [ ] Verification tokens are one-time and purpose-bound.
-   [ ] User A cannot read or mutate User B's account resources.
-   [ ] Auth endpoints have rate limits and audit events.
-   [ ] Secrets, passwords, and tokens are absent from logs.

## Tests

-   `AUTH-001`: successful registration/login.
-   `AUTH-002`: duplicate email normalization.
-   `AUTH-003`: invalid credentials and account enumeration resistance.
-   `AUTH-004`: refresh rotation and replay detection.
-   `AUTH-005`: logout revocation.
-   `AUTH-006`: expired/consumed password reset token.
-   `AUTH-007`: cross-user access denial.
-   `AUTH-008`: rate limiting.
-   `AUTH-009`: token leakage/PII log scan.
