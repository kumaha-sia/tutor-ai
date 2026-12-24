# 21 — Implementasi Backend Gelombang Fitur (BMad Dev Backend)

Tanggal: 24 Desember 2026. Implementasi seluruh gelombang backend
rencana `20-rencana-implementasi-fitur.md` (gelombang 0–7 sisi
backend; gelombang 8 tetap gerbang pihak ketiga). Mobile tidak
diubah; catatan kontrak untuk Dev FE di §5.

## 1. Migrasi + seed

- `0005_catalog_static`: milestones/user_milestones/faqs/
  legal_documents/pronunciation_phrases + seed (7 milestone, 7 FAQ
  jawaban disesuaikan fakta, legal `0.1-draft` berlabel draft,
  4 frasa).
- `0006_auth_recovery`: `users.locale/email_verified_at`,
  `learner_profiles.estimated_level/answers`, `auth_codes`
  (HMAC hash), `email_outbox` (payload AES-GCM), `reauth_tokens`.
- `0007_text_tutor`: text_conversations/text_messages/
  ai_usage_events (+response untuk idempotency writing), consent
  `ai_processing`, baris provider `text_generation/gemini_text`
  (model `gemini-2.5-flash`, estimasi $0.002/request, pagar $5/hari,
  reject).
- `0008_assessments`: types/questions/attempts/answers + seed
  4 tipe/10 soal starter (berlabel starter, bukan kurikulum final).
- `0009_privacy_subscription`: plans tagline/benefits/limits/
  recommended + `premium-annual` $39.99 (benefits hanya yang
  ditegakkan), entitlements cancelled_at/cancel_reason/source store,
  export_requests, learning_activity_events, support_messages,
  metadata course/lesson, lesson_progress step/started_at,
  lesson_blocks, metadata jujur seed A1.
- Seed Go diselaraskan (plan tahunan, provider teks, metadata
  course/lesson untuk DB segar). Migrasi down 0009→0005 lalu up
  terbukti di PostgreSQL lokal.

## 2. Endpoint selesai (baru)

Katalog statis: `GET /milestones`, `GET /me/milestones` (value
server + achievedAt, evaluasi malas + notifikasi sekali),
`GET /faqs` publik, `GET /legal/{terms|privacy}` publik (selain itu
404), `GET /pronunciation/phrases`.

Pemulihan akun: `POST /auth/verify-email`, `.../verify-email/resend`,
`POST /auth/forgot-password`, `POST /auth/reset-password`
({email, code|token, newPassword}; semua sesi dicabut),
`POST /auth/change-password` (sesi lain dicabut), `POST /auth/reauth`
(token sekali pakai 10 menit). Kode 6 digit HMAC-hash, verify 15
menit/reset 30 menit, maks 5 percobaan lalu hangus, resend cooldown
60 detik + maks 5/hari, kode baru menghanguskan lama. Outbox selalu
ditulis (payload terenkripsi, dihapus sesudah terkirim); sender SMTP
stdlib STARTTLS hanya bila `EMAIL_DELIVERY=smtp` + `SMTP_*` lengkap.
Tanpa SMTP: forgot/resend `503 EMAIL_NOT_CONFIGURED` (tanpa
enumerasi), `verificationRequired:false`, aplikasi tidak digerbangi,
tidak ada klaim terkirim. Jalur manual operator nyata:
`adminctl issue-reset-code|issue-verify-code <email>` mencetak kode
sekali pakai sekali di terminal, teraudit tanpa kode.

Tutor teks + writing: `POST /conversations` (setup utuh tersimpan,
mode Pro `403 PRO_REQUIRED`, pesan pembuka skenario, idempoten),
`POST /conversations/{id}/messages` (konteks skenario+level+setup,
JSON model divalidasi + 1 retry perbaikan lalu 502, regenerate tanpa
duplikasi pesan learner, idempoten), `GET /conversations/{id}`,
`POST /conversations/{id}/end` (summary deterministik, +20 XP sekali
bila ≥3 pesan learner, history+milestone), `POST /writing/feedback`
(10–500 kata, wordCount server, idempoten). Provider:
`text_generation/gemini_text` di provider_configs, key terenkripsi
write-only via admin API yang sama, pagar biaya harian reservasi
estimasi per request (alias admin `costPerRequestMicroUsd`), token
usage asli dicatat `ai_usage_events`, kuota harian free 30 pesan/10
writing, premium 300/100, rate 20/menit, consent `ai_processing`
(`403 CONSENT_REQUIRED` + kind/policy). Tanpa key: `503
SERVICE_UNAVAILABLE` jujur; budget habis `503
PROVIDER_BUDGET_EXHAUSTED`. Dev override `GEMINI_API_KEY` berlaku
juga untuk gemini_text; `GEMINI_TEXT_BASE_URL` dev/test saja.

Assessment: `GET /assessments/types` (+availableAt cooldown),
`POST /assessments/attempts` (satu aktif per tipe, deadline server,
soal tanpa answer key, matching left/right terpisah acak
deterministik), `PUT .../answers/{qid}` autosave, `POST .../submit`
(skor deterministik + rubrik terbuka berlabel, skillScores/
strengths/priorities nyata, estimatedLevel diperbarui untuk
placement/periodic-review, +30 XP sekali, submittedLate jujur,
idempoten), `POST .../abandon`, `GET /assessments/results` (hanya
mandiri; lesson-check turunan dihentikan), `GET .../results/{id}`,
`GET .../results/{id}/review` (answer key hanya di sini, milik
sendiri, sesudah submit).

Subscription: `GET /plans` bentuk penuh (tagline/benefits/limits/
recommended/priceLabel, tahunan $39.99), `GET /me/subscription`
bentuk penuh (status free|active|cancelled, billingSource label
manusia, renewalDate/accessUntil, usage voice+teks+assessment nyata
tidak diduplikasi, invoices []), `POST /me/subscription/cancel`
{reason?} (free 422; manual grant cancelled akses sampai ends_at,
alasan tersimpan, notifikasi+audit, idempoten; sumber store masa
depan pending_store+manageUrl), `POST /me/subscription/uncancel`.
Plan tahunan memberi grant voice bulanan (top-up idempoten).

Privasi/support: `POST /me/data-export` {password|reauthToken}
(maks 1/hari, bundle JSON lengkap tanpa secret, notifikasi),
`GET /me/data-export/{id}`, `GET /me/data-export/{id}/download?token=`
(sekali pakai, 7 hari, 410 sesudah dipakai/kedaluwarsa, attachment
JSON), `DELETE /me` {password|reauthToken, confirm:true} (tutup sesi
voice aktif, hard delete cascade satu transaksi, tombstone audit
hash id tanpa PII, email sama bisa daftar ulang), `POST
/support/messages`, `GET /admin/support/messages`.

Penyelarasan kontrak: `PATCH /me` {name, locale} → UserProfile
(emailVerified/verificationRequired/avatarInitials/estimatedLevel
nyata di semua respons sesi + GET /me); preferences deep-merge per
bagian + validasi enum/kunci asing 400+fields (toggle
aiProcessingConsent menulis consent nyata); onboarding kontrak utuh
tersimpan (goals[]/experience/interests/pilihan notifikasi-mikrofon,
estimatedLevel dari experience); progress bentuk penuh dari
learning_activity_events (menit hari/minggu/bulan, speaking+growth,
sessions, wordsLearned, avgScore, xpGoal milestone berikut, skills
dari bukti + trend/evidence/nextStep, completedLessonIds/
inProgressLessonId/lessonStep); `POST /me/lessons/{id}/start`,
`PUT .../step`, `POST .../complete` (skor server, <70 tidak selesai,
non-MCQ XP sekali, idempoten) + metadata course/lesson nyata
(outcome/topics/skills/icon/prerequisites, kind/skill/duration/
xpReward/vocabularyIds/blocks) + gating Pro server di lesson/attempt/
voice/tutor; notifikasi produsen nyata (welcome, milestone, ekspor
siap, subscription, pengingat harian malas sesuai preference+tz);
`GET /me/bookmarks`, `GET /me/writing-drafts/{id}` terbaca;
saved-vocabulary id tak dikenal 404; bookmark/draft/report-lesson
memvalidasi target; history dari activity events (durasi/judul/skor
nyata, filter type); conversations gabungan teks+voice judul
skenario nyata; voice session menyimpan setup mode/skenario dan
memasukkannya ke prompt + XP/history sesi ≥60 detik (+10 sekali);
validasi auth/profil 400 `VALIDATION_ERROR` + `details.fields`
(kebijakan password tetap ≥10, copy mobile menyusul FE);
`GET /me/skills/{skill}`.

## 3. Tes

`services/api/internal/httpapi/waves_test.go` (8 tes gelombang) +
suite lama, semua hijau di PostgreSQL 17 lokal:
`go test ./... -count=1` ok (httpapi/platform/voiceprovider),
`gofmt -l` kosong, `go vet ./...` bersih. Fake provider teks
(generateContent stand-in) + fake mail sender membuktikan alur
outbox→kode→verify/reset dan tutor/writing tanpa key asli; jalur
tanpa key/SMTP membuktikan penolakan jujur 503. Kepemilikan orang
lain 404, idempotency, cooldown, budget fence, kuota, brute-force
kode, bundle tanpa secret (grep), hard delete per tabel + tombstone
diuji. OpenAPI diperbarui (82 path).

## 4. Batas jujur

- Email produksi belum ada: butuh domain+mailbox/provider SMTP+
  SPF/DKIM/DMARC dari Juragan. Sampai itu ada forgot/resend 503 dan
  reset manual operator adalah jalurnya (UI harus menyatakan itu).
- Tutor teks/writing butuh key Gemini dimasukkan admin untuk
  `text_generation` (sekali lagi, jalur resmi terenkripsi); belum
  terbukti terhadap Gemini asli — terbukti terhadap fake provider
  dengan bentuk API generateContent yang sama. Biaya per request
  adalah estimasi konfigurasi; token asli tercatat untuk rekonsiliasi.
- Checkout/IAP/restore/webhook store, push, Azure, Cartesia, social,
  OpenAI/LiveKit: gelombang 8, belum ada; cancel hanya nyata untuk
  manual grant, tidak mengklaim membatalkan di store. Hapus akun
  tidak membatalkan langganan store masa depan (UI wajib menyatakan
  saat store ada).
- Konten starter: 6 lesson MCQ A1, 10 soal assessment, legal draft
  0.1 belum final. Blok lesson non-MCQ menunggu konten (keputusan
  #3); lesson_blocks siap menampungnya.
- Ekspor dibangun sinkron in-process (skala saat ini), bukan worker
  terpisah; status endpoint tetap kontraknya.
- Rate limit + registry voice tetap per-instance (satu instance).

## 5. Catatan kontrak untuk Dev FE (mobile belum diubah)

1. B5 reset harus mengirim `{email, code, newPassword}` (backend
   masih menerima `token` sebagai alias kode, tetapi email wajib).
2. Respons sesi/`GET /me` kini membawa `emailVerified` +
   `verificationRequired` nyata: hapus asumsi "absen = terverifikasi";
   masuk B3 hanya bila verificationRequired; B4 tangani 503
   EMAIL_NOT_CONFIGURED dengan arahan operator.
3. Password ≥10 karakter (backend dipertahankan): selaraskan
   validasi+copy B2; error validasi kini 400 + `details.fields`.
4. Onboarding bentuk kontrak diterima utuh — retry subset di
   `submitOnboarding` bisa dihapus; timezone dari device.
5. `GET /assessments/results` tidak lagi berisi lesson-check turunan.
6. Usage subscription: `tutorMinutes*` kini = pesan teks hari ini/
   limit harian (bukan menit voice); field eksplisit
   `textMessagesUsedToday/LimitPerDay`, `writingFeedback*`,
   `assessmentsUnlimited:true` (limit 0 = tanpa batas, bukan habis).
7. Cancel menerima `{reason}` dan mengembalikan
   `{status, accessUntil, manageUrl}`; uncancel tersedia.
8. Ekspor: POST butuh password/reauthToken, respons membawa
   downloadToken + downloadPath; unduh `?token=` sekali pakai.
   Delete butuh `{password, confirm:true}` (sudah sesuai klien).
9. Consent AI: pesan/feedback pertama bisa 403 CONSENT_REQUIRED
   {kind:"ai_processing", policyText} — minta consent lalu POST
   /me/consents; toggle G11 aiProcessingConsent sudah terhubung.
10. Progress/catalog/subscription kini bentuk penuh: normalisasi
    subset klien bisa dihapus bertahap; `gems` = milestonesEarned.
11. Voice create menerima `{modeId, scenarioId}` — kirim setup D2/D8
    agar skenario masuk prompt dan judul percakapan nyata.
