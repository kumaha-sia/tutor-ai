# 13 --- Admin & Content Operations

## Scope

Internal admin interface/API for managing courses, lessons, exercises,
assets, content review, publishing, user support lookups, and audit
logs.

## Roles

-   Content Author: create/edit drafts.
-   Content Reviewer: review and request changes.
-   Publisher: approve/publish.
-   Support: limited user/account lookup, no credential access.
-   Super Admin: manage roles and configuration with strong audit
    requirements.

## Workflows

Draft -\> Submitted for Review -\> Changes Requested/Approved -\>
Published -\> Archived. Published content changes require a new
revision.

## API

All admin endpoints require an admin role (server-enforced, domain 03)
and write immutable audit events:

-   `POST /v1/admin/courses`, `GET /v1/admin/courses`,
    `GET /v1/admin/courses/{courseId}`,
    `PUT /v1/admin/courses/{courseId}` — course draft management
    (domain 05 model).
-   `POST /v1/admin/courses/{courseId}/submit-review`
-   `POST /v1/admin/courses/{courseId}/approve`
-   `POST /v1/admin/courses/{courseId}/publish`
-   `POST /v1/admin/courses/{courseId}/archive`
-   `POST /v1/admin/content/imports` — bulk import with row-level
    validation errors.
-   `GET /v1/admin/audit-logs` — immutable audit trail (cursor
    pagination, domain 14).
-   `GET /v1/admin/users/{userId}/support-summary` — masked support
    view; never returns passwords, tokens, raw audio, or unnecessary
    PII.

Draft v1 — endpoint paths to be frozen in the Wave 0 OpenAPI (domain 14).

## Acceptance criteria

-   [ ] Role-based access is enforced server-side.
-   [ ] Content author cannot self-approve unless explicit policy allows
    and is audited.
-   [ ] Reviewer sees schema validation and preview before approval.
-   [ ] Publish action is transactional and versioned.
-   [ ] Every admin mutation creates immutable audit event.
-   [ ] Support role cannot view passwords, tokens, raw audio, or
    unnecessary PII.
-   [ ] Bulk import validates rows and reports row-level errors.
-   [ ] Admin APIs are protected by network policy and MFA-capable
    identity integration.

## Tests

-   `ADMIN-001`: role permission matrix.
-   `ADMIN-002`: author cannot publish.
-   `ADMIN-003`: publish revision and rollback.
-   `ADMIN-004`: audit event completeness.
-   `ADMIN-005`: support PII masking.
-   `ADMIN-006`: bulk import validation and partial failure behavior.
