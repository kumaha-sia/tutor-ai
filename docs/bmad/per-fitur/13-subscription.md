# Per-fitur 13 — Subscription (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG), Chromium 390×844 + 1440×900,
light + dark (tema Dark dipilih via Appearance; default light
terkonfirmasi walau sistem dark). Tidak deploy, tidak push,
screenshot untracked. User Free, Premium Monthly (grant manual),
Premium Annual (grant manual) ditelusuri ujung-ke-ujung
backend+DB: Plans, Compare, Checkout (+plan sampah, +free),
Manage, Usage, Cancellation (dialog, klik ganda, refresh, back),
cancel/uncancel API berulang, gating Pro server (mode Interview:
Free 403 PRO_REQUIRED, Premium 201, cancelled tetap 201),
offline reload (snapshot + banner, daftar plan error jujur,
online pulih), harga server $4.99/$39.99, free 10 menit.

## Temuan & perbaikan (0 tinggi, 4 sedang, 4 rendah)

### PF13-S1 (sedang) Kuota tahunan tidak konsisten dengan janji 300/bulan
Grant tahunan top-up bulanan, tapi `resetDate` = akhir entitlement
("Voice quota resets 24 Dec 2027"), sisa detik bulan sebelumnya
terakumulasi tanpa batas melewati limit yang diiklankan, dan
`voiceMinutesUsed` kumulatif terhadap limit 300 (bulan ke-2 pasti
melewati). Perbaikan server: sisa tak terpakai kedaluwarsa saat
rollover bulan (adjust ledger idempoten, reservasi aktif tidak
tersentuh), reset = tanggal 1 bulan berikutnya (dibatasi akhir
entitlement) di subscription/usage/error kuota/sesi voice, used =
settle bulan berjalan saja. Terbukti: usage annual kini
"resets 1 Jan 2027", 300 left; tes Go mensimulasikan bulan lalu
(grant backdate + settle 60 menit) → available tepat 18000,
used 0.

### PF13-S2 (sedang) Refresh sesudah cancel menampilkan form cancel lagi
Layar Cancellation sesudah dibatalkan (refresh/deep-link)
menampilkan form pembatalan lagi dan kehilangan tanggal akses
(`renewalDate` null saat cancelled → "end of this period").
Perbaikan: keadaan "Cancellation already confirmed" + tanggal
dari `accessUntil` + tombol undo langsung di layar itu.

### PF13-S3 (sedang) Menu Change plan/Restore purchase palsu untuk grant manual
User Premium via grant manual melihat "Change plan — Upgrade or
downgrade" dan "Restore purchase" padahal checkout/IAP tidak ada;
klik restore hanya toast penolakan. Perbaikan: di mode API semua
plan hanya satu baris jujur "See all plans — Checkout is not
available yet; nothing to restore" (demo tetap punya menu preview).

### PF13-S4 (sedang) Checkout free + fiksi cancel-checkout
Deep-link `#/Checkout?planId=free` merender "$0.00 / free",
"Billing interval: Every month / free". Tombol "Cancel checkout"
di mode API masuk layar "Checkout cancelled" seolah ada checkout,
dan copy-nya menyuruh user Premium "Keep practising on Free".
Perbaikan: free → banner jujur "Free needs no checkout"; mode API
tombolnya "Back to plans"; copy cancelled sadar-plan.

### PF13-R1..R4 (rendah)
- R1 Badge "Best value" + tagline "Best value, billed yearly"
  duplikat. Migration 0017: tagline "Billed yearly — save 33% vs
  monthly" (hanya nilai seed yang dikenal).
- R2 Penamaan Pro vs Premium campur di layar subscription
  (plan bernama Premium). Semua copy layar ini kini Premium;
  benefits server "Pro tutor modes" → "Premium tutor modes"
  (migration 0017).
- R3 Notifikasi grant menampilkan slug + RFC3339 mentah
  ("Your premium-annual plan is active until 2027-12-24T00:00:00Z").
  Kini nama plan + tanggal.
- R4 Baris Subscription di Profile menampilkan slug mentah
  "premium · cancelled" — diperbaiki di fitur 14.

## Design (screenshot dilihat sendiri)

390 light: hero gradien violet-coral + Leri 3D trofi, kartu
statistik limit, kartu plan (annual hero gradien), compare tabel
rapi tanpa overflow, usage kartu soft + badge sisa. 1440 dark:
navy ink, kartu terbaca, overflow 0. Playful premium, tidak
flat/sempit; penolakan checkout jujur dan jelas. Catatan kecil:
tombol footer checkout disabled terlihat seperti gradien aktif
pucat, dan nama/harga plan berulang 3× di checkout — diterima
sebagai penegasan sebelum bayar, tidak diubah.

## Bukti

- Screenshot (untracked): `13-plans-390-light`,
  `13-compare-390-light`, `13-checkout-390-light`,
  `13-checkout-sampah-390-light`, `13-manage-free/pro/cancelled-390-light`,
  `13-usage-free/pro-390-light`, `13-cancel-390-light`,
  `13-cancel-dialog-390-light`, `13-cancelled-390-light`,
  `13-plans-1440-dark`, `13-manage-1440-dark`,
  `13-plans-offline-390-light`, `13fix-usage-annual-390-light`,
  `13fix-manage-390-light`, `13fix-checkout-free-390-light`,
  `13fix-cancelled-refresh-390-light`, `13fix-plans-390-light`.
- Verifikasi ulang sesudah rebuild stack: reset annual 1 Jan 2027;
  tagline/benefits baru dari API; manage tanpa menu palsu;
  checkout free jujur; cancel → refresh = already-confirmed +
  undo → status server active lagi; nol pageerror.
- Tes regresi: Go `pf13_test.go` (harga, gating 403, reset
  bulanan, notifikasi manusiawi, kedaluwarsa rollover) —
  `go test ./...` hijau. Mobile `tests/pf13Subscription.test.ts`
  4 tes; `tsc` hijau; `npm test` penuh hijau 24 suite.

## Sisa jujur

- Checkout/IAP + verifikasi receipt belum terhubung: tidak ada
  pembayaran yang bisa diambil, Premium hanya via grant operator;
  UI menyatakan itu di Plans/Checkout/Manage.
- Grant manual plan bulanan dengan `until` jauh (>1 bulan) hanya
  memberi satu grant 300 menit untuk seluruh masa grant (top-up
  bulanan hanya untuk interval tahunan); operator harus memberi
  grant bulanan per bulan. Store subscription nanti membuat
  entitlement per periode.
- Invoice/receipt selalu kosong sampai checkout ada; dinyatakan
  apa adanya di Manage.
