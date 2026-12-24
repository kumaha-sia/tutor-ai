# 22 — Implementasi Frontend Gelombang Fitur (mobile ↔ backend nyata)

Tanggal: 2026-12-24. Peran: BMad Dev Frontend. Acuan: audit 19, rencana 20,
kontrak backend 21 (terutama §5 catatan FE). Desain playful premium yang
sudah disetujui tidak diubah bahasanya; ikon/judul perbaikan v4 tidak regresi.

## Ringkasan

Seluruh fitur mobile kini tersambung ke backend gelombang fitur apa adanya:
bentuk server adalah kebenaran, tambalan default klien/parsial dari audit 19
dihapus (bukan ditambal lagi), layar 404 lama tersambung, dan tiga keadaan
"belum dikonfigurasi" (SMTP email, key Gemini teks, consent AI) ditampilkan
dengan copy jujur — bukan toast endpoint tidak ditemukan dan bukan sukses palsu.

## Tambalan klien yang dihapus

- `estimatedLevel` karangan klien (Pre-A1/B1), asumsi "absen = terverifikasi".
- Progress menit/skill/gems lokal: seri mingguan/bulanan, skill evidence/
  nextStep, dan hitungan milestone kini dari server; `gems` diganti nama
  `milestonesEarned` di seluruh UI (label gems menyesatkan).
- Metadata lesson karangan ("Grammar · 5 min · 20 XP", benefits plan sintesis).
- Usage tutor alias: `tutorMinutesUsed/Limit` tidak lagi ditampilkan sebagai
  menit; usage eksplisit server (pesan teks/hari, writing feedback/hari,
  voice menit/periode, assessment unlimited).
- Onboarding subset + retry parsial + timezone hardcode `Asia/Jakarta`:
  kontrak utuh (goals, experience, dailyMinutes, interests, pilihan
  notifikasi/mikrofon, completed, timezone perangkat).
- Bookmark/draft lokal → server (bootstrap memuat bookmark; draft writing
  dimuat dari server saat layar dibuka).
- Notifikasi kosmetik → inbox produsen nyata server; error tandai-baca
  ditampilkan, tidak ditelan.
- Breakdown assessment klien → `skillScores`, strengths/priorities,
  `xpEarned`, `scoringNote`, `submittedLate` dari server.
- XP/history/conversation/skill mutasi lokal di mode API (termasuk toast
  "+20 XP" tutor palsu): semua dari respons server; mutasi lokal demo-only.
- Learning Path fiktif (journey karangan hanya di demo berlabel), header
  vocabulary hardcode, badge "Coming Soon", copy basi (native audio module,
  CEFR A2–B2, janji interests), retensi audio replay 30-days/until-deleted
  (audio tidak disimpan; yang disimpan transkrip — dinyatakan apa adanya).
- `SamplePlayer` pura-pura memutar audio → pembaca transkrip berlabel
  "Transcript only — lesson audio is not available yet".

## Layar tersambung / diperbaiki

- **Auth**: verify-email hanya menggerbangi bila server
  `verificationRequired:true`; forgot `503 EMAIL_NOT_CONFIGURED` → keadaan
  "Email delivery is not set up yet" + jalur kode manual operator (tidak
  mengklaim terkirim); reset email+code; SessionSecurity reauth nyata +
  change-password nyata + status verifikasi jujur; kebijakan password
  selaras server (≥10 karakter); marketing consent tercatat.
- **Home/Learn**: Achievements dari `listMyMilestones()`; Learning Path dari
  katalog server (node current dari lesson in-progress/belum selesai,
  subtitle level · selesai/total · Pro, filter dari katalog nyata);
  lesson wajib jawab semua soal, hasil `passed:false` tetap di player
  dengan penjelasan per soal + coba lagi (tidak pernah masuk LessonComplete);
  lock Pro selaras server; vocabulary header dari data kata; writing
  feedback consent/503 jujur + `wordCount` server.
- **Tutor**: percakapan teks dibuat/dimuat di server dengan setup utuh
  pilihan user, pesan pembuka server, kirim/regenerate (tanpa duplikasi
  pesan learner)/end dengan summary+XP server; `403 CONSENT_REQUIRED` →
  dialog persetujuan lalu retry tanpa duplikasi bubble; 503 tanpa key →
  banner jujur, draft dipertahankan; saran balasan dari `scenario.hints`;
  mode Pro terkunci untuk free selaras server; recent text bisa dilanjutkan,
  item voice tidak membuka kirim pesan; pronunciation phrases dari
  repository; reconnect mengecek health nyata; voice create mengirim
  `modeId/scenarioId` + `correctionStyle`.
- **Assessment**: cooldown `availableAt` per tipe, deadline server +
  auto-submit saat habis (pause tidak menghentikan deadline), abandon
  nyata, hasil/review dimuat by-id bila state kosong, `pairs` matching di
  review, transkrip listening berlabel, jawaban spoken-typed berlabel
  rubric-scored.
- **Subscription**: plan tahunan `premium-annual` $39.99 `recommended`
  dari server, manfaat/limit dari server (badge hardcode dihapus), cancel
  beralasan dengan `accessUntil` respons, uncancel, usage eksplisit tanpa
  "Used up" palsu untuk unlimited, label "(demo)" hanya di demo, checkout
  dinyatakan belum ada (tidak ada charge).
- **Progress/Profile**: milestone & skill detail server (trend null → []),
  tab "All time" tidak lagi menyamar seri bulanan, growth 0 tidak tampil
  "+0%", Edit Profile (G6) menampilkan field error server, tema tersimpan
  server + diterapkan, consent AI/analytics/marketing tercatat server,
  ekspor data berpassword → status → unduh bundle sekali pakai (410
  ditangani), hapus akun berpassword, support nyata terkirim ke server,
  report diarahkan ke support message (target umum ditolak validasi),
  legal draft berlabel mencolok, entri Assessments dari Progress.

## Bukti (2026-12-24, backend lokal)

- `npx tsc --noEmit` (strict, tsconfig existing): bersih.
- Unit: `test:errors` 7/7 (copy error jujur baru), `test:startup` 5/5,
  `test:voice` 8/8.
- `expo export --platform web` dan `--platform android` melawan
  `EXPO_PUBLIC_API_URL=http://127.0.0.1:18081/v1`: sukses.
- Web export dijalankan melawan backend lokal (PostgreSQL lokal, migrate +
  seed, akun uji buatan sendiri): register → home Pre-A1/0 XP nyata,
  forgot 503 jujur, Learning Path katalog nyata, lesson semua salah →
  "Not passed yet — 0%" + penjelasan per soal, tutor teks consent gate →
  persetujuan → 503 provider belum dikonfigurasi, progress/assessment/
  plans tahunan/privacy ekspor dialog. Screenshot:
  `docs/bmad/screenshots-fe-22/`.
- Kontrak server diverifikasi lewat probe HTTP nyata sebelum menulis FE
  (bentuk JSON register/onboarding/progress/subscription/katalog/lesson/
  bookmark/draft/assessment/milestone/FAQ/legal/phrases/conversation/
  consent/support/cancel-uncancel/ekspor/reauth/preferences).

## Batas jujur

- Email SMTP belum dikonfigurasi: verify/forgot/reset memakai kode manual
  operator (`adminctl issue-*-code`); UI menyatakan itu, tidak mengklaim
  email terkirim.
- Key Gemini teks belum dimasukkan admin: tutor teks & writing feedback
  belum terbukti ke provider asli; yang terbukti adalah alur consent,
  percakapan server, dan error 503 jujur. Tidak memakai fake provider
  untuk mengklaim sukses.
- Checkout/IAP, push notification, Azure pronunciation, Cartesia TTS,
  social sign-in: gelombang 8; UI menyatakan belum terhubung.
- Konten starter A1 (1 course, 6 lesson) dan legal `0.1-draft` berlabel.
- Audio lesson/TTS model belum ada: transkrip berlabel, bukan pemutar palsu.
- Ekspor data di native memakai share sheet (bundle JSON), di web unduh
  file; token sekali pakai.
- State remote: commit lokal saja, belum push (tidak diklaim sebaliknya).
