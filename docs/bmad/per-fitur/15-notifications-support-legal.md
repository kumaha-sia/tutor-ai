# Per-fitur 15 — Notifications, support & legal (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG), Chromium 390×844 + 1440×900,
light + dark. Tidak deploy, tidak push, screenshot untracked.
Ditelusuri ujung-ke-ujung backend+DB: inbox (3 notifikasi nyata
dari grant/cancel/welcome, mark satu, mark all, badge tab,
refresh), settings (4 switch + jam reminder, tersimpan server,
marketing consent tercatat, refresh), Help (FAQ cari/buka/kosong,
support kirim + klik ganda, report content/AI, admin inbox),
Legal terms/privacy/dokumen sampah, offline reload Help
(snapshot + banner + error FAQ jujur sesudah timeout).

## Temuan & perbaikan (0 tinggi, 3 sedang, 3 rendah)

### PF15-S1 (sedang) Dokumen legal sampah diam-diam menampilkan Privacy
`#/LegalDoc?doc=sampah` dirender sebagai Privacy Policy (parser
hash default ke privacy). Perbaikan: doc tak dikenal jatuh ke
Help & support; server sendiri sudah 404 untuk doc sampah.

### PF15-S2 (sedang) Form support hilang sesudah kirim
Sesudah "Message received" form diganti banner permanen sampai
refresh — masalah kedua tidak bisa dilaporkan. Perbaikan tombol
"Send another message"; terbukti dua pesan berurutan masuk admin
inbox sebagai dua baris.

### PF15-S3 (sedang) Report content/AI tanpa detail, sekali seumur akun
Baris report mengirim pesan kalengan yang sama persis dengan
idempotency key stabil: klik kedua di-dedupe server tapi toast
tetap "Report sent", dan report berbeda tidak pernah bisa masuk.
Perbaikan: dialog "What happened?" — detail user menjadi isi
report, report berbeda menjadi baris berbeda (terbukti 2 report
berdetail + 2 pesan support = 4 baris admin), kegagalan tampil
toast error dan dialog tetap terbuka.

### PF15-R1..R3 (rendah)
- R1 FAQ "How do I cancel Pro?" / "tutor minutes" — migration
  0018 + seed demo: Premium + voice minutes, jawaban selaras
  Plans/Usage (refill bulanan, teks/writing reset harian).
- R2 Pesan support pendek (<5) tombol disabled tanpa penjelasan;
  diterima sebagai guard, hitungan karakter terlihat. Tidak diubah.
- R3 Header inbox "0 unread — gentle nudges only" redundan
  dengan segmented label; diterima sebagai penegasan. Tidak diubah.

## Design (screenshot dilihat sendiri)

390 light: kartu notifikasi soft + badge New, segmented
Inbox/Settings gradien, hero Help + Leri baca buku, FAQ kartu
rapi, legal kartu draft dengan banner jujur. 1440 dark terbaca,
overflow 0. Playful premium, tidak flat/sempit/kartu kosong.

## Bukti

- Screenshot (untracked): `15-notifications-390-light`,
  `15-notif-settings-390-light`, `15-help-390-light`,
  `15-support-sent-390-light`, `15-terms-390-light`,
  `15-privacy-legal-390-light`, `15-notifications-1440-dark`,
  `15-help-1440-dark`, `15-help-offline-390-light`,
  `15fix-report-dialog-390-light`, `15fix-help-offline-390-light`.
- Verifikasi ulang sesudah rebuild: FAQ Premium/voice minutes
  dari API; legal sampah → Help; dua pesan support + dua report
  berdetail = 4 baris di admin inbox; offline FAQ error jujur +
  Try again; nol pageerror.
- Tes regresi: Go `pf15_test.go` (FAQ copy, legal 404/200,
  mark-read/all persisten, support idempoten) — `go test ./...`
  hijau. Mobile `tests/pf15Support.test.ts` 3 tes; `tsc` hijau;
  `npm test` penuh hijau 26 suite.

## Sisa jujur

- Push delivery belum terhubung: preferensi + inbox in-app nyata,
  dinyatakan di Settings ("Push delivery is not connected yet").
- Balasan support via email belum ada; banner menyatakan pesan
  tersimpan untuk ditinjau tim, tanpa janji balasan email.
- Legal masih draft 0.1 berbahasa Indonesia sementara UI Inggris;
  banner Draft + versi + tanggal tampil apa adanya, final menunggu
  persetujuan sebelum rilis.
- FAQ offline menunggu timeout jaringan sebelum error tampil
  (beberapa detik skeleton); sesudah itu error + retry jujur.
