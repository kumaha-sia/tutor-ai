# 12 --- Mobile Application (React Native)

## Scope

Android/iOS application, onboarding, authentication, learner profile,
home dashboard, curriculum browsing, lesson player, exercise flows,
voice tutor, transcript, feedback, subscription UI, offline resilience,
and push notifications.

## Architecture

Use feature-based TypeScript modules. Separate UI, application state,
API client, domain types, and platform adapters. Generate API types from
OpenAPI where practical. Do not duplicate business rules such as quota
or scoring.

## Primary flows

1.  Onboarding -\> registration/login -\> learner profile -\> placement.
2.  Home -\> next recommended lesson -\> exercise -\> result/feedback.
3.  Voice tutor -\> permission/consent -\> create session -\> connect
    -\> conversation -\> end -\> transcript/feedback.
4.  Progress -\> skill breakdown -\> history.
5.  Subscription -\> purchase flow -\> server verification -\> refreshed
    entitlement.

## UX requirements

-   Clear microphone permission and recording/processing indicators.
-   User can interrupt tutor response (barge-in) and end session.
-   Connection state and reconnect feedback are visible.
-   Transcript is readable and supports retry when partial.
-   AI feedback separates correction, explanation, and alternative
    expression.
-   Loading, empty, error, offline, and retry states exist for every
    major screen.
-   2D avatar is an optional presentation layer, not a dependency for
    core voice function.

## Acceptance criteria

-   [ ] App builds for supported Android and iOS versions.
-   [ ] Authentication state survives app restart securely.
-   [ ] API errors map to actionable user messages.
-   [ ] No permanent AI/provider secret exists in app bundle.
-   [ ] Voice permissions, consent, connect, interruption, reconnect,
    and end flows work.
-   [ ] Offline state does not lose locally drafted writing/exercise
    response.
-   [ ] Server remains authoritative for subscription, progress, and
    quota.
-   [ ] Accessibility labels and scalable text are present for primary
    flows.
-   [ ] Crash reporting excludes transcript/audio/credentials by
    default.
-   [ ] App handles expired token and refresh race safely.

## Tests

-   `MOB-001`: onboarding and authentication E2E.
-   `MOB-002`: lesson completion E2E.
-   `MOB-003`: voice lifecycle E2E on physical devices.
-   `MOB-004`: airplane mode and network recovery.
-   `MOB-005`: token expiry and concurrent API calls.
-   `MOB-006`: secure storage inspection.
-   `MOB-007`: accessibility smoke test.
-   `MOB-008`: app startup and dashboard performance.
