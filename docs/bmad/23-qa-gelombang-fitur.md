# 23 — QA Mandiri Gelombang Fitur + Rilis APK v5 (BMad QA)

Tanggal: 24 Desember 2026. Peran: BMad QA mandiri atas backend doc 21
dan frontend doc 22. Metode: stack segar dibangun dari HEAD lokal —
PostgreSQL 17 baru, binary `api`/`seed`/`adminctl` dari
`services/api`, migrasi + seed, API di port lokal, **tanpa SMTP dan
tanpa key Gemini** (keadaan jujur yang akan ditemui pengguna hari
ini), kunci master/JWT tetap seperti produksi. Alur ditelusuri
API → DB (111 pemeriksaan otomatis: 88 alur utama + 23 probe tepi,
semua PASS sesudah perbaikan di §3), lalu mobile web export melawan
API yang sama ditelusuri di browser headless (screenshot
`screenshots-qa-23/`, biner lokal).

## 1. Inventaris fitur terbukti (UI/API → DB)

| Area | Terbukti |
|---|---|
| Auth | Register validasi 400+`details.fields` (password <10), duplikat ditolak, `emailVerified:false` + `verificationRequired:false` tanpa SMTP, login, refresh berotasi, reuse refresh mencabut family + sesi, logout/sesi (suite) |
| Pemulihan manual operator | Forgot → `503 EMAIL_NOT_CONFIGURED` sama untuk email ada/tidak (tanpa enumerasi); `adminctl issue-reset-code` → kode salah ditolak, kode benar reset ok, refresh lama 401, password lama gagal, kode tidak bisa dipakai ulang, kode tidak plaintext di DB; `issue-verify-code` → `emailVerified:true`; change-password; reauth token |
| Onboarding | Kontrak utuh roundtrip (goals[]/interests/pilihan notifikasi-mikrofon/timezone), `estimatedLevel` dari experience (elementary → A2) |
| Katalog + lesson | Courses/lessons metadata nyata, answer key tidak bocor di detail, start/step, semua salah → `passed:false` + penjelasan per soal dan tidak masuk `completedLessonIds`, benar → lulus + XP, complete idempoten (replay kunci sama XP tidak dobel), questionId asing ditolak jujur, bookmark/saved-vocabulary/writing-draft roundtrip + target fiktif 404 |
| Tutor teks + writing | Percakapan dibuat server dengan setup utuh + pesan pembuka skenario; kirim tanpa consent → `403 CONSENT_REQUIRED`; consent `ai_processing` tercatat; sesudah consent tanpa key → `503 SERVICE_UNAVAILABLE` jujur, tidak ada balasan tutor karangan, pesan learner tidak dobel; mode Pro untuk free → `403 PRO_REQUIRED`; end → summary server + XP 0 jujur untuk 0 turn; writing terlalu pendek 4xx, writing valid tanpa key → 503 jujur, `ai_usage_events` tetap 0 (tidak ada biaya karangan) |
| Assessment | 4 tipe + `availableAt` cooldown (placement +14 hari sesudah submit), attempt soal tanpa answer key, autosave semua jawaban, submit → skor/skillScores/estimatedLevel/XP server, submit kosong skor rendah jujur, results hanya hasil mandiri, review sesudah submit, abandon nyata |
| Katalog statis | Milestones definisi (auth) + `/me/milestones` value server 7 item; FAQ publik; legal terms/privacy publik berlabel draft `0.1-draft`, doc asing 404; pronunciation phrases |
| Subscription | Plans termasuk `premium-annual` $39.99; subscription free bentuk penuh + usage eksplisit; cancel saat free 422; admin grant → active; cancel beralasan → `cancelled` + `accessUntil`; uncancel → active |
| Privasi/support | Ekspor password salah ditolak; ekspor benar → 202 + status + unduh sekali pakai, unduh kedua 410, bundle tanpa hash password/token/password; ekspor kedua di hari sama dibatasi; support message terkirim + terbaca admin, user biasa ditolak; hapus akun password salah ditolak, benar → user hilang dari DB, login gagal, email sama bisa daftar ulang, tombstone audit tanpa PII |
| Notifikasi/progress | Inbox produsen nyata (welcome dll), mark-read + read-all; progress bentuk penuh (XP, completedLessonIds, minutesToday, skills, xpGoal milestone); history dari activity events (lesson+assessment); skill detail; PATCH /me nama+locale bertahan (regresi G6); preferences deep-merge tidak saling menghapus, kunci asing 400 |
| Kepemilikan | Conversation/assessment result/export milik user lain → 404 |
| Voice | Sesi voice tanpa key provider → 503 jujur (bukan sesi palsu) |
| UI mobile web | Welcome/sign-in/forgot 503 jujur + arahan kode manual, register → home data server (Pre-A1/0 XP user baru), Learning Path katalog nyata, lesson semua salah → "Not passed yet — 0%" + penjelasan, tutor consent dialog → sesudah setuju banner 503 provider belum dikonfigurasi + draft dipertahankan, progress, assessment center, subscription, plans tahunan + copy checkout belum ada, privacy/ekspor, help/FAQ, legal draft berlabel mencolok |

## 2. Suite

- Go penuh: `go test ./... -count=1` hijau (httpapi/platform/
  voiceprovider) dengan `TEST_DATABASE_URL` PostgreSQL lokal;
  `gofmt -l` kosong, `go vet ./...` bersih.
- Mobile: `tsc --noEmit` strict bersih; unit `test:errors` 7/7,
  `test:startup` 5/5, `test:voice` 8/8.
- Web export + Android release build sukses (APK §4).

## 3. Bug ditemukan + diperbaiki

**Kode manual operator tidak pernah bekerja bila
`ENCRYPTION_MASTER_KEY` tidak diisi.** Kode reset/verify di-HMAC
dengan master key; di dev tanpa env itu kunci dibuat acak per
proses, jadi kode yang dicetak `adminctl` (proses lain) hash-nya
tidak pernah cocok dengan proses API — reset selalu
`INVALID_CODE` tanpa petunjuk sebab. Ditemukan QA ini saat alur
reset manual pertama gagal, dibuktikan hilang sesudah API +
adminctl memakai kunci tetap yang sama (seperti `.env` produksi
InstaBox). Perbaikan: `Config.EncryptionKeyEphemeral` menandai
kunci per-proses dan `adminctl issue-*-code` menolak menerbitkan
kode dengan arahan jelas (commit `b8f85e2`), tes regresi
`TestEncryptionKeyEphemeralFlag`, dan penolakan itu sendiri
dibuktikan dari CLI. Di produksi kunci memang wajib, jadi jalur
operator di InstaBox tidak berubah — yang hilang hanya kegagalan
diam-diam di dev.

Tidak ada bug fungsional lain yang ditemukan dalam scope; tiga
kegagalan awal lain adalah asumsi skrip QA (milestones memang
butuh auth, nilai jawaban lesson/assessment adalah indeks opsi,
ekspor menjawab 202), bukan bug produk.

## 4. APK v5

`apps/mobile/dist/lerivo-preview-2026-12-24-v5.apk` (biner lokal,
gitignore), `assembleRelease` dengan
`EXPO_PUBLIC_API_URL=https://18080-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech/v1`.
Terverifikasi dari isi APK: URL InstaBox ter-embed di
`index.android.bundle` (tidak ada URL localhost QA), font ikon
`assets/fonts/ionicons.ttf` ter-embed native, 4 ABI
(arm64-v8a/armeabi-v7a/x86/x86_64), ukuran 70.885.030 byte,
SHA-256
`e589a99969de67c9a53902f1ffd95df4566eca7ac5be98225bde55738d07cb14`.

## 5. Deploy InstaBox: BELUM terjadi dari QA ini

Backend gelombang fitur **belum terdeploy** ke InstaBox. Bukti dari
luar sebelum mesin cooldown: `GET /v1/health` 200 tetapi
`GET /v1/faqs` 404 — yang jalan masih backend sebelum gelombang
fitur. Sesudah itu mesin masuk `machine_cooldown` (409) sampai
2026-12-24T04:57:57Z. Akses SSH/token InstaBox tidak tersedia di
konteks QA ini, jadi deploy + migrasi + seed + restart + verifikasi
endpoint baru dari luar **tidak diklaim**. Konsekuensi jujur: APK v5
menunjuk URL yang benar, tetapi fitur gelombang baru (milestones,
FAQ, legal, assessment mandiri, forgot 503, tutor teks) akan
menampilkan error jujur di HP sampai backend baru terdeploy.
Langkah deploy yang tersisa persis doc 16: salin binary
`api`/`seed`/`adminctl` HEAD ke `/data/workspace/lerivo/bin/`,
jalankan migrasi + seed dengan `.env` mesin, restart service
`lerivo-api`, lalu verifikasi dari luar (health, register,
milestones, faqs, legal, assessment types, forgot 503).

## 6. Batas jujur (tidak berubah dari doc 21/22)

- Email produksi belum ada (domain/SMTP/SPF/DKIM): forgot/resend
  503, reset/verify lewat kode manual operator.
- Key Gemini belum dimasukkan admin untuk `text_generation`
  (dan voice): tutor teks/writing/voice 503 jujur, belum terbukti
  ke provider asli dari QA ini (fake provider di suite Go).
- Checkout/IAP/restore, push, Azure, Cartesia, social sign-in:
  gelombang 8, UI menyatakan belum terhubung; cancel hanya nyata
  untuk manual grant.
- Konten starter A1 (6 lesson MCQ, 10 soal assessment) dan legal
  draft 0.1 berlabel; audio lesson belum ada (transkrip berlabel).
- APK v5 belum terbukti di HP fisik; yang terbukti isi APK +
  alur yang sama di mobile web melawan backend lokal.
- Biner (APK, screenshot, font) lokal; snapshot GitHub hanya teks.

## 7. Deploy InstaBox: SELESAI (24 Desember 2026, ±12:07 WIB)

§5 di atas sudah tidak berlaku. Backend HEAD lokal `6d79cb8`
terdeploy ke mesin InstaBox yang sama, URL publik tidak berubah:
`https://18080-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech`.
APK v5 (§4) sekarang menunjuk backend gelombang fitur yang nyata.

Yang dilakukan persis langkah §5:

- Binary `api`/`seed`/`adminctl` dibangun static linux/amd64 dari
  HEAD `6d79cb8` (`CGO_ENABLED=0`, `-trimpath -ldflags="-s -w"`),
  disalin ke `/data/workspace/lerivo/bin/`; SHA-256 di mesin cocok
  dengan lokal (api `0f1a1287…`, seed `97b1757a…`,
  adminctl `33ac35c4…`). Binary lama disimpan sebagai
  `lerivo-api.prev`/`lerivo-seed.prev` untuk rollback, dan nama
  service `lerivo-api`/`lerivo-seed`/`lerivo-adminctl` menunjuk
  binary baru yang sama.
- Service `lerivo-api` dihentikan, binary ditukar, lalu migrasi +
  seed dijalankan dengan `.env` mesin yang sudah ada (tidak ada
  secret baru, tidak ada secret di repo/chat): `migrate up ok`,
  `bootstrap admin created=false` (admin lama dipertahankan),
  `seed ok`. Service distart lagi, `active`, health lokal
  `127.0.0.1:18080/v1/health` 200.
- Mesin terbangun dari kunjungan URL (sebelum deploy health 200
  tetapi `/v1/faqs` 404 = backend lama, sesuai §5); tidak ada
  cooldown yang ditemui pada deploy ini.

Bukti verifikasi dari luar mesin (sesudah deploy):

| Pemeriksaan | Hasil |
|---|---|
| `GET /v1/health` | 200 `{"status":"ok"}` |
| `POST /v1/auth/register` (akun verifikasi sekali pakai) | 201 + access token, `emailVerified:false`, `verificationRequired:false` (tanpa SMTP, jujur) |
| `GET /v1/milestones` (auth) | 200, 7 item |
| `GET /v1/me/milestones` (auth) | 200, 7 item |
| `GET /v1/faqs` | 200, 7 item (sebelum deploy 404) |
| `GET /v1/legal/terms` + `/v1/legal/privacy` | 200, versi `0.1-draft` berlabel draft |
| `GET /v1/assessments/types` (auth) | 200, 4 tipe: placement, skill-check, lesson-quiz, periodic-review |
| `POST /v1/auth/forgot-password` | 503 `EMAIL_NOT_CONFIGURED` — "pengiriman email belum dikonfigurasi; hubungi operator untuk kode pemulihan manual" (dikonfirmasi 4×; percobaan pertama sempat koneksi putus di edge, pengulangan bersih) |

Batas jujur yang tetap berlaku: email produksi belum ada
(forgot/resend 503, reset/verify lewat kode manual operator
`adminctl` yang sekarang juga terdeploy di mesin), key Gemini
belum dimasukkan admin (tutor teks/writing/voice 503 jujur),
checkout/IAP/push belum ada, legal masih draft 0.1, APK v5 belum
terbukti di HP fisik, dan InstaBox gratis tetap bisa
pause/cooldown (kunjungan URL membangunkan idle pause; ini rumah
pengujian, bukan produksi 24 jam). Satu akun verifikasi
`deploy-verify-*@example.com` tertinggal di DB mesin dari
pemeriksaan register di atas.
