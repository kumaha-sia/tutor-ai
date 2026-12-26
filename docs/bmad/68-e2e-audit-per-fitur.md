# 68 — E2E, Review, dan Audit Menyeluruh per Fitur

Tanggal: 26 Desember 2026. Metode BMad banyak agent di VM: empat audit
read-only paralel (learner inti; voice/speech; subscription/admin;
profile/push/analitik/keamanan) menjalankan stack nyata
(backend Go + PostgreSQL + web/admin + fake provider setia protokol),
lalu empat agent Dev memperbaiki per area dan membangun suite e2e terpadu,
lalu integrasi diulang dari tree bersih.

## Suite e2e terpadu (baru)

`e2e/run.sh` sekali jalan: PostgreSQL portable, build api+adminctl+
fakegemini, migrate+seed+impor kurikulum A1–C1+create admin, fake
Midtrans/Expo/Gemini-text, export web learner + build admin, gateway
meniru deploy (learner `/`, admin `/admin/`, proxy `/v1` + WebSocket),
Playwright Chromium 36 tes berlabel jujur `[UI]`/`[API]`, teardown
otomatis. Job CI `e2e` ditambahkan ke `.github/workflows/api.yml`
(file workflow tidak ikut snapshot connector; lihat catatan state).

Hasil integrasi final di VM:

- `bash e2e/run.sh` → **36/36 passed**, exit 0.
- `go test -p 1 ./...` dengan PostgreSQL nyata → semua package ok
  (satu ekspektasi tes lama `analytics-v1/marketing-v1` diperbarui ke v2).
- Mobile `tsc --noEmit` + `npm test` penuh → hijau.
- Admin `npm test` 34/34 + `npm run build` → hijau.
- `gofmt -l` kosong, `go vet ./...` bersih.

## Temuan dan perbaikan per fitur

### Auth / age gate 16+
Teruji: DOB kurang sehari dari 16 ditolak, tepat 16 diterima, duplikat
409, refresh reuse mencabut family, rate limit 429. Perbaikan: bahasa
welcome mengikuti Accept-Language register; proof-curl menyertakan DOB.

### Onboarding
Temuan: goals/interests sampah diterima server. Perbaikan: allowlist +
dedupe server, data lama dibersihkan saat dibaca.

### Home / adaptive
Temuan: rekomendasi bisa menyertakan lesson di atas level; tanpa gating
antar-level. Perbaikan: gating konservatif server-side (course di atas
estimated level terkunci sampai assessment level sebelumnya lulus atau
placement menempatkan; progress existing di-grandfather), rekomendasi
tidak melewati unlocked rank, FE menampilkan banner + jalur assessment.

### Learn / kurikulum A1–C1
Temuan: metadata course hampa, semua `vocabularyIds` kosong, limit
pronunciation phrases diabaikan. Perbaikan: field authoring
outcome/topics/prerequisites/vocabulary per lesson diisi untuk 60 lesson
(60/60 kata per level ter-cover), importer menulisnya, phrases
menghormati limit + cursor.

### Lesson
Temuan: complete jawaban kosong mengungkap kunci + mencatat bukti mastery
0. Perbaikan: jawaban unik kurang dari jumlah soal → 422, tanpa kunci,
tanpa activity/mastery/XP.

### Assessment
Teruji 9 tipe, grading server, cooldown placement, anti-farm XP.
Sisa jujur: level-* bisa diulang untuk farming mastery dari bank sama;
spoken diketik berlabel jujur.

### Voice live
Temuan: kill switch per-provider tidak memutus sesi aktif bila provider
lain enabled; cabut recording consent tidak memutus sesi. Perbaikan:
registry per provider + heartbeat/reaper memutus sesi provider nonaktif;
cabut consent memutus sesi user; consent dicek sebelum routing provider.

### Tutor teks / writing
Temuan: writing tidak masuk progress; consent text tidak akurat.
Perbaikan: writing rubric score (tanpa skor karangan bila provider tak
memberi), activity/mastery/XP sekali sehari; policy v2 akurat EN+ID.

### Vocabulary / SRS
Teruji SM-2, replay idempoten, lapse, mastery. Event
`review_completed` kini benar-benar dikirim mobile.

### Pronunciation / TTS
Label tetap **"Skor pelafalan"** dengan sub-skor tampil. Temuan: skor
tidak masuk progress; reaper budget melepas ke capability salah.
Perbaikan: evidence berskor + XP sekali sehari (skor ≥60), reaper
melepas ke capability asal, consent sebelum 503 provider.

### Progress
Mastery 7 skill dari bukti nyata, null bila belum ada bukti. Kini
pronunciation/writing ikut menjadi bukti.

### Subscription / gateway Midtrans
Temuan tinggi: refund order perpanjangan mencabut seluruh Premium;
renewal menggandakan kuota voice bulan berjalan. Sedang: idempotency
retry 500, settlement setelah expire ditelan, partial refund tanpa
nominal mencabut penuh, refund admin tak teraudit/bisa dobel, renew
plan sama tak bisa dari UI, payments admin tanpa pagination.
Semua diperbaiki + regression test: segment per-order, grant kuota
idempoten, retry aman, late settlement mengaktifkan + audit, refund
parsial diakumulasi, state `refund_requested` teraudit, tombol
Renew/Perpanjang, pagination/search/422, overview pendapatan nyata,
nominal webhook eksak, signature constant-time, host checkout
allowlist, copy plan A1–C1.

### Profile / i18n / tema
Default light terkonfirmasi; toggle ID/EN sinkron. Perbaikan default
notifikasi satu sumber (19:00, productUpdates off), consent marketing
menulis preferensi.

### Notifications / push
Temuan tinggi: payload push tanpa deepLink sehingga tap tidak pernah
navigasi. Perbaikan: deepLink per kind + tes kontrak; kind `system`
transaksional tidak digerbangi marketing; produsen recommendation dari
adaptive; scheduler rotasi adil; timezone kosong tidak lagi reminder
UTC; ikon inbox lengkap.

### Analitik / consent
Copy "anonymous" tidak akurat → pseudonim terikat akun; enum nilai
property dikunci; policy terlokalisasi; lima event yang tak pernah
dikirim kini punya produsen mobile. Policy analytics/marketing naik
v2: pengguna lama opt-in ulang (disengaja).

### Admin
Overview kini pendapatan nyata; payments pagination/search; provider
label jujur; curriculum/analytics/audit/support teruji e2e. Sisa:
support read-only, MFA belum ada, form provider generik untuk push.

## Batas jujur

- Provider asli (OpenAI/Deepgram/Azure/Cartesia/Midtrans/Expo/FCM)
  belum smoke test dengan kredensial Juragan; bukti = fake setia
  protokol. Gemini Live pernah terbukti 24 Des.
- Perangkat fisik Android/iOS belum diuji putaran ini; iOS modul audio
  belum ada. Push fisik/APNs/FCM live belum terkirim.
- InstaBox masih build lama (deploy terblokir gerbang jaringan);
  develop/test di VM sesuai arahan Juragan.
- Konten lesson masih MCQ untuk listening/speaking/writing; belum
  sertifikasi CEFR eksternal.
- Consent v2 (recording/ai-processing/analytics/marketing) tidak
  carry over dari v1; pengguna lama re-consent/opt-in ulang.
