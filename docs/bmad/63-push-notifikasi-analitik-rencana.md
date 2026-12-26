# 63 — Push notifikasi + analitik produk (rencana BMad)

Tanggal: 2026-12-26. Pilihan Juragan: push notifikasi + analitik,
develop di VM, belum deploy InstaBox.

## Temuan awal

- Inbox notifikasi, preferensi `notifications.reminders /
  recommendations / subscription / productUpdates / reminderTime`,
  timezone learner, dan consent analytics/marketing sudah nyata.
- Copy mobile masih jujur bahwa push belum dikirim dan izin OS belum
  diminta; belum ada token perangkat, scheduler, atau provider push.
- Analitik produk belum ada sebagai event terstruktur. Data
  operasional nyata sudah ada: users, onboarding status,
  lesson_progress, learning_activity_events, daily_activity,
  voice_sessions, payment_orders, entitlements.
- Admin dark premium sudah punya overview/providers/payments;
  analitik ditambah sebagai halaman sendiri, bukan KPI karangan.

## Keputusan

1. Provider push di belakang interface server: Expo Push untuk token
   `ExponentPushToken[...]`, FCM HTTP v1 untuk token native Android.
   Konfigurasi lewat provider_configs capability
   `push_notifications` (key terenkripsi admin, seed disabled).
   Belum enable/key yang wajib = delivery `skipped/not_configured`,
   inbox tetap jalan, UI menyatakan jujur.
2. Token perangkat tidak pernah tampil lagi ke klien/admin: disimpan
   terenkripsi + hash unik + last4 untuk audit. Registrasi idempoten,
   token yang sama pindah ke pengguna yang login terakhir, logout/
   opt-out mencabut token perangkat itu.
3. Scheduler background 30 detik yang sama: reminder harian pada jam
   pilihan di timezone learner (sekali per hari lokal, hanya bila
   goal belum tercapai), streak-at-risk, review due, payment/
   subscription dari event nyata. Dedupe key per pengguna/kind/hari
   lokal atau per order; delivery outbox claim/retry/backoff,
   token invalid dinonaktifkan.
4. Preferensi dihormati per kategori: reminders (reminder/streak/
   review), subscription (payment), productUpdates hanya dengan
   marketing consent. Inbox dan push memakai judul/body terlokalisasi
   yang sama.
5. Analitik privacy-respecting: event client hanya bila analytics
   consent aktif saat event diterima; allowlist nama + property
   pendek terstruktur, tanpa isi suara/transkrip/teks bebas/email.
   Funnel + retensi admin dihitung dari tabel operasional nyata
   (bukan hanya event client), dengan denominator dan catatan
   historis jujur.
6. Export data menyertakan perangkat push (metadata tanpa token) dan
   event analitik pengguna; hapus akun menghapus keduanya (FK cascade
   + purge eksplisit bila perlu). Retensi event analitik dibatasi.

## Kontrak

- `PUT /v1/me/push-devices` registrasi/refresh token.
- `DELETE /v1/me/push-devices/{id}` cabut perangkat.
- `GET /v1/me/push-status` status konfigurasi + perangkat sendiri.
- `POST /v1/analytics/events` batch allowlist, consent-gated.
- `GET /v1/admin/analytics?days=30` funnel, retensi, event counts,
  push delivery aggregates.
- Mobile: expo-notifications + expo-constants, izin OS hanya saat
  pengguna mengaktifkan reminder, deep link notifikasi ke inbox/
  review/subscription, event analitik terstruktur dari aksi nyata.
- Admin: halaman Analytics dark premium + label provider push.

## Bukti yang wajib

Fake Expo/FCM setia protokol + PostgreSQL nyata: registrasi,
opt-out, reminder timezone/dedupe, streak/review/payment, retry,
invalid token, belum konfigurasi; event consent/allowlist/PII
ditolak; funnel/retensi dari seed nyata; mobile/admin typecheck,
unit, build/export; screenshot admin + mobile settings.
