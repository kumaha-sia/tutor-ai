# 57 — Gateway pembayaran lokal Rp49rb (Midtrans Snap)

Tanggal: 26 Des 2026. Keputusan Juragan: payment gateway lokal
Rp49.000/bulan; checkout diarahkan aman lewat web (catatan aturan
store: final jalur store saat rilis).

## Pilihan gateway: Midtrans, bukan Xendit

Riset dokumentasi resmi 26 Des 2026: di tiket Rp49.000 fee Xendit
jauh lebih mahal (processing fee tetap Rp4.000/transaksi semua
metode; VA total Rp13.000 = 26,5%), sedangkan Midtrans QRIS 0,7%
(±Rp343), e-wallet 1,5–2%, VA Rp4.000, kartu 2,9%+Rp2.000. Xendit
Invoice juga sudah legacy (diganti Payment Sessions). Adapter di
belakang interface `paymentAdapter` supaya gateway kedua bisa masuk
tanpa mengubah handler.

Catatan protokol penting: sejak 28 Okt 2026 `signature_key` webhook
Midtrans dihitung dengan **Signature Secret Key** terpisah dari
Server Key: `SHA512(order_id+status_code+gross_amount+secret)`,
gross_amount persis string diterima (`"49000.00"`).

## Yang dibangun

- Migrasi `0023_payment_gateway.sql`: `payment_gateway_configs`
  (environment sandbox/production, enabled, client key, Server Key +
  Signature Secret terenkripsi AES-GCM write-only ter-mask),
  `payment_orders` (order/invoice, status pending/paid/failed/
  expired/cancelled/refunded/partially_refunded, entitlement link),
  `payment_webhook_events` (dedupe payload hash), source entitlement
  `midtrans`.
- `POST /v1/me/subscription/checkout` {planId}: Premium
  Rp49.000/bulan atau Rp399.000/tahun dari tabel plans; membuat
  order lalu Snap transaction server-side (Basic Auth Server Key,
  tidak pernah ke klien), balas `checkoutUrl` redirect hosted
  (QRIS/e-wallet/VA/kartu). Belum dikonfigurasi admin → 503
  `PAYMENT_NOT_CONFIGURED` jujur.
- `GET /v1/me/subscription/orders/{id}` status order sendiri.
- `POST /v1/webhooks/payments/midtrans`: verifikasi signature,
  cek nominal persis order, idempoten (replay payload sama +
  transisi paid sekali di bawah row lock). Settlement/capture
  (status_code 200, fraud bukan challenge/deny) mengaktifkan/
  memperpanjang Premium dari akhir periode berjalan + grant detik
  voice + notifikasi + audit. Pending tidak mengaktifkan;
  expire/cancel/deny/failure jujur; refund penuh/chargeback
  mencabut entitlement order itu, parsial menandai
  partially_refunded tanpa mencabut.
- Admin: `GET/PUT /v1/admin/payment-gateway` (rotasi secret
  write-only), `GET /v1/admin/payments?status=` daftar transaksi,
  `POST /v1/admin/payments/{id}/refund` mengajukan refund ke Core
  API (`refund_key` idempoten), status final tetap dari webhook.
  Halaman Payments di admin dark premium: konfigurasi + transaksi +
  tombol refund.
- Mobile/web: tombol checkout nyata membuka checkoutUrl Midtrans
  lewat Linking; error 503 ditampilkan jujur; demo tetap simulasi
  berlabel. Invoice subscription kini dari payment_orders nyata.
- Recurring otomatis tidak tersedia QRIS/VA di kedua gateway
  (metode push); desain sekarang checkout manual tiap periode,
  auto-renew kartu/GoPay menyusul bila perlu.

## Bukti

- Fake Midtrans setia protokol di tes (Basic Auth, Snap 201,
  refund 200) + integrasi DB nyata `TestPaymentGatewayFlow`:
  503 sebelum konfigurasi → konfigurasi admin (secret tidak bocor
  di respons) → checkout 49000 → signature salah 403 → pending
  tidak mengaktifkan → settlement mengaktifkan tepat sekali
  (replay aman) → admin list → refund 202 → webhook refund
  mencabut → checkout tahunan 399000 → expire jujur.
- Suite Go penuh hijau dengan PostgreSQL lokal, admin build +
  test hijau, mobile tsc + unit hijau.

## Batas jujur

- Akun Midtrans dan kredensial asli (Server Key, Signature Secret,
  Client Key, aktivasi channel, tarif kategori digital, permission
  refund) tetap Juragan yang buat; belum terbukti ke sandbox asli.
- Webhook production butuh URL HTTPS publik didaftarkan di
  dashboard Midtrans (Settings → Configuration).
- Refund VA tidak didukung API Midtrans (manual); admin refund
  akan ditolak gateway untuk VA dan error ditampilkan jujur.
- Belum deploy InstaBox (develop VM sesuai arahan).
