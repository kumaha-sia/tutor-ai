# 65 — Push notifikasi + analitik produk: slice mobile

Tanggal: 2026-12-26. Implementasi mobile dari rencana
`63-push-notifikasi-analitik-rencana.md`. Hanya `apps/mobile` yang
diubah di slice ini; backend (`services/`) dan admin (`apps/admin`)
adalah slice terpisah. Belum commit/push, belum deploy.

## Kontrak yang dipakai

- `PUT /v1/me/push-devices` — `{provider:'expo', token, platform,
  deviceName?, appVersion?, locale?, timezone?}` registrasi/refresh.
- `DELETE /v1/me/push-devices/{id}` — cabut perangkat (logout).
- `GET /v1/me/push-status` — `{configured, providers, devices}`.
- `POST /v1/analytics/events` — `{events:[{eventId, eventName,
  properties}]}`, consent-gated di server dan klien.

Parser klien toleran terhadap variasi bentuk respons (id di
`id`/`deviceId`/`device.id`, devices tanpa token), tapi status yang
ditampilkan selalu dari respons nyata, bukan asumsi.

## Yang dibangun

### Dependensi & konfigurasi

- `expo-notifications@0.29.14` + `expo-constants@17.0.8` — versi
  persis dari `bundledNativeModules.json` Expo SDK 52.
- Plugin `expo-notifications` di `app.json` (ikon + warna brand) dan
  `android.permission.POST_NOTIFICATIONS`.
- ProjectId dibaca dari `Constants.expoConfig.extra.eas.projectId`
  (fallback `Constants.easConfig.projectId`). **Belum ada EAS
  projectId** di repo ini — lihat batas jujur di bawah.

### Push core murni — `src/data/pushCore.ts`

Tanpa import React Native/Expo, teruji unit:

- `resolvePushUiKind` — satu status jujur dari demo/platform/
  projectId/izin OS/konfigurasi server/registrasi device:
  `demo`, `web-unsupported`, `no-project-id`, `permission-denied`,
  `permission-undetermined`, `not-configured`, `ready`,
  `registered`, `error`, `unknown`. ProjectId kosong dilaporkan
  sebelum izin ditolak, supaya prompt OS tidak terbuang.
- `pushCopyKey` — copy bilingual ID/EN untuk setiap status
  (termasuk varian "device terdaftar tapi server belum konfigurasi").
- Validasi token Expo (`ExponentPushToken[...]`), pembangunan payload
  registrasi (trim + cap panjang + omit kosong), parsing
  push-status/device-id.
- Deep-link allowlist: `inbox`/`review`/`subscription`/`home`
  (dengan alias `notifications`, `vocabulary-review`, `plan`, …).
  Target di luar allowlist diabaikan total; `kind`/`notificationId`
  di luar pola aman dibuang.

### Wrapper native — `src/data/push.ts`

- Prompt izin OS hanya dari `requestPushPermission()`, yang hanya
  dipanggil `enablePushReminders()` saat pengguna menyalakan
  reminder di Notifications settings atau memilih "Aktifkan
  pengingat" di onboarding. Baca status, listener refresh token, dan
  listener tap tidak pernah mem-prompt.
- ProjectId kosong / web / demo: tidak ada prompt, status jujur
  ditampilkan, aplikasi tetap berfungsi, tidak ada nag berulang.
- Token Expo diambil dengan projectId, didaftarkan ke backend;
  hanya device id server yang disimpan lokal (secure store) untuk
  pencabutan saat logout — token tidak pernah dipersist.
- Token onboarding (sebelum ada akun) ditahan di memori saja dan
  didaftarkan tepat setelah sign-in. Setelah sign-in dengan reminder
  sudah aktif dan izin sudah granted, device didaftarkan ulang tanpa
  prompt baru (menangani pindah akun/rotasi token).
- Listener rotasi token (`addPushTokenListener`) mendaftarkan ulang
  diam-diam saat signed-in + reminder aktif.
- Logout: revoke device + flush analitik dibatasi 4 detik selagi sesi
  masih valid, lalu logout lokal selalu jalan. Sesi kedaluwarsa:
  gate analitik ditutup; device id lokal dipertahankan dan server
  yang memindahkan/membersihkan token pada sign-in berikutnya.
- Tap notifikasi (termasuk cold start) dinavigasikan hanya ke
  allowlist: inbox → Profile/Notifications, review →
  Learn/VocabularyReview, subscription → Profile/SubscriptionManage,
  home → Home. Tap sebelum sign-in ditahan dan diterapkan setelah
  masuk aplikasi.

### UI

- Notifications settings: toggle kategori nyata — Learning
  reminders, Recommendations, Subscription notices (preferensi
  server yang sudah ada), Product updates (marketing consent) —
  plus reminder time. Copy lama "push belum tersambung / belum
  dikirim" dihapus dari screen dan katalog; diganti status nyata
  dari `GET /v1/me/push-status` + izin OS device ini, di-refresh
  saat screen dibuka dan setelah enable.
- Onboarding notifications: memilih Aktifkan meminta izin OS saat
  itu juga (native); banner menjelaskan pengiriman juga bergantung
  kesiapan push server. Status tidak siap tidak memblokir onboarding.
- Design tidak diubah: SwitchRow/Chip/Banner yang sama.

### Analitik — `src/data/analyticsCore.ts` + `src/data/analytics.ts`

- Allowlist event: `app_opened`, `onboarding_completed`,
  `lesson_completed`, `voice_completed`, `paywall_viewed`,
  `checkout_started`, `notification_opened`.
- Hanya terkirim bila `analyticsConsent` aktif + signed-in + bukan
  demo; opt-out membuang queue seketika (sebelum round-trip server).
  Server tetap consent-gated sebagai lapis kedua.
- Properties terstruktur pendek dari allowlist kunci
  (`platform/locale/appVersion/lessonId/planId/surface/deepLink/
  kind/durationBucket/scoreBucket/firstCompletion/passed/source`),
  maks 8 kunci; string ber-spasi/`@`/terlalu panjang dibuang —
  teks bebas, transkrip, dan PII tidak bisa ikut. Durasi/skor
  dikirim sebagai bucket, bukan angka mentah.
- Queue in-memory maks 100 (tertua dibuang), batch 20 per POST,
  flush saat 10 event atau 15 detik; gagal kirim menahan batch untuk
  flush berikutnya dan tidak pernah mengganggu UX.
- Wiring aksi nyata: `app_opened` sekali per akun setelah bootstrap
  (hanya bila consent aktif), `onboarding_completed` setelah submit
  onboarding sukses, `lesson_completed` setelah lesson lulus
  (server-confirmed), `voice_completed` di layar hasil voice live
  (sekali per session), `paywall_viewed` di Plan overview/comparison,
  `checkout_started` setelah order checkout dibuat,
  `notification_opened` saat tap push.

### i18n

16 string baru ID/EN paritas di `src/i18n/strings.ts` (status push,
catatan onboarding, label kategori). 4 key copy lama dihapus dari
katalog EN+ID. Test i18n paritas tetap hijau.

## Bukti

- `npm run test:push` — 11/11 hijau: resolusi status, copy bilingual
  tiap status, ekstraksi projectId, validasi token/payload, parsing
  push-status, deep-link allowlist, allowlist event/property,
  consent gate + opt-out membuang queue, flush gagal menahan queue,
  queue bounded, dan audit wiring (endpoint kontrak, prompt hanya
  dari jalur enable, copy lama hilang, plugin + POST_NOTIFICATIONS).
  Terdaftar di `npm test`.
- `npm test` penuh — semua suite hijau (exit 0).
- `npm run typecheck` — hijau.
- `npx expo export --platform web` — hijau (bundle 1,65 MB).
- Screenshot Notifications settings ID + EN dari demo web export
  (status demo jujur + toggle kategori baru terlihat); disimpan di
  luar repo oleh agen pelaksana.

## Batas jujur

- **Belum ada EAS projectId / kredensial push.** Tanpa
  `extra.eas.projectId` (diisi `eas init`) build native menampilkan
  status `no-project-id` dan tidak meminta izin OS. APNs/FCM/Expo
  credentials juga belum disiapkan; pengiriman push nyata belum
  terbukti di device fisik.
- Registrasi token, prompt izin, rotasi token, dan tap deep-link
  belum teruji di device iOS/Android nyata — hanya logika murni +
  wiring yang teruji, dan bundle web yang terbukti tidak crash.
- Web tidak menerima push native; statusnya dinyatakan jujur dan
  inbox tetap jalan. Demo mode tidak mengirim push/analitik.
- `notification_opened` dari cold start bisa hilang bila consent
  analitik belum tersinkron saat tap diterima (gate tertutup);
  navigasi deep-link-nya tetap jalan.
- Toggle reminder mati tidak mencabut device (kategori lain masih
  boleh terkirim; server menghormati preferensi per kategori).
  Pencabutan terjadi saat logout.
- Queue analitik in-memory: event yang belum ter-flush hilang saat
  aplikasi ditutup paksa. Itu disengaja (privacy + kesederhanaan),
  bukan data hilang diam-diam dari server.
