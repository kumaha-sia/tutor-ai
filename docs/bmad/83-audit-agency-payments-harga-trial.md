# 83 — Audit agency_agents: refund_key persisten, dedupe webhook kanonis, harga sesudah trial (31 Des 2026)

Brief: slice perbaikan dari audit agency_agents, commit lokal saja
(tidak push/deploy). Batas Free/Premium dan keputusan trial/speaking
(7 hari trial sejak daftar, tanpa kartu/tagihan otomatis, speaking
butuh akun) tidak diubah.

## Temuan (sebelum perbaikan)

1. **Refund kedua sesudah timeout.** `midtransAdapter.Refund` membuat
   `refund_key` acak per panggilan (`time.Now().UnixNano()`). Bila
   gateway memproses refund tetapi responsnya timeout/gagal sampai
   ke kita, state dikembalikan ke `paid` dan retry admin mengirim
   key baru — gateway melihatnya sebagai refund lain, bukan duplikat.
2. **Dedupe webhook dari raw bytes.** `payment_webhook_events`
   di-dedupe oleh `payload_hash = SHA512(raw)`. Replay notifikasi
   yang sama dengan urutan field/whitespace JSON berbeda lolos
   sebagai event baru; untuk `partial_refund` itu berarti
   `refund_amount` terakumulasi dobel.
3. **Amount-mismatch tanpa jejak.** Webhook bersignature sah tetapi
   nominal tidak cocok membalas 400 di dalam transaksi yang kemudian
   di-rollback: event dan auditnya hilang, admin tidak pernah tahu
   ada uang/nominal yang tidak cocok.
4. **Harga sesudah trial tidak tampil di awal.** Banner Welcome dan
   Create Account menjelaskan trial 7 hari tanpa kartu/tagihan
   otomatis, tetapi tidak menyebut Premium Rp49.000/bulan sesudahnya.

## Perbaikan

### Payments (`payment.go`, `admin_alerts.go`, migrasi 0033)

- **refund_key deterministik persisten per pengajuan.**
  `payment_orders.refund_key` + `refund_key_amount_minor` (migrasi
  `0033_payment_refund_key_webhook_dedupe.sql`). Key dipilih dan
  disimpan bersama state `refund_requested` + audit SEBELUM panggilan
  gateway: `refund-<providerOrderId>-<refundedSoFar>-<remaining>`
  (key tersimpan dipakai ulang bila nominalnya sama). Gateway
  gagal/timeout: state dikembalikan, audit
  `payment.refund_request_failed` dicatat, key DIPERTAHANKAN — retry
  admin memakai key yang sama persis, gateway menolaknya sebagai
  duplikat, bukan refund kedua. Webhook refund terkonfirmasi
  mengonsumsi key (dikosongkan); refund sisa berikutnya adalah
  pengajuan baru dengan key berbeda karena `refundedSoFar` berubah.
  Adapter menerima key dari caller, tidak lagi membuat key acak.
- **Dedupe webhook kanonis.** `payment_webhook_events.dedupe_key`
  (indeks unik parsial) = provider+order+status+transaction_id+
  nominal gross/refund ternormalisasi (`49000.00`=`49000`), ditambah
  `status_code`+`fraud_status` supaya capture challenge → accept
  (tuple selebihnya identik) tidak ikut ter-dedupe dan aktivasi
  tidak hilang. Replay urutan field/whitespace/format nominal
  berbeda = `duplicate:true`, akumulasi refund parsial tidak dobel.
  Insert event tetap pagar konkurensi: webhook paralel yang sama
  menunggu transaksi pertama lalu kena `ON CONFLICT DO NOTHING`,
  tepat satu yang memproses. Migrasi mem-backfill baris lama dari
  payload tersimpan dengan format tuple yang sama persis dengan
  `webhookDedupeKey` di Go; duplikat kanonis lama dipertahankan
  sebagai riwayat dengan sufiks `legacy:<id>`, tidak dihapus.
- **Amount-mismatch tercatat + alert.** Event + audit
  `payment.webhook_amount_mismatch` (expected/received/status/
  transaction_id) di-commit, state order tidak diubah, tidak ada
  aktivasi, respons tetap 400 `AMOUNT_MISMATCH`. Replay yang sama
  kena dedupe kanonis (audit tidak berlipat). Overview admin
  menampilkan alert `payment_webhook_amount_mismatch` (warning,
  critical bila ≥3 dalam 24 jam).

### Design/product (mobile)

- Banner Welcome (`welcomeTrialBody`) dan Create Account
  (`createTrialNote`) kini menambah kalimat harga sesudah trial
  ID/EN (`trialPriceAfterNote`: "Sesudah trial, Premium
  Rp49.000/bulan bila kamu memilih lanjut." / "After the trial,
  Premium is Rp49.000/month if you choose to continue.").
- Harga TIDAK hardcode di copy: diambil dari data plan
  (`repository.listPlans()`, plan interval `month`) lewat helper
  `monthlyPremiumPriceLabel`/`trialBannerBodyWithPrice` di
  `domain/format.ts`. Plan belum termuat/gagal/tidak ada plan
  bulanan berbayar → banner menampilkan copy trial lama tanpa
  kalimat harga (tidak mengarang harga). Wording trial/speaking
  tidak berubah; hanya kalimat harga yang ditambah.

### Testing

- `payment_idempotency_test.go` (baru):
  - `TestPaymentWebhookConcurrencySettlementRefund`: 8 settlement
    identik paralel → 7 duplicate, tepat 1 audit `payment.paid`,
    1 event, 1 entitlement, kuota 18000 tidak digandakan; 8
    `partial_refund` paralel → akumulasi tepat 10000, 1 audit
    refund; replay urutan field terbalik + format nominal beda +
    field ekstra → duplicate, akumulasi tetap 10000; capture
    challenge → accept tetap mengaktifkan.
  - `TestPaymentRefundRetrySameKey`: gateway gagal → state kembali
    `paid`, key persisten tersimpan; retry → key yang sama persis ke
    gateway; webhook refund mengonsumsi key; pengajuan sisa sesudah
    refund parsial terkonfirmasi memakai key berbeda
    (`-10000-39000`) dan retry-nya tetap sama.
  - `TestPaymentWebhookAmountMismatchRecorded`: mismatch 400 tetapi
    event+audit tercatat, order tetap `pending`, alert ada di
    overview, replay duplicate tanpa audit dobel, settlement benar
    sesudahnya tetap mengaktifkan.
  - Fake gateway mencatat `refund_key` tiap panggilan.
- Migrasi 0033 di atas duplikat legacy dibuktikan dengan test
  sementara (down 0033 → insert 2 event kanonis sama raw beda → up):
  backfill sama persis dengan key Go, duplikat kedua bersufiks
  `legacy:`, tidak ada event terhapus. Test sementara dihapus
  sesudah bukti.
- Mobile `activation.test.ts`: harga dari plan data (seed
  Rp49.000; plan 59000 → Rp59.000), tanpa data → tanpa harga,
  banner Welcome/Create Account ID+EN memuat harga + wording
  trial/speaking utuh, wiring kedua layar ke `listPlans()`, copy
  tidak mengandung angka hardcode.
- Insidental: `TestPF13AnnualQuotaWindowAndPrices` gagal di HEAD
  pada 31 Des (terbukti di worktree HEAD bersih): `AddDate(0,-1,0)`
  dari 31 Des menormalisasi ke 1 Des sehingga "bulan lalu" jatuh di
  bulan yang sama. Helper tanggal test memakai tanggal 15; kode
  produk tidak disentuh.

## Bukti suite

- Go payment: `go test ./internal/httpapi/ -run
  'TestPayment|TestParseMinor'` hijau (9 test, termasuk 3 baru).
- Go penuh: `go vet ./...` + `go test ./... -count=1` hijau
  (curriculum, httpapi, platform, voiceprovider) dengan
  `TEST_DATABASE_URL` Postgres lokal VM.
- Mobile: `npm run typecheck` bersih; `npm test` penuh hijau
  (39 suite, 256 test, 0 fail), termasuk `test:activation` 11/11.
- E2E: `bash e2e/run.sh` penuh 42/42 hijau; assertion harga banner
  Welcome ditambah ke `06-aktivasi-trial-freeze-mfa.spec.mjs` lalu
  spec itu diulang 6/6 hijau (harga tampil dari data plan API).

## Sisa / batas jujur

- Retry refund dibuktikan pada jalur error gateway (500); timeout
  transport menempuh jalur error yang sama di
  `adminRefundPayment`, tetapi perilaku gateway asli terhadap
  `refund_key` duplikat (menolak vs mengembalikan hasil pertama)
  belum terbukti live — kredensial Midtrans asli belum dimasukkan,
  checkout/refund nyata tetap 503 jujur sampai Juragan mengisi.
- Dedupe kanonis menganggap dua `partial_refund` dengan
  transaction_id dan nominal yang sama persis sebagai notifikasi
  yang sama (sesuai tuple audit). Refund parsial sah kedua dengan
  nominal sama harus datang dengan transaction_id berbeda dari
  gateway agar terakumulasi — perilaku Midtrans per refund parsial
  belum terbukti live.
- Harga banner muncul sesudah data plan termuat; offline/gagal
  memuat plan, banner tanpa kalimat harga (sengaja, bukan hardcode).
- Belum push/deploy: InstaBox/produksi masih kode lama sampai
  Juragan memilih push+deploy. Migrasi 0033 ikut saat deploy itu.
