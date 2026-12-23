# Base Knowledge Mobile — LERIVO UI Lengkap

Status final 23 Des 2026: `apps/mobile/` adalah implementasi UI mobile
lengkap 64 layar design system v1.0 (A1–G13), interaktif lokal penuh
dengan data layer mock bertipe. Audit per layar di `docs/AUDIT_MOBILE.md`.
Konteks produk/backend di `docs/BASE_KNOWLEDGE.md`.

## Aplikasi

**LERIVO — "Your voice. Your growth."** Belajar bahasa Inggris dengan
tutor AI berpusat speaking: onboarding (goal, level self-estimate, target
harian, minat, plan preview, izin notifikasi/mic), auth lokal, home
dashboard, learning path, katalog 7 kursus, 12 lesson (speaking, grammar,
listening, reading, writing, vocabulary), AI Tutor 6 mode (Free Talk,
Roleplay, Pronunciation, Interview, Travel, Workplace) dengan setup,
chat teks, sesi voice typed-turn, hasil feedback; assessment 4 tipe
dengan 10 soal 7 jenis pertanyaan; subscription Free/Pro demo checkout;
progress skill/streak/XP/milestone; profil + semua settings.
Persona disatukan: Alex Morgan, estimasi B1, UI Inggris (+ Indonesia
parsial untuk navigasi/heading).

## Stack

- Expo SDK ~52, React Native 0.76.5, React 18.3.1, TypeScript strict.
- Runtime: `expo`, `expo-status-bar`, `expo-asset`, `@expo/vector-icons`,
  `react-native-safe-area-context`, `react-native-web` + `react-dom` +
  `@expo/metro-runtime` (export/preview web). Tanpa navigation library,
  state library, HTTP client, storage, audio/WebRTC, i18n library, test lib.
- `metro.config.js`: `keep_classnames` wajib — modul web Expo mendaftar
  via nama class; minify default meng-crash bundle web.
- Script: `start/android/ios/web`, `typecheck`. Verifikasi: tsc bersih,
  export web + Android sukses, screenshot 64 light + 12 dark +
  contact sheet per grup di `apps/mobile/docs/screenshots/` (lokal).

## Bahasa visual (redesign 23 Des 2026)

Arah terpilih Juragan: **playful premium violet-coral**. Warm ivory +
blob pastel, gradien violet→magenta→coral, kartu radius besar berlapis,
maskot Leri si penguin vektor, ring XP, orb suara bercahaya, jalur
berkelok, badge medali, tab bar melayang; dark navy-ink aksen sama.
Detail + gap jujur di `docs/AUDIT_MOBILE.md`.

## Arsitektur

```text
apps/mobile/
  App.tsx                  shell, stack navigasi per tab, tab bar, back Android
  src/domain/types.ts      tipe domain (Course/Lesson/Assessment/Plan/…)
  src/data/seed.ts         SATU-SATUNYA tempat konten contoh
  src/data/repository.ts   interface LerivoRepository + RepositoryError
  src/data/mockRepository.ts  implementasi mock: latency, offline, tutor
                              rule-based, feedback writing heuristik
  src/state/AppContext.tsx state global + actions + useAsync(loading/error/retry)
  src/navigation/routes.ts Route union bertipe + katalog 64 screen
  src/theme/               token light/dark + ThemeProvider (system/light/dark)
  src/components/ui.tsx    design system komponen lengkap
  src/screens/             onboarding(A) auth(B) homeLearn(C) tutor(D)
                           assessment(E) subscription(F) progressProfile(G)
  src/i18n/strings.ts      en/id parsial
```

- **Navigasi**: union bertipe + params, stack per tab terjaga saat pindah
  tab, immersive (voice/assessment/auth) tanpa tab bar, back Android.
  Preview web: `?screen=home|learn|tutor|…&theme=dark` untuk screenshot.
- **State**: satu AppContext; XP/progress/jawaban/subscription/settings/
  tema berubah nyata dan konsisten antar-layar. **In-memory saja** —
  restart mereset (tidak ada dependensi storage; jujur di README/UI).
- **Data**: layar hanya membaca repository/state; loading skeleton,
  empty, error+retry nyata (toggle simulasi offline di Help).
- **Kejujuran demo**: voice tanpa capture audio (typed turn berlabel,
  tanpa indikator recording palsu), sample player tanpa file audio,
  checkout tanpa charge + harga sample berlabel, level = estimasi,
  social login belum dikonfigurasi, kode verifikasi/reset tampil di UI
  karena tidak ada email.

## Hubungan ke implementation pack

Kulit UI modul 12 selesai; permukaan 03/04/05/06/07/09/10/11 terwujud
sebagai flow lokal. Integrasi berikutnya mengganti `MockRepository`
dengan client HTTP kontrak 14 di balik interface yang sama, lalu auth
nyata, attempt/assessment server, voice WebRTC, entitlement server.
Gap lengkap di `docs/AUDIT_MOBILE.md`.
