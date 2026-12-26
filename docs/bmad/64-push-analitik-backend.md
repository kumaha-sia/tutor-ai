# 64 — Push notifikasi + analitik: backend (services/api)

Tanggal: 2026-12-26. Implementasi backend dari rencana
`63-push-notifikasi-analitik-rencana.md`. Hanya `services/api`
(+ openapi); `apps/` tidak disentuh slice ini. Belum deploy,
belum commit/push.

## Migrasi 0024 (`0024_push_analytics.sql`)

- `push_devices`: token terenkripsi AES-GCM (`token_ciphertext`) +
  `token_hash` unik + `token_last4`; provider `expo|fcm`, platform
  `ios|android`, permission `granted|denied|undetermined`,
  `enabled`, status `active|revoked|invalid`, `session_id` (FK
  auth_sessions, SET NULL), `device_name`/`app_version` metadata.
  FK user cascade.
- `push_deliveries` outbox: satu baris per notifikasi × perangkat,
  `dedupe_key` unik (`<notificationId>:<deviceId>`), status
  `pending|sending|sent|failed|skipped` + `skip_reason`, attempts,
  `next_attempt_at`, `claimed_at`, `provider_ticket_id`,
  `receipt_status` (`''|pending|ok|error`), `last_error`, `sent_at`.
  FK notification/device/user cascade.
- `analytics_events`: allowlist nama event ditegakkan CHECK di DB,
  unik `(user_id, idempotency_key)`, `properties` jsonb terbatas.
  FK user cascade.
- `notifications`: kind baru `streak|review|payment` +
  `dedupe_key` dengan unique index parsial per pengguna.
- `learner_profiles.onboarding_completed_at`: diisi saat transisi
  pertama ke `selesai` (COALESCE, tidak pernah mundur). Baris lama
  yang sudah selesai dibiarkan NULL — waktunya tidak diketahui,
  funnel membaca status ATAU kolom ini.
- Seed `provider_configs` capability `push_notifications`:
  `expo_push` prioritas 1 model `expo-push`, `fcm` prioritas 2
  model `firebase-project` (placeholder), keduanya `enabled=false`,
  cost 1 micro-USD/pesan, budget harian 1.000.000, `reject`.

## Provider push

Interface `pushSender` di `Server` (`Send` + `Receipt`); tes inject
fake, produksi `httpPushSender` (`push_providers.go`):

- **Expo Push**: POST `/--/api/v2/push/send` (array satu pesan,
  `data:{kind,notificationId}`), access token opsional sebagai
  Bearer bila admin mengisi api key. Ticket `DeviceNotRegistered`
  → perangkat `invalid`; `MessageRateExceeded`/429/5xx → retry.
  Receipt via `/--/api/v2/push/getReceipts`; receipt
  `DeviceNotRegistered` juga menonaktifkan perangkat.
- **FCM HTTP v1**: api key admin = service-account JSON utuh
  (divalidasi saat `PUT .../api-key`: `client_email` +
  `private_key` RSA; selain itu 422). OAuth JWT RS256
  (scope `firebase.messaging`, aud = `token_uri`, wajib https di
  production), access token di-cache per service account.
  `model` = Firebase project id; bila `project_id` di JSON tidak
  sama dengan model, kirim gagal terminal (salah konfigurasi).
  POST `/v1/projects/{model}/messages:send`; `UNREGISTERED` (atau
  `INVALID_ARGUMENT` soal registration token) → `invalid`;
  `QUOTA_EXCEEDED|UNAVAILABLE|INTERNAL`/429/5xx → retry. FCM tidak
  punya receipt API: `receipt_status='ok'` sesudah diterima.
- Base URL override `EXPO_PUSH_BASE_URL` / `FCM_BASE_URL` hanya
  dibaca non-production (`platform.LoadConfig`), sama seperti
  override provider lain.
- Ready jujur di admin list (`adapterRegistered=true` untuk
  keduanya): expo ready bila `enabled`; fcm ready bila `enabled` +
  key terisi + model bukan placeholder `firebase-project`.
  `readyForLive` tetap false (bukan provider voice).
- Pagar budget harian ditegakkan worker lewat
  `provider_daily_spend` (spend dicatat sebelum kirim, konservatif
  saat retry): habis → delivery `skipped/budget_exceeded`.

## Endpoint

- `PUT /v1/me/push-devices` `{token, provider?, platform,
  permission?, enabled?, deviceName?, appVersion?, locale?,
  timezone?}`. Provider ditebak dari bentuk token bila kosong dan
  wajib cocok bila diisi (Expo token harus `expo`, token native
  harus `fcm`); format token divalidasi. Idempoten per token hash;
  token yang sama pindah ke pengguna yang login terakhir (termasuk
  menghidupkan lagi status revoked/invalid). Cap 10 perangkat aktif
  per pengguna, tertua di-revoke. `timezone` valid ikut menyinkron
  `learner_profiles.timezone`. Respons tidak pernah memuat token:
  `{id, provider, platform, permission, enabled, status, deviceName,
  appVersion, tokenLast4, lastSeenAt, configured, pushConfigured}`
  (`configured` = provider perangkat ini ready).
- `DELETE /v1/me/push-devices/{id}`: selalu `200 {id, revoked:true}`
  — id milik orang lain/tidak ada/malformed tidak bisa dibedakan
  (tanpa oracle). Delivery pending perangkat itu dibatalkan
  (`skipped/device_revoked`).
- `GET /v1/me/push-status`: `{configured, providers:[providerKey
  yang ready], providerDetails:[{providerKey,enabled,ready}],
  devices:[metadata sendiri tanpa token, status≠revoked],
  preferences:{reminders,recommendations,subscription,
  productUpdates,reminderTime}}`.
- `POST /v1/analytics/events`: batch 1–50, body maks 64 KiB
  (413 `PAYLOAD_TOO_LARGE`), consent analytics terkini wajib
  (403 `CONSENT_REQUIRED` bila belum/dicabut/policy basi), rate
  limit 120/menit/pengguna. Nama event allowlist: `app_opened,
  onboarding_started, onboarding_completed, lesson_started,
  lesson_completed, voice_started, voice_completed, paywall_viewed,
  checkout_started, premium_activated, review_completed,
  notification_opened`. Property yang **disimpan** hanya
  `level` (CEFR valid), `lessonSlug`, `plan`, `provider`,
  `durationBucket`, `scoreBucket`, `source`, semuanya string token
  pendek `^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,63}$` — email/teks
  bebas/PII di property tersimpan menolak seluruh batch (400).
  Alias wire klien mobile diterima: `eventId`→idempotencyKey,
  `eventName`→name, `lessonId`→lessonSlug, `planId`→plan; property
  di luar allowlist **dibuang, tidak disimpan** (bukan ditolak —
  deviasi sadar demi kompatibilitas klien, privasi tetap terjaga
  karena tidak pernah tersimpan). Timestamp selalu server;
  replay idempotencyKey dihitung `duplicates`. Respons
  `202 {accepted, duplicates}`.
- `GET /v1/admin/analytics?days=30` (1–365, khusus admin).
  Jendela = `days` hari kalender UTC termasuk hari ini.
  - `funnel`: kohort learner terdaftar dalam jendela, dihitung
    dari tabel operasional: `registered → onboardingCompleted`
    (status selesai / `onboarding_completed_at`) `→
    lessonCompleted` (`lesson_progress` selesai) `→
    voiceCompleted` (voice `ended|cutoff` > 0 detik) `→
    premiumPaid` (`payment_orders.paid_at` ada, bukan refunded),
    plus `premiumActive` snapshot kini dan `steps[]` dengan
    konversi dari langkah sebelumnya/dari registered.
  - `retention.d1|d7|d30` (+ `buckets[]`): exact-day dari
    `daily_activity` terhadap tanggal daftar UTC; kohort = learner
    yang hari ke-N-nya jatuh dalam jendela (daftar di
    `[from−N, hari ini−N]`), jadi D30 bermakna juga pada days=30.
    `rate` disupresi (`null`, `suppressed:true`) bila eligible < 5.
  - `events[]`: count + distinct users per nama allowlist dalam
    jendela (nol tetap tampil), kunci `name` dan `eventName`.
  - `daily[]` (= `dailySeries[]`): per tanggal `registered`,
    `activeUsers` (daily_activity, tanggal lokal learner),
    `analyticsEvents`, `lessonCompleted`, `voiceCompleted`,
    `premiumPaid` (pengguna unik/hari, UTC).
  - `push`: `configured`, `providers`, `deliveriesByStatus`
    (= `byStatus`), `byProvider`, `byKind`, `skipReasons`,
    `receiptErrors`, `devices` (total), `activeDevices`,
    `deviceCounts`. Plus `generatedAt`, `days`, `window`, `notes`
    kejujuran denominator.

## notify(), scheduler, worker

- `notify()`/`notifyDeduped()` (method Server): inbox selalu
  dibuat dalam bahasa tersimpan penerima; delivery di-enqueue di
  transaksi yang sama per perangkat aktif+enabled+permission
  granted, sesuai kategori: reminder/streak/review →
  `reminders`; recommendation → `reminders` DAN `recommendations`;
  subscription/payment → `subscription`; product →
  `productUpdates` + marketing consent terkini. Kategori mati =
  tidak ada delivery. Provider belum ready = delivery
  `skipped/not_configured` (tercatat, tidak diklaim terkirim,
  tidak dikirim retroaktif saat admin enable belakangan).
  Default preferensi yang belum pernah ditulis: semua kategori on,
  `reminderTime` 19:00.
- Payment webhook settlement/refund memakai kind `payment` +
  dedupe per order; grant admin tetap `subscription`. Keduanya
  otomatis ikut push lewat notify().
- Scheduler di tick `StartBackground` 30 detik yang sama:
  `schedulePushNotifications` → `processPushDeliveries` →
  `processPushReceipts`. Reminder pada/lewat `reminderTime` di
  timezone learner, sekali per hari lokal (dedupe
  `reminder:<tanggal lokal>`), hanya bila goal hari ini belum
  tercapai (goal dari preferences, fallback
  `daily_target_minutes` profil, lalu 20 menit; bukti dari
  `learning_activity_events` sejak awal hari lokal).
  Streak-at-risk (streak ≥ 2, kemarin aktif, hari ini belum)
  menggantikan reminder generik (`streak:<tanggal>`); review due
  (`vocabulary_reviews.due_at ≤ now`, > 0) adalah nudge terpisah
  di jam yang sama (`review:<tanggal>`), juga bila goal tercapai.
  Jalur lazy `maybeDailyReminder` saat inbox dibaca memakai
  evaluator + dedupe yang sama persis, jadi tidak pernah dobel
  dengan scheduler.
- Worker claim `SKIP LOCKED` maks 50/tick, claim basi > 5 menit
  diambil alih; preferensi/consent/perangkat/konfigurasi dicek
  ulang saat kirim (opt-out sesudah enqueue → `skipped/opted_out`;
  perangkat pindah pemilik → `skipped/device_moved`). Retry
  backoff 1/2/4/8 menit, maks 5 attempt, lalu `failed`. Receipt
  Expo dicek mulai 1 menit sesudah kirim, diulang tiap 15 menit
  sampai final.
- Logout, cabut satu sesi, dan cabut semua sesi lain mencabut
  perangkat push sesi terkait + membatalkan delivery pending-nya.
  Ganti/reset password belum mencabut perangkat (sesi dicabut,
  perangkat berhenti menerima hanya sesudah token invalid/
  registrasi ulang) — batas yang diketahui.

## Privacy

- Export data menyertakan `pushDevices` (metadata + last4, tanpa
  token) dan `analyticsEvents`; manifest `contents` diperbarui.
- Hapus akun: FK cascade menghapus device/delivery/event/inbox.
- Purge retensi (sweep jam-an yang sama): analytics > 180 hari,
  deliveries > 90 hari, perangkat revoked/invalid > 30 hari.
- Token/kredensial tidak masuk log, error, audit, atau respons;
  `last_error` delivery hanya kode provider.

## Bukti tes

PostgreSQL nyata lokal 127.0.0.1:55432 + fake Expo/FCM setia
protokol (`push_analytics_test.go`, 7 tes): lifecycle device
(validasi, pindah pemilik, cap 10, delete tanpa oracle, logout),
worker (not-configured, grant→delivery, opt-out sebelum/sesudah
enqueue, retry backoff, invalid, receipt invalid, product+
marketing consent, payment webhook→delivery tepat sekali, budget
exceeded), scheduler (reminder timezone + dedupe tick/lazy,
belum jamnya, goal tercapai, streak, review, opt-out, timezone
lain), analitik (consent, allowlist, PII ditolak, replay, batch/
body cap, cabut consent, onboarding_completed_at), admin
analytics (funnel/retensi/supresi/event/seri/push dari seed
nyata, days invalid, non-admin 403), protokol Expo+FCM (ticket,
receipt, OAuth JWT RS256 + cache token, UNREGISTERED, key invalid
422), privacy (export tanpa token, purge, hapus akun cascade).
`gofmt -l` kosong, `go vet ./...` bersih, `go test ./...` lolos
dengan `TEST_DATABASE_URL` PostgreSQL lokal.

## Batas jujur

- Belum ada provider push nyata yang terkonfigurasi: seed disabled,
  delivery akan `skipped/not_configured` sampai admin enable expo
  dan/atau mengisi project id + service account FCM. Belum pernah
  terkirim ke perangkat fisik; bukti hanya fake setia protokol.
- Scheduler memindai maks 1000 learner/tick urut `created_at`;
  di atas itu pengguna berikutnya belum terevaluasi (perlu
  partisi/kursor sebelum skala itu). Evaluasi per pengguna
  beberapa query kecil tiap tick untuk yang reminder-nya on.
- Latensi push sampai ~30 detik (tick worker), bukan instan.
- Retensi memakai tanggal daftar UTC vs `daily_activity` tanggal
  lokal learner: selisih zona bisa menggeser exact-day ±1 untuk
  sebagian pengguna.
- Funnel langkah sesudah registered tidak dibatasi waktu sesudah
  daftar (kohort jendela, capaian kapan pun sampai kini), dan
  `premiumPaid` menghitung order yang pernah paid walau kemudian
  partially refunded.
- Event analitik klien yang property-nya di luar allowlist
  dibuang diam-diam (dihitung accepted), bukan ditolak.
