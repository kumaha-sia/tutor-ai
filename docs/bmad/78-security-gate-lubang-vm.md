# 78 — Lubang SECURITY_GATE di VM: rate limit endpoint mahal, scan kerentanan + gerbang CI, runbook insiden + alert

Keputusan Juragan 28 Des 2026: kerjakan tiga lubang SECURITY_GATE
yang bisa dibereskan di VM (audit persiapan 27 Des: 25 item =
8 terbukti / 14 sebagian / 2 belum / 1 N/A). BMad: 3 agent Analyst
paralel (rate limit, scan dependensi, runbook/alert) lalu
implementasi + QA terpadu.

## 1. Rate limit endpoint mahal per akun + IP (item 5 → tercentang)

Audit menemukan 5 dari 7 endpoint sudah berlimit per akun; celahnya
dimensi IP dan dua endpoint tanpa limit. Helper baru
`rateLimitExpensive` (`server.go`): plafon per akun/menit +
plafon IP 3×nya, 429 `RATE_LIMITED` + `Retry-After: 60`, pesan
terlokalisasi ID/EN yang sudah ada.

| Endpoint | Per akun/menit | Per IP/menit | Catatan |
|---|---|---|---|
| Voice sessions | 10 | 30 | sudah ada, tidak diubah |
| Voice reservations | 20 | 60 | baru; heartbeat/settle sengaja bebas (sesi live sah) |
| Pronunciation assess | 20 | 60 | IP baru |
| TTS synthesize | 30 | 90 | IP baru |
| Tutor teks (messages) | 20 | 60 | IP baru, pesan asli dipertahankan |
| Writing feedback | 20 | 60 | IP baru |
| Checkout | 10 | 30 | baru; retry idempoten sah jauh di bawah ambang |

Kuota harian + budget provider tetap pagar biaya; ini pagar burst.
Tes `TestExpensiveEndpointRateLimits` +
`TestExpensiveRateLimitIPDimension`: 429 tepat sesudah ambang per
akun, dan akun keempat dari IP yang sama kena plafon IP walau kuota
akunnya penuh.

## 2. Scan kerentanan dependensi + gerbang CI (item 23 → sebagian)

**Go — ditemukan dan diperbaiki.** govulncheck pertama: 3
kerentanan menyentuh kode — pgx v5.7.1 (GO-2026-5004, SQL injection
placeholder confusion; fix v5.9.2) dan x/text v0.21.0
(GO-2026-6629, GO-2026-5970) — plus 21 di x/crypto v0.31.0 yang
tidak terpanggil. Upgrade: pgx v5.9.2, x/crypto v0.62.0, x/text
v0.45.0, x/sync/x/sys mengikuti. Hasil akhir govulncheck:
**"No vulnerabilities found."** Konsekuensi: go.mod naik
1.24 → 1.26 (syarat dependensi baru), `deploy/Dockerfile.api`
golang:1.24-alpine → 1.26-alpine; CI memakai go-version-file
sehingga mengikuti otomatis.

**npm — scan lokal terblokir, gerbang dipasang.** `npm audit` di VM
ditolak policy registry (`403 policy_denied` pada endpoint audit)
dan jalur OSV langsung timeout, jadi angka kerentanan
mobile/admin/e2e **belum diketahui** — tidak dikarang. Yang
dipasang: `npm audit --audit-level=high` di job admin/mobile/e2e
CI (runner GitHub tidak terblokir policy VM), govulncheck di job
api, dan `.github/dependabot.yml` mingguan (gomod, npm ×3,
github-actions). Hasil npm audit pertama akan muncul di CI GitHub
pertama sesudah workflow ter-push; temuan high di pohon Expo SDK 52
bila ada menjadi pekerjaan upgrade SDK yang tercatat, bukan
disembunyikan. Catatan: file workflow historis tidak bisa di-push
lewat connector (izin workflow 403) — lihat status push di bawah.

## 3. Runbook insiden + alert (item 22 → tercentang, item 21 → sebagian)

- `docs/RUNBOOK_INSIDEN.md`: kontak (diisi Juragan), triase 5
  menit + severity, kill switch per kemampuan dengan efek persis
  (termasuk webhook settlement tetap jalan saat gateway mati dan
  refund admin ikut terblokir), cabut/rotasi tiap kredensial
  (provider, Midtrans, JWT, master key dengan peringatan jangan
  ganti sendirian, webhook secret, `.env` bocor), komunikasi +
  template, rollback/backup, 6 skenario siap-jalan. Ditautkan dari
  `deploy/README.md`.
- Alert pasif di admin Ringkasan: `computeAlerts`
  (`admin_alerts.go`) dihitung dari tabel nyata saat overview
  dibuka — budget provider ≥80%/≥100%, lonjakan biaya >2× rata-rata
  7 hari + ≥50% budget, webhook order tak dikenal, order pending
  basi, refund menggantung >3 hari, signature webhook invalid
  (sekarang tercatat di audit_log dengan pagu anti-banjir
  200/jam — sebelumnya tidak meninggalkan jejak), token reuse,
  kegagalan MFA beruntun, kegagalan AI teks/speech dan sesi voice.
  Banner critical/warning di atas KPI dengan tombol ke halaman
  terkait; kosong = tidak ada banner. Migrasi 0031: indeks
  pendukung query alert.
- Batas jujur: alert pasif, bukan paging; error HTTP umum dan
  kegagalan backup belum teralert; kanal keluar menunggu pilihan
  Juragan.

## Bukti

- Go: gofmt bersih, vet bersih, `go test -p 1 ./...` semua paket
  hijau dengan PostgreSQL nyata (termasuk 3 tes baru slice ini).
- Admin: typecheck hijau, 45/45 tes (3 baru alert), build hijau.
- govulncheck: bersih sesudah upgrade.
- E2E terpadu: 34/42 — semua tes API + admin UI lulus, 8 tes UI
  learner gagal timeout ("server tidak dapat dicapai" saat cek
  sesi). Kegagalan yang sama ter-reproduksi di HEAD bersih sebelum
  slice ini (stash perubahan, jalankan spec 01: UI login tetap
  gagal), jadi ini kondisi VM hari ini, bukan regresi slice;
  dicatat jujur, bukan diklaim 42/42. (Root cause ditemukan dan
  diperbaiki sesudahnya: cache Metro basi membake URL InstaBox ke
  bundle learner e2e; suite kembali 42/42 — doc 79.)
- SECURITY_GATE diperbarui: item 5 dan 22 tercentang dengan bukti;
  item 21 dan 23 dicatat sebagian dengan sisa persisnya.

## Sisa sesudah slice ini

Kredensial asli (SMTP/Midtrans/provider), VPS+domain, keputusan
#3/#6/#10, hasil npm audit pertama dari CI, paging alert, tooling
re-enkripsi master key, APK v6/perangkat fisik.
