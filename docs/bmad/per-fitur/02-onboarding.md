# Per-fitur 02 — Onboarding 7 langkah (24 Des 2026, malam WIB)

Stack VM sama dengan fitur 01 (API 18190, web API-mode 18191, DB segar).
Chromium 390×844 + 1440×900 light; dark pre-auth tidak terjangkau
(default light, dibuktikan di fitur 03). Tidak deploy, tidak push.

## Yang ditelusuri
Semua 7 langkah ujung-ke-ujung: Goal (multi, pilih semua, deselect,
Continue nonaktif), Experience (single, semua opsi, Continue nonaktif),
Daily (semua 5 opsi), Interests (semua 9 chip, Continue nonaktif),
Plan preview, Notifications (semua jam reminder, Enable/Not now),
Microphone (voice/text-only). Refresh di langkah 1/4/5, back/forward
antar-langkah dan ke Welcome, draft localStorage tiap jawaban,
deep-link langsung ke langkah 3–7 tanpa jawaban, draft tamper
(goals/experience/daily/interests sampah + XSS text + duplikat),
draft kedaluwarsa, offline tengah alur + reload offline, 1440.

## Temuan & perbaikan (0 kritis, 0 tinggi, 3 sedang, 1 rendah)

### PF02-S1 (sedang) Deep-link bisa menyelesaikan onboarding kosong
Lompat langsung ke Microphone lalu "Use text-only learning" menandai
`completed: true` dengan goals/experience/interests kosong dan lanjut
ke Create account — plan kosong akan tersimpan ke akun baru. Plan
preview tanpa jawaban juga menampilkan level **B1** palsu (fallback).
Perbaikan: `firstMissingOnboardingStep()` — Plan footer menjadi
"Finish your answers first" menuju langkah yang kurang, finish di
Microphone mengarah ke langkah yang kurang, fallback level menjadi
"To be placed".

### PF02-S2 (sedang) Draft tersimpan tidak divalidasi nilainya
Draft tamper/stale dipercaya mentah: `dailyMinutes: 99999` tampil
"99999 min a day", experience sampah → B1, interests `<b>XSS</b>` +
duplikat tampil dan ikut terkirim ke server (React meng-escape, jadi
bukan XSS eksekusi). Perbaikan: `parseOnboardingDraft` hanya menerima
nilai sah onboarding (daftar cermin `onboardingOptions`, dijaga tes),
dedupe, dan draft yang mengaku completed tanpa jawaban wajib
diturunkan jadi belum selesai.

### PF02-S3 (sedang) Jam reminder hilang saat refresh
Pilih 21:00 di langkah Notifications, refresh → kembali 08:00 diam-diam
(pilihan tidak masuk draft; lalu patch signed-out `emptyState()` juga
mereset notificationPrefs). Perbaikan: reminderTime ikut draft
pre-account, dipulihkan ke notificationPrefs saat boot, dipertahankan
di patch signed-out, dan tidak ikut payload onboarding ke server.

### PF02-R1 (rendah) Tombol mic menjanjikan prompt izin yang tidak pernah muncul
"Continue to microphone permission" hanya menyimpan pilihan dan pindah
layar; izin OS baru diminta saat sesi voice + consent. Label diganti
"Continue with voice practice" (banner sudah jujur soal consent).

## Design (screenshot dilihat sendiri)
Konsisten playful premium: ilustrasi Leri kecil per langkah, ChoiceRow
berikon dengan state terpilih jelas, StepDots gradient, kartu plan
gradient violet-coral + 3D Leri trofi, chip interests rapi, kartu mic
deep-violet dengan waveform. Tidak flat/sempit/kosong; eyebrow
"STEP x OF 7" memang sengaja tidak dirender (label-light, StepDots
mewakili). 1440 tanpa overflow; panel brand kiri tetap.

## Bukti
- Screenshot (untracked) `apps/mobile/docs/screenshots/per-fitur/`:
  `02-onboarding-1-goal-390-light`, `-1-goal-all`, `-1-after-refresh`,
  `-2-experience-390-light`, `-3-daily-390-light`,
  `-4-interests-390-light`, `-4-interests-all`, `-5-plan-390-light`,
  `-5-plan-bottom`, `-6-notifications-390-light`,
  `-7-microphone-390-light`, `-finish-create-account`,
  `02-deeplink-Onboarding{Plan,Microphone,Notifications,Interests,Daily}`,
  `02-draft-tamper-plan`, `02-onboarding-1-goal-1440-light`,
  `02-onboarding-offline-reload`.
- Probe alur penuh pasca-perbaikan: FAILS 0; probe tamper/deep-link:
  plan tamper kini "To be placed / 10 min / Interests: Travel",
  finish-kosong diarahkan ke Goal, reminder 21:00 bertahan refresh.
- Tes regresi `apps/mobile/tests/pf02Onboarding.test.ts` 6 tes
  (`npm run test:pf02`, masuk `npm test`); `tsc --noEmit` hijau.
- Penyimpanan server onboarding dibuktikan ujung-ke-ujung di fitur 03
  (register → PUT /me/onboarding → bootstrap).

## Sisa jujur
- "Enable reminders" hanya mencatat preferensi; push notification dan
  izin OS belum ada (banner di layar menyatakannya).
- Daily minutes default 10 terpilih sejak awal (rekomendasi, bisa
  diganti) — bukan jawaban paksa.
- Perangkat fisik/iOS dan prompt izin mic native tidak diuji.
