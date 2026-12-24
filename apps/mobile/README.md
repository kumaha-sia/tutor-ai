# LERIVO Mobile — Complete UI (64 screens)

Playful-premium English learning app UI (indigo/violet/coral/peach/
lavender on warm ivory, radius-28 soft depth, Plus Jakarta Sans display
+ Inter body, real LinearGradient surfaces, bundled 3D Leri
illustrations in `assets/illustrations/`, SVG voice orb / XP ring /
area + radar charts): Expo SDK 52, React Native 0.76.5, TypeScript strict. Implements all 64 screens (A1–G13) of
`docs/LERIVO_Complete_UI_Design_System_v1.0.md` as a fully interactive
app: onboarding, auth, home/learning, AI tutor + voice flows,
assessment, subscription, progress/profile — light/dark/system themes.
Connected to the real LERIVO API (first vertical slice) with an
explicit demo mode for design review.

## Run

```bash
npm install
cp .env.example .env.local   # set EXPO_PUBLIC_API_URL to the API /v1 base
npm start          # Expo Go / emulator
npm run web        # web preview
npm run typecheck  # tsc strict
npx expo export --platform web      # web bundle check
npx expo export --platform android  # Android Hermes bundle check
```

Configuration (`.env.example`): `EXPO_PUBLIC_API_URL` is the API base
including `/v1` (contract: `../../docs/bmad/04-api-contract.md`).
Mock/seed data is used **only** with explicit `EXPO_PUBLIC_DEMO_MODE=1`;
without it a missing/unreachable API shows honest error/offline states,
never sample data. Refresh tokens live in `expo-secure-store` on
native; on web they fall back to `localStorage` (XSS-exposed, not
equivalent to secure storage — web is a preview surface).

Web design-review deep links (demo mode only): `?screen=home|learn|lesson|tutor|voice|
assessment|plans|progress|profile|welcome|onboarding|signin&theme=dark`.
Screenshots: `docs/screenshots/all/` (64 light + 12 dark) with contact
sheets in `docs/screenshots/contact-sheets/`; regenerate with
`npx expo export --platform web --output-dir /tmp/lerivo-web` then
`node docs/screenshots/capture.mjs /tmp/lerivo-web`. Demo account: `alex@example.com` /
`lerivo123` (or register a local account; the verification code is shown
in-app because no email is sent).

## Architecture

- `src/domain/types.ts` — domain types.
- `src/data/seed.ts` — sample content for the explicit demo build only
  (plus onboarding option constants whose IDs are contract IDs).
- `src/data/repository.ts` — repository interface;
  `httpRepository.ts` implements it over the real API (catalogue,
  tutor text, writing feedback), `mockRepository.ts` is the in-memory
  demo mock. `src/data/index.ts` picks one from env config.
- `src/data/httpClient.ts` + `api.ts` — Bearer auth with single-flight
  refresh-on-401, error-envelope mapping, auth/user/lesson/assessment
  services, and bootstrap composition (profile, onboarding, progress,
  entitlement, preferences, saved words, notifications, history,
  results, conversations, devices).
- `src/state/AppContext.tsx` — global state/actions. API mode starts
  empty/honest and bootstraps from the server; server-owned results
  (lesson XP, assessment scores, entitlement, usage) are never decided
  locally. Demo mode keeps the seeded in-memory behaviour.
- `src/navigation/routes.ts` — typed `Route` union, per-tab stacks,
  64-screen catalog. No navigation library.
- `src/components/ui.tsx` — design-system components from theme tokens.
- `src/screens/` — one file per screen group A–G.
- `metro.config.js` — `keep_classnames` is required or the minified web
  bundle crashes (Expo web modules register by class name).

## Connected slice & honest boundaries

Connected to the API (contract 04): catalogue (courses/lessons/
vocabulary/tutor modes/scenarios/plans/milestones/FAQs), auth
(register/login/refresh/logout, email verification, password reset,
session list/revoke), onboarding submit after account creation,
bootstrap of profile/progress/entitlement/preferences, lesson
start/step/complete with server XP, bookmark/saved-word/writing-draft
sync, and server-scored assessment attempts (no answer key on the
client; review after submit).

Not connected yet, labelled honestly in-app instead of simulated:

- Voice transport/microphone: typed turns only; voice results are a
  local typed-turn estimate, earn no XP, and are not saved server-side.
  Pronunciation phrases come from the API; scoring is a local word
  match, not a pronunciation score.
- Checkout: plans/entitlement/usage are real, but purchasing (store
  IAP + server receipt verification) and restore are not connected;
  cancellation calls the API.
- Social sign-in providers are not configured; notification/microphone
  OS permissions are not requested; support messaging has no endpoint
  yet; Bahasa Indonesia covers navigation and key headings only.
- CEFR level is an estimate, not certification.

See `../../docs/AUDIT_MOBILE.md` for the 64-screen audit table and gaps.

## APK file naming

Every handed-over APK gets a unique, increasing versioned name:
`dist/lerivo-preview-YYYY-MM-DD-vN.apk` (N increments per handover,
never reuse a previous name), so downloads never collide with an
older APK on the phone. Latest: `lerivo-preview-2026-12-24-v4.apk`.
