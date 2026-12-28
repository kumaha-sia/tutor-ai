# Security Gate — LERIVO

Checklist gerbang keamanan sebelum deploy ke pengguna nyata. Semua item
wajib tercentang dengan bukti (hasil test/konfigurasi yang diperiksa),
bukan klaim. Item yang belum relevan ditandai N/A beserta alasannya,
bukan dihapus. Selaras standar di `docs/BASE_KNOWLEDGE.md` (deny-by-default,
mobile untrusted, AI mengusulkan — Go memvalidasi).

## Auth & akses

- [ ] Register/login/refresh berjalan; refresh token berotasi dengan
      deteksi reuse; logout mencabut sesi di server.
- [ ] Verifikasi email dan reset kata sandi berfungsi ujung ke ujung.
- [ ] Semua endpoint deny-by-default; otorisasi diperiksa di server,
      bukan dipercaya dari mobile.
- [ ] RBAC admin terpisah dari pengguna biasa; akses admin tercatat di
      audit log.
- [x] Rate limit pada login/register/reset dan endpoint mahal (voice,
      AI) per IP dan per akun. (docs/bmad/78: voice/TTS/pronunciation/
      tutor/writing/checkout/reservasi per akun+IP, tes 429)

## Rahasia & konfigurasi

- [ ] Tidak ada rahasia di repo, image, atau log; rahasia hanya dari
      secret manager/vault, berbeda per environment.
- [ ] Kredensial provider permanen tidak pernah ke mobile; mobile hanya
      token realtime berumur pendek, terbatas scope dan sesi.
- [ ] Konfigurasi production menolak nilai dev/placeholder (gagal
      start, bukan jalan diam-diam).
- [ ] TLS aktif di semua jalur publik; cookie/token memakai atribut
      aman yang sesuai.

## Privasi data belajar & voice

- [ ] Consent perekaman suara eksplisit sebelum sesi voice pertama;
      pengguna tahu apa yang direkam dan berapa lama disimpan.
- [ ] Retensi audio/transkrip/learner memory sesuai keputusan di
      `docs/KEPUTUSAN_TERBUKA.md`; penghapusan benar-benar menghapus.
- [ ] Ekspor dan hapus akun berfungsi; hapus akun menghapus data
      belajar, transkrip, dan memory, bukan hanya menonaktifkan login.
- [ ] Bila segmen mencakup pengguna di bawah umur: persetujuan dan
      perlindungan khusus usia terpasang sebelum rilis ke segmen itu.
- [ ] Data ke provider AI/voice seminimal mungkin; tidak ada data
      pengguna lain yang ikut terkirim sebagai konteks.

## Pembayaran & quota

- [ ] Verifikasi pembelian di server (receipt/webhook), bukan percaya
      klaim mobile; idempotency pada verifikasi dan pemberian
      entitlement.
- [ ] Usage ledger append-only; reservasi quota voice atomik dan cutoff
      tengah sesi terbukti dengan test.
- [ ] Uang integer minor units; tidak ada perhitungan harga di mobile.

## Data & backup

- [ ] Database dan object storage privat, tidak terekspos publik;
      enkripsi saat transit dan saat diam.
- [ ] Backup terjadwal berjalan dan **restore drill** ke environment
      kosong terbukti berhasil sebelum deploy, bukan hanya backup ada.
- [ ] Konten published berversi dan immutable; answer key tidak bocor
      ke payload mobile.

## Monitoring & respons

- [ ] Health check, log terstruktur tanpa rahasia/PII berlebih, dan
      alert untuk error rate, kegagalan webhook, dan lonjakan biaya
      provider AI/voice. (Sebagian, docs/bmad/78: alert pasif di
      admin Ringkasan untuk budget/lonjakan biaya, webhook gagal,
      kegagalan AI/voice, token reuse; paging keluar + alert backup
      menunggu kanal pilihan Juragan + rumah produksi)
- [x] Runbook insiden singkat: siapa dihubungi, cara mematikan fitur
      voice/AI (kill switch), cara mencabut kredensial provider.
      (`docs/RUNBOOK_INSIDEN.md`; tabel kontak diisi Juragan)
- [ ] Dependensi diperiksa kerentanannya; tidak ada kerentanan kritis
      yang diketahui dibiarkan tanpa catatan keputusan. (Sebagian,
      docs/bmad/78: govulncheck bersih sesudah upgrade pgx/x-text/
      x/crypto, gerbang CI govulncheck + npm audit high+ + Dependabot
      terpasang; hasil npm audit pertama menunggu CI GitHub karena
      registry VM memblokir endpoint audit)

## Verifikasi akhir

- [ ] Test keamanan dasar lulus: akses lintas pengguna ditolak, token
      kedaluwarsa/dicabut ditolak, quota tidak bisa dilewati dari
      mobile.
- [ ] Daftar keputusan terbuka yang memblokir deploy sudah kosong atau
      diterima risikonya secara tertulis oleh Juragan.
