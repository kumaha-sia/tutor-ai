# 31 — Perbaikan QA29 Batch B (sedang + rendah)

Tanggal: 2026-12-24. Sumber temuan: `docs/bmad/29-qa-adversarial-putaran1.md`.
Batch A (K1, T1–T6, DT1–DT3) ada di doc 30 / commit `4c47e31`.
Batch B menutup **37/37** sisa temuan: bug sedang S1–S14 (14), bug/copy
rendah R1–R9 (9), design sedang DS1–DS8 (8), design rendah DR1–DR6 (6).
Tidak deploy InstaBox; verifikasi di stack VM lokal saja.

## Bukti

- Skrip: `~/workspace/tools/qa29-run/verify-fix-b.mjs` (API probe +
  Playwright 390px, API-mode 18191 + demo-mode 18192, API 18190,
  PostgreSQL 55450). Hasil: **36/36 check PASS**, tersimpan di
  `apps/mobile/docs/screenshots/qa29-fix-b/verify-results.json`.
- Screenshot: `apps/mobile/docs/screenshots/qa29-fix-b/01..23-*.png`.
- Tes regresi baru: Go `qa29_fix_b_test.go` (6 tes integrasi),
  JS `apps/mobile/tests/qa29FixB.test.ts` (14 tes, `npm run test:qa29b`,
  ikut `npm test`). Keduanya ditulis duluan dan terbukti gagal sebelum fix.
- Suite: `go test ./...` hijau, `tsc --noEmit` hijau, `npm test` hijau.

## Bug sedang (S1–S14)

| ID | Akar masalah → perbaikan | Bukti |
|---|---|---|
| S1 | Preview vocab lesson terkunci bocor + vocab Food tidak relevan → bookmark/preview disembunyikan saat terkunci; migrasi `0011` + seed: Food memakai v-menu/v-order/v-bill/v-delicious | shot 06; Go `TestQA29BLockedSideDoorsAndVocab` |
| S2 | Klaim plans melebihi isi nyata (All courses/All types/unlimited) → benefits/limits jujur "Starter A1 course (6 lessons)", assessments = cooldown 14 hari, copy cancel jujur; demo seed sama | API probe plans; shot 07–10; Go+JS tes |
| S3 | Free API-mode ditawari Change plan/Restore yang mustahil → satu baris jujur "See Pro plans" | shot 07 |
| S4 | Preview Appearance hardcoded misi kopi/B1/68% + copy kontradiktif → preview dari level/menit/target/theme nyata, "Applies immediately…" | shot 12; JS tes |
| S5 | Banner "restored" menempel selamanya → hanya di step restore, timeout 8 dtk, bisa dismiss (lesson + assessment) | JS tes `restoredBannerVisible` |
| S6 | Refresh register menghapus nama/email → draft lokal nama/email/marketing (password tidak pernah disimpan), dibersihkan setelah sukses | browser: draft + restore PASS; shot 03 |
| S7 | Offline reload = error page browser + Home kosong → service worker shell cache (`public/sw.js`, API tidak di-cache) + satu state offline jujur di Home | SW activated; offline reload PASS; shot 21 |
| S8 | Hash bogus tetap di URL → `normalizeHash` di load + popstate, diganti `#/auth/Welcome` | browser PASS; shot 02; JS tes |
| S9 | Bookmark/draft lesson terkunci via pintu samping → `checkLessonAccess` di kedua endpoint, 403 | API probe 403; Go tes |
| S10 | Nama `<script>`/locale `xx-YY` diterima → validasi nama (tolak `<>&` kontrol) di register+PATCH, inisial hanya alfanumerik, locale allowlist en/id | API probe 400; Go tes |
| S11 | Support/report dobel tanpa key; change-password longgar → dedupe isi identik 10 mnt + stable idempotency key klien; limit 5/mnt | API probe id sama; Go tes |
| S12 | Label sesi karangan "LERIVO mobile", tak ada revoke-all → label dari User-Agent/"Unknown device", `DELETE /v1/auth/sessions` + tombol UI | API probe revoked=1; shot 15; Go tes |
| S13 | Periode Free karangan → `periodStart/End` null untuk Free; reset quota voice tetap nyata | API probe; Go tes |
| S14 | Field API tidak jujur (status ID, experience ditimpa, durasi) → status EN di permukaan API, experience utuh, `durationMinutes` nyata + `plannedDurationMinutes` | Go tes `TestQA29BFieldHonestyOnboardingHistoryExport` |

## Bug/copy rendah (R1–R9)

| ID | Perbaikan | Bukti |
|---|---|---|
| R1 | Subtitle Privacy tidak lagi "one tap" → menyebut export butuh password | shot 14 |
| R2 | Copy pronunciation typed mengklaim suara → helper `pronunciationTypedCopy`, tanpa klaim audio | shot 16; JS tes |
| R3 | Streak 0 di hari onboarding (query history `amount`→`delta` akar bug), radar nol & history kosong jujur | Home streak 1; shot 04/19; Go tes |
| R4 | Badge ambigu → label "Inbox · N unread", accessibility label tab streak/unread | shot 13 |
| R5 | Pluralisasi/grafik → `goalCountLabel`, weekly 7 hari, label blok lesson manusiawi | shot 04 (0 of 7 days); JS tes |
| R6 | Checkout planId bogus retry sia-sia → banner jujur + "Back to plans" | shot 11; JS tes |
| R7 | Demo menampilkan kode seolah email terkirim → "Preview only" + tombol Fill demo code, subtitle netral (verify + reset) | demo PASS; shot 23 |
| R8 | Ekspor tanpa isi/ukuran → manifest `contents` + `sizeBytes` di API & UI Privacy | API probe size 2324, 12 isi; Go tes |
| R9 | Console error 4xx → helper `isExpectedClientError`, pre-check mengurangi 4xx; verifikasi: 0 pageerror, 0 console error aplikasi. Sisa: log network browser untuk fetch gagal saat offline (tidak bisa ditekan aplikasi) — dicatat jujur, bukan diklaim nol | verify-results.json |

## Design sedang (DS1–DS8)

| ID | Perbaikan | Bukti |
|---|---|---|
| DS1 | Path API sparse (1 kursus) → node lesson nyata maks 8 dgn status/level/durasi/XP, finish pill jujur | shot 05 |
| DS2 | Writing editor sempit, Submit kalah → editor besar, Submit full-width, feedback secondary | kode + tsc; helper tes |
| DS3 | ChoiceRow ring hollow → ring kosong bersih, border diperkuat | komponen ui.tsx |
| DS4 | Confetti/toast menimpa konten → confetti band atas 104px, toast di atas bottom nav | komponen ui.tsx |
| DS5 | Compare patah tengah kata → wrap antar-kata, label "Assessments"→"Checks" | shot 09; JS tes |
| DS6 | Usage angka dobel + ∞ → badge "x left" sekali, assessments kartu cooldown | shot 10 |
| DS7 | Skill Detail skor dobel/grafik hollow → judul nama skill, skor sekali, state tanpa data jujur | shot 18 |
| DS8 | Layar utilitas separuh kosong/eyebrow → SocialSignIn dilengkapi langkah email, eyebrow utilitas dikurangi, hero sesuai konteks | shot 20 |

## Design rendah (DR1–DR6)

| ID | Perbaikan | Bukti |
|---|---|---|
| DR1 | Splash separuh kosong → komposisi penuh viewport, Leri 3D dominan, waveform+spinner dekat pusat optik | shot 01 |
| DR2 | Judul header patah → judul panjang mengecil maks 2 baris, "Mark all read" di bawah header | shot 13 |
| DR3 | Exit roleplay melayang → Restart & Exit sama-sama secondary berikon seimbang | shot 17 |
| DR4 | Pose coffee berulang → welcome/cloud/reading/celebrate sesuai konteks (splash, register, session, reset, katalog, profil, subscription, usage, home) | shot 01/04/05/10/20 |
| DR5 | Tombol disabled ghost → permukaan lavender solid, teks terbaca, border violet | komponen ui.tsx |
| DR6 | Harga demo $9.99/$59.99 → terkunci $4.99/$39.99 (plans, invoice demo); pajak preview diberi konteks preview | demo PASS; shot 22; JS tes |

## Catatan jujur

- Provider AI/Gemini belum terkonfigurasi di stack VM: voice/text/writing
  503 jujur (bukan temuan). Email produksi, checkout/IAP, Azure, Cartesia,
  push, social login, LiveKit, iOS audio native: belum ada, UI kini
  menyatakannya apa adanya.
- Locale dibatasi en/id (bahasa yang bisa dilayani produk); perluas
  allowlist sadar saat bahasa baru rilis.
- R9: log "Failed to load resource" dari browser saat offline tetap muncul
  di console devtools; aplikasi sendiri tidak me-log error untuk 4xx yang
  diharapkan.
