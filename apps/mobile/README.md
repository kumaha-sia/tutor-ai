# LERIVO Mobile — Complete UI Starter v2.0

Premium-modern English learning app UI built with Expo, React Native and TypeScript. This version expands the original v1 starter into complete interactive demo flows for onboarding, authentication, learning, AI voice, assessment, subscription and profile settings.

## Design source of truth
- `docs/LERIVO_Complete_UI_Design_System_v1.0.md`
- `assets/reference/lerivo-brand-board.webp`
- `assets/reference/lerivo-mobile-ui-reference.webp`

The implementation follows the supplied LERIVO design system: warm ivory / deep ink themes, iris-violet brand accent, Inter-oriented typography, rounded cards, five-tab navigation and explicit voice states.

## Included
- Expo + React Native + TypeScript strict mode
- Light, Dark and System theme selection
- Welcome and five-step onboarding flow
- Sign in, create account, forgot password, email verification and reset-password UI
- Home dashboard and learning catalog
- Interactive lesson flow: vocabulary, grammar, practice and completion
- AI Tutor modes and voice-session state flow with feedback screen
- Interactive sample assessment with answer explanations
- Free / Pro Monthly / Pro Annual plan selection
- Progress dashboard
- Profile edit, learning preferences, notifications, privacy/help and theme selection
- Reusable buttons, fields, cards, headers, progress bars and choice rows

## Requirements
- Node.js LTS (Node 20+ recommended)
- npm
- Expo Go, Android Studio emulator, or Xcode simulator

## Run on Windows PowerShell
```powershell
cd LERIVO_React_Native_Starter_v2.0
npm install
npx expo start
```
Scan the QR code with Expo Go. Press `a` to open an Android emulator if configured.

## Type check
```powershell
npm run typecheck
```
Run after `npm install` so Expo's TypeScript base config and React Native type packages are present.

## Important: demo vs production
This is a runnable UI starter, not a production-connected application. Auth, profile, learning data, assessment, voice, and subscription are demo flows. The voice UI does not capture microphone audio or use WebRTC. Sample subscription prices are not actual offers. No Go API or AI provider is connected. See `docs/IMPLEMENTATION_STATUS_v2.md` for the exact boundaries and next integration phase.

## Project structure
```text
App.tsx
src/
  components/UI.tsx
  screens/Screens.tsx
  screens/CompleteFlows.tsx
  theme/tokens.ts
  theme/ThemeContext.tsx
docs/
  LERIVO_Complete_UI_Design_System_v1.0.md
  IMPLEMENTATION_STATUS_v2.md
assets/reference/
  lerivo-brand-board.webp
  lerivo-mobile-ui-reference.webp
```

## Architecture notes
The current shell uses a lightweight local screen-state router to keep the prototype dependency-light. For production, migrate to React Navigation native stack + bottom tabs, typed route params, deep links, and navigation-state restoration. Keep UI components independent from Go API/business logic.
