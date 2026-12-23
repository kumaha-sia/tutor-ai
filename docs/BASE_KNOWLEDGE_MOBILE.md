# Base Knowledge Mobile — LERIVO Starter v2.0

Hasil analisa `LERIVO_React_Native_Starter_v2.0.zip` (23 Des 2026), diekstrak
apa adanya ke `apps/mobile/`. Auditnya di `docs/AUDIT_MOBILE.md`. Konteks
produk/backend di `docs/BASE_KNOWLEDGE.md`.

## Aplikasi apa yang mau dibangun (gambarannya)

**LERIVO — "Your voice. Your growth."** Aplikasi mobile belajar bahasa
Inggris dengan tutor AI yang berpusat pada speaking: pengguna memilih tujuan
(speak confidently, kerja, studi, travel, ujian, fluency), level awal, target
harian, dan minat; lalu belajar lewat kursus CEFR, lesson
vocabulary/grammar/practice, assessment/placement, dan sesi voice AI
(Free Talk, Roleplay, Pronunciation, Interview Practice) dengan feedback.
Gamifikasi: XP, streak, daily goal, progress per skill. Monetisasi:
Free / Pro Monthly / Pro Annual.

Dua papan referensi di `apps/mobile/assets/reference/` menunjukkan dua
wajah yang belum disatukan:

- **Brand board LERIVO** (Inggris): persona "Alex", B1 Intermediate,
  720/1.000 XP, streak 14 hari, palet Midnight Ink `#17172B`, Iris Violet
  `#7562E8`, Soft Lavender `#B9AEFF`, Warm Ivory `#F7F6F2`, tipografi
  Plus Jakarta Sans, logo L + waveform + panah tumbuh.
- **UI reference AI English Companion** (Indonesia): persona "Raka Pratama",
  A2 Elementary, UI berbahasa Indonesia ("Beranda, Belajar, Profil"),
  rencana hari ini, hasil latihan 85/100 dengan skor
  pronunciation/grammar/vocabulary/fluency dan saran tutor.

Kode starter mengikuti brand board (Inggris, Alex, B1). Nama produk di
implementation pack adalah "AI English Companion", repo `tutor-ai`, brand
mobile `LERIVO` — keputusan nama final belum tercatat.

## Stack

- Expo SDK ~52, React Native 0.76.5, React 18.3.1, TypeScript ~5.3.3 strict.
- Dependensi runtime hanya: `expo`, `expo-status-bar`,
  `@expo/vector-icons`, `react-native-safe-area-context`. Tidak ada
  navigation library, state library, HTTP client, storage, audio/WebRTC,
  i18n, atau testing library.
- `app.json`: nama LERIVO, slug `lerivo`, portrait, splash/adaptive icon
  `#17172B`; belum ada bundle id/package, icon/splash image, permission
  mikrofon, EAS/build config, atau deep-link scheme.
- Script: `start/android/ios/web` (expo start), `typecheck`. Tidak ada
  lint/test/build script. `tsconfig` memakai `baseUrl` (deprecated di
  TS 7) + alias `@/*` yang tidak dipakai kode (semua import relatif).

## Arsitektur kode

553 baris kode sumber, 4 file inti, gaya padat (banyak JSX satu baris):

```text
apps/mobile/
  App.tsx                  shell + router state lokal + bottom tab
  src/theme/tokens.ts      token warna/spacing/radius light+dark
  src/theme/ThemeContext.tsx  ThemeProvider (light/dark/system, in-memory)
  src/components/UI.tsx    Screen, Page, AppText, Card, Button, Field,
                           ProgressBar, Header
  src/screens/Screens.tsx  Welcome, Home, Learn, Tutor, Progress, Profile
                           (+ Auth/Voice/Detail lama, tidak terpakai)
  src/screens/CompleteFlows.tsx  Onboarding, Auth, Lesson, Assessment,
                           Subscription, Settings, CourseDetail,
                           LessonComplete, ProfileEdit, VoiceSession
  docs/                    design system v1.0 + implementation status v2
  assets/reference/        2 papan referensi WebP (bukan aset produksi)
```

- **Navigasi:** router buatan sendiri berbasis string `screen` + tumpukan
  `history` di `App.tsx`; 5 tab (Home, Learn, AI Tutor, Progress, Profile).
  Rute tidak bertipe (string bebas), fallback rute tak dikenal adalah
  SettingsFlow. Tidak ada deep link, back-handler Android, atau restorasi
  state. README sendiri menyatakan produksi harus migrasi ke React
  Navigation native stack + bottom tabs bertipe.
- **State:** hanya `useState` lokal per layar + ThemeContext. Tidak ada
  persistensi; tema, preferensi, onboarding, dan sesi hilang saat restart.
- **Data/API:** nol panggilan jaringan. Semua data mock hardcoded di
  komponen (Alex Morgan, B1, 720/1.000 XP, skill 72/60/42%, kursus,
  3 soal assessment, harga $0/$9.99/$59.99). Tidak ada API client, DTO,
  atau asumsi kontrak terhadap dokumen 14.
- **Auth:** UI login/register/forgot/verify/reset lengkap secara visual;
  tidak membuat akun, tidak menyimpan token, validasi minim.
- **Voice:** state machine simulasi (ready → recording demo → processing →
  feedback). Tidak ada izin mikrofon, capture audio, WebRTC, transkrip,
  atau AI provider. README dan IMPLEMENTATION_STATUS menyatakan ini
  eksplisit — jujur, bukan stub yang diklaim fitur.
- **Design system:** token warna light (warm ivory/iris violet) dan dark
  (deep ink) konsisten dengan brand board; spacing/radius token ada tapi
  banyak nilai hardcoded di layar. Tipografi mengandalkan font sistem
  (Plus Jakarta Sans/Inter di dokumen belum dimuat). Komponen dasar rapi:
  Button punya varian/disabled/loading/accessibilityRole; Field, Card,
  ProgressBar, Header dipakai ulang. Belum ada komponen list, modal,
  toast, skeleton, empty/error state.
- **i18n:** tidak ada; semua teks Inggris hardcoded, padahal UI reference
  berbahasa Indonesia.
- **Testing:** tidak ada test sama sekali.

## Peta layar dan fitur

| Area | Layar/flow | Status nyata |
|---|---|---|
| Welcome | brand, Get started, Sign in | UI jadi |
| Onboarding | 5 langkah: tujuan, level, target harian, minat, rencana | interaktif lokal, hasil tidak disimpan/dikirim |
| Auth | login, register, forgot, verify, reset | demo UI, tanpa backend |
| Home | level B1, XP, daily goal, continue learning, quick practice, assessment | mock |
| Learn | katalog 4 kursus + learning path | mock, detail kursus generik |
| Lesson | vocabulary, grammar, practice, bookmark, completion + XP | demo 1 lesson hardcoded |
| AI Tutor | Free Talk, Roleplay, Pronunciation, Interview | mode → voice demo yang sama |
| Voice session | ready/recording/processing/feedback | simulasi, tanpa audio |
| Assessment | 3 soal, skor, penjelasan | lokal, bukan placement CEFR tervalidasi |
| Progress | level, skill bars, aktivitas mingguan, streak/XP | mock |
| Subscription | Free/Pro Monthly/Pro Annual | pilihan lokal, tanpa checkout/entitlement |
| Profile | edit profil, preferensi, tema, notifikasi, privasi, bantuan | toggle lokal; export/hapus data = Alert demo |

Kode mati: `Auth`, `Voice`, `Detail` di `Screens.tsx` tidak diimpor
`App.tsx` (digantikan versi CompleteFlows) — membingungkan dan harus
dihapus saat integrasi.

## Hubungan ke implementation pack

Starter ini adalah **kulit UI** untuk modul 12 (Mobile) dan menyentuh
permukaan modul 03/04/05/06/07/09/10/11, tapi belum terhubung ke satu pun
kontrak backend. Urutan wave dokumen menaruh mobile di Wave 5; starter
ini membalik urutan itu secara sehat untuk validasi UX, asal tidak
dianggap fitur selesai. Detail gap di `docs/AUDIT_MOBILE.md`.

## Design system (dokumen di dalam starter)

`apps/mobile/docs/LERIVO_Complete_UI_Design_System_v1.0.md` adalah
spesifikasi UI/UX lengkap: brand LERIVO (masih kandidat, belum legal
clearance trademark/app-store/domain), prinsip learning-first dan voice
first-class, token warna yang persis dipakai kode, tipografi Inter
(bukan Plus Jakarta Sans papan brand), komponen dan state-nya, 64 screen
spec A1–G13 (onboarding, auth, home/learning, AI tutor/voice,
assessment, subscription, progress/profile), voice state
connecting/connected/reconnecting/disconnected dan
ready/recording/processing/complete/failed, larangan merekam background
tanpa indikator, WCAG 2.2 AA, i18n/RTL, analytics snake_case tanpa data
sensitif. Kode starter baru mewujudkan sebagian kecil permukaan 64 layar
itu; design system adalah targetnya.

Dokumen 12 menuntut di atas itu: barge-in, transcript partial + retry,
auth persisten aman + refresh race, offline draft tidak hilang, push,
crash reporting bersih, test MOB-001..008. Dokumen 14 memberi konvensi
API `/v1`, envelope error, cursor pagination, Idempotency-Key, dan
katalog event backend — tapi belum mendefinisikan auth header/token
refresh, protokol voice realtime, registrasi push, sinkronisasi offline,
katalog error code ke UI, maupun payload progress/quota/subscription/
assessment. Jembatan kontrak frontend itulah pekerjaan integrasi
sebenarnya.
