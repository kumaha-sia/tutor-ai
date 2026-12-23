# LERIVO Mobile — Complete UI (64 screens)

Playful-premium English learning app UI (indigo/violet/coral/peach/
lavender on warm ivory, radius-28 soft depth, Plus Jakarta Sans display
+ Inter body, real LinearGradient surfaces, bundled 3D Leri
illustrations in `assets/illustrations/`, SVG voice orb / XP ring /
area + radar charts): Expo SDK 52, React Native 0.76.5, TypeScript strict. Implements all 64 screens (A1–G13) of
`docs/LERIVO_Complete_UI_Design_System_v1.0.md` as a fully interactive
local demo: onboarding, auth, home/learning, AI tutor + voice flows,
assessment, subscription, progress/profile — light/dark/system themes.

## Run

```bash
npm install
npm start          # Expo Go / emulator
npm run web        # web preview
npm run typecheck  # tsc strict
npx expo export --platform web      # web bundle check
npx expo export --platform android  # Android Hermes bundle check
```

Web design-review deep links: `?screen=home|learn|lesson|tutor|voice|
assessment|plans|progress|profile|welcome|onboarding|signin&theme=dark`.
Screenshots: `docs/screenshots/all/` (64 light + 12 dark) with contact
sheets in `docs/screenshots/contact-sheets/`; regenerate with
`npx expo export --platform web --output-dir /tmp/lerivo-web` then
`node docs/screenshots/capture.mjs /tmp/lerivo-web`. Demo account: `alex@example.com` /
`lerivo123` (or register a local account; the verification code is shown
in-app because no email is sent).

## Architecture

- `src/domain/types.ts` — domain types.
- `src/data/seed.ts` — the only place sample content lives.
- `src/data/repository.ts` + `mockRepository.ts` — repository interface
  with an in-memory mock (latency, simulated offline, rule-based tutor).
  Screens never hardcode content; swap in an HTTP client per
  `docs/implementation-pack/14` without touching screens.
- `src/state/AppContext.tsx` — global state/actions; XP, progress,
  answers, subscription, settings, and theme change for real across
  screens. **In-memory only**: restart resets (no storage dependency).
- `src/navigation/routes.ts` — typed `Route` union, per-tab stacks,
  64-screen catalog. No navigation library.
- `src/components/ui.tsx` — design-system components from theme tokens.
- `src/screens/` — one file per screen group A–G.
- `metro.config.js` — `keep_classnames` is required or the minified web
  bundle crashes (Expo web modules register by class name).

## Honest demo boundaries

This is a complete UI, not a production-connected app:

- No backend: auth, profile, curriculum, progress, entitlement are local.
- No audio: voice sessions use typed turns (labelled in-session, no fake
  recording indicator); sample player has no audio file; tutor replies
  are local rules, not an AI provider.
- No payments: checkout is simulated, prices are labelled samples.
- Assessment scores are local heuristics; CEFR level is an estimate,
  not certification.
- Social sign-in providers are not configured; notification/microphone
  OS permissions are not requested; Bahasa Indonesia covers navigation
  and key headings only.

See `../../docs/AUDIT_MOBILE.md` for the 64-screen audit table and gaps.
