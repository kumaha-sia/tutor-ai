# 67 — QA independen adversarial: push + analitik (slice 63–66)

Tanggal: 2026-12-26. QA tidak percaya laporan dev 64–66: stack VM
nyata dijalankan ulang, kontrak diprobe dari luar (HTTP + SQL +
browser), angka admin dibandingkan seed yang dihitung sendiri.
Belum commit/push, belum deploy InstaBox.

## Stack yang dijalankan

- PostgreSQL portable sebagai `nobody`. Cluster bersama di
  127.0.0.1:55432 mati di tengah QA karena `/tmp` tmpfs 512 MB
  penuh 100% (data dir bersama 398 MB) dan gagal recovery
  (`could not extend file ... No space left on device`). QA
  pindah ke instance sendiri di `/dev/shm/qa67` port 55467
  (binari `~/workspace/tools/postgres`), DB `lerivo_qa67` +
  `lerivo_qa67_test`. Bukti sebelum pindah (delivery sent,
  invalid token, opt-out recheck, export tanpa token) tetap
  dicatat di bawah; probe kunci diulang di stack bersih.
- Backend Go dari working tree: `api migrate` + `seed`
  (bootstrap admin), `ADDR=127.0.0.1:18097`,
  `EXPO_PUSH_BASE_URL=http://127.0.0.1:18098` ke fake Expo
  lokal setia protokol (ticket ok / `DeviceNotRegistered` /
  receipt ok), kunci JWT/enkripsi dev tetap.
- Admin: `npm run build` (dist), disajikan statis + proxy
  `/v1` ke backend nyata, login admin sungguhan.
- Mobile: `expo export --platform web` dengan
  `EXPO_PUBLIC_API_URL=http://127.0.0.1:18097`, login learner
  sungguhan lewat UI, navigasi Profile → Notifications →
  Settings.
- Artefak probe: `~/workspace/tools/qa67-run/` (probe*.py/.out,
  seed_cohort.sql, shot-*.js, log fake Expo).

## Temuan + fix (diperbaiki langsung, belum commit)

1. **Property analitik mobile dibuang diam-diam.** Mobile
   (doc 65) mengirim `platform/locale/appVersion/surface/kind/
   deepLink/firstCompletion/passed`; backend menerima 202 tapi
   hanya menyimpan allowlist lama, jadi event kehilangan
   konteks tanpa sinyal. Bukti: `notification_opened` dengan
   ketujuh kunci tersimpan hanya `{plan, level, source}`.
   Fix `analytics.go`: kunci terstruktur itu ikut disimpan
   (validasi token pendek yang sama; boolean disimpan
   `"true"/"false"`, string selain itu ditolak 400). Property
   di luar allowlist (`email`, teks bebas) tetap dibuang dan
   tidak pernah tersimpan — diverifikasi ulang live:
   tersimpan `{kind, locale, passed:"true", surface, deepLink,
   platform, appVersion, firstCompletion:"false"}`, email/
   freeText tidak ada di DB. Asersi tes dev yang mengunci
   perilaku lama diperbarui.
2. **`tokenLast4` Expo memuat kurung tutup** (`"111]"`), bukan
   4 karakter token. Fix `push.go` helper `pushTokenLast4`
   (isi token), dipakai di DB + respons; live sesudah fix:
   `"1111"`. Asersi tes diperbarui (`"en-1"`).

Tidak ada bug fungsional lain yang ditemukan; sisanya lolos
probe di bawah apa adanya.

## Bukti probe (hasil nyata, bukan klaim dev)

### Kontrak push-devices / push-status

- Tanpa auth: push-status, analytics events, admin analytics
  semua 401; learner ke admin analytics 403.
- Status segar jujur: `configured:false, providers:[],
  providerDetails expo_push/fcm enabled:false ready:false`,
  preferensi default semua on, reminderTime 19:00.
- Validasi: token invalid 400, token Expo + provider fcm 400,
  token native + provider expo 400, platform web 400.
- Registrasi Expo + FCM native 200, `configured:false` selama
  provider belum ready; token utuh tidak muncul di respons
  registrasi/status (cek substring), DB hanya ciphertext +
  hash + last4.
- Token sama registrasi user B → pindah pemilik (A devices
  kosong, id sama). A DELETE device B → 200 `{revoked:true}`
  tapi device B tetap aktif (tanpa oracle); id malformed/
  tidak ada juga 200 sama.
- Cap 10: registrasi 12 device → tepat 10 aktif, tertua
  revoked. Permission `denied` → enabled false; `enabled:false`
  dihormati; keduanya tidak menerima delivery.
- FCM di-enable admin tanpa key/model placeholder →
  `enabled:true, ready:false, configured:false` (jujur).
  API key FCM bukan service-account JSON → 422 (dua varian).
- Logout mencabut device sesi itu (status revoked, access
  lama 401).

### Delivery, opt-out, belum konfigurasi

- Provider mati + grant premium: inbox subscription tetap
  masuk, delivery `skipped/not_configured` (tidak diklaim
  terkirim, tidak retroaktif).
- Reminder lazy: reminderTime 00:01 Asia/Jakarta → GET inbox
  membuat reminder sekali, GET kedua tidak dobel (dedupe);
  delivery-nya `skipped/not_configured`.
- Expo di-enable (fake lokal): grant → worker mengirim payload
  `{to, title, body, sound, data:{kind, notificationId}}`
  (tanpa email/PII) → delivery `sent`, attempts 1→2 sesudah
  retry `expo unreachable` (backoff nyata), ticket
  `ticket-qa67-1`, receipt `pending`.
- Token `INVALIDTOKEN` → ticket `DeviceNotRegistered` →
  delivery `failed`, device `invalid` + enabled false di
  push-status.
- Opt-out subscription sesudah enqueue → retry berikutnya
  `skipped/opted_out` (dicek ulang saat kirim). Grant saat
  opt-out: inbox masuk, tidak ada delivery baru.
- Product/export notification tanpa marketing consent: tidak
  ada delivery walau preferensi productUpdates default true.
- Export data (bundle di DB): `pushDevices` metadata +
  `analyticsEvents` ada, token utuh tidak ada
  (`position(token)=0` untuk tiga user).

### Analitik events + consent

- Tanpa consent 403 `CONSENT_REQUIRED`; grant → 202; cabut
  consent → 403 lagi; re-grant → jalan.
- Bentuk wire mobile `{eventId,eventName,properties}` diterima;
  replay idempotencyKey → `accepted:0, duplicates:2`.
- Ditolak utuh 400: nama event tak dikenal, email di property
  tersimpan, teks bebas, property numerik, level `Z9`, batch
  kosong, batch 51, tanpa idempotencyKey. Body >64 KiB → 413.
- Property di luar allowlist dibuang tidak disimpan (lihat
  fix 1 untuk kunci mobile yang kini disimpan).

### Admin analytics vs seed nyata

Seed SQL sendiri: 6 learner daftar 2026-12-18 (onboarding
selesai 4, lesson selesai 3, voice ended 2, payment paid 1 +
entitlement premium), daily_activity D1 3 orang, D7 2 orang;
2 learner lama 2026-11-20 (D30: 1 kembali).

- `days=30` sebelum probe lain: funnel persis
  **6 → 4 → 3 → 2 → 1**, premiumActive 1, konversi benar.
- Retensi: D1 3/6 = 0.5, D7 2/8 = 0.25 (kohort lama ikut
  eligible, sesuai definisi), D30 eligible 2 retained 1
  `rate:null, suppressed:true`.
- Daily series 30 hari: 12-18 registered 6/active 6, 12-19
  active 3/lesson 3, 12-20 voice 2, 12-21 premiumPaid 1,
  12-25 active 2 — semua cocok seed.
- `days` 0/366/abc/-1 → 400; tanpa days → default 30.
- UI admin (build produksi, backend nyata): funnel 8
  terdaftar (6 kohort + 2 probe), 4/3/2/1, premium aktif 2
  tampil 200% dengan catatan historis tertulis, retensi
  50%/25%/Disembunyikan, event counts, push devices 16/aktif
  12, skipped 2. Providers: Expo "Nonaktif / kill switch",
  FCM enabled-tanpa-key "Kredensial belum diatur".

### Mobile UI nyata

Login learner ke backend, inbox berisi 4 notifikasi nyata
(welcome, premium, reminder, export), Settings: toggle
Learning reminders / Recommendations / Subscription notices /
Product updates (marketing, off) + reminder time chips +
copy jujur "Push notifications need the iOS or Android app;
this web version cannot receive them. In-app notifications
still work here."

## Suite hijau

- Backend: `gofmt -l` bersih, `go vet ./internal/httpapi/`
  bersih, `go test ./...` dengan `TEST_DATABASE_URL`
  PostgreSQL QA (55467) semua paket ok (httpapi 35,3 dtk).
- Admin: `npm test` 32/32, `npm run build` hijau
  (JS 304,61 kB / gzip 94,33 kB).
- Mobile: `npm run test:push` 11/11, `npm run typecheck`
  hijau, `npm test` penuh exit 0 (218 cek), web export hijau.

## Screenshot

- `docs/bmad/screenshots-67/67-analytics-admin-real.png`
  (admin Analytics, backend + seed nyata — bukan fake API)
- `docs/bmad/screenshots-67/67-providers-push.png`
- `docs/bmad/screenshots-67/67-mobile-notifications-inbox.png`
- `docs/bmad/screenshots-67/67-mobile-notifications-settings.png`

Folder `screenshots-*/` gitignored di repo ini.

## Batas jujur

- Push nyata belum pernah terkirim: tidak ada EAS projectId,
  kredensial APNs/FCM/Expo, atau device fisik; bukti delivery
  hanya fake Expo setia protokol + worker/retry/invalid nyata.
  FCM send path tidak diprobe live di QA ini (hanya validasi
  key + ready jujur); protokol FCM bersandar tes dev.
- Scheduler reminder diprobe lewat jalur lazy inbox (evaluator
  + dedupe sama); tick background 30 dtk terbukti dari worker
  delivery, bukan dari reminder terjadwal murni.
- Premium aktif di funnel bukan kohort (snapshot kini) sehingga
  >100% dari premium terbayar mungkin; UI menampilkannya apa
  adanya dengan catatan — disadari, bukan bug.
- Reminder time di luar chip UI (mis. 00:01 dari API) tidak
  terwakili pilihan chip mobile; nilai server tetap dihormati.
- Cluster PostgreSQL bersama 55432 masih mati (tmpfs penuh)
  saat QA selesai; instance QA 55467 dimatikan sesudahnya.
  Siapa pun yang butuh 55432 harus membersihkan `/tmp` dulu.
- Belum commit/push/deploy; perubahan QA hanya
  `analytics.go`, `push.go`, `push_analytics_test.go`, dokumen
  ini, dan screenshot (gitignored).
