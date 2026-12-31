# Security Gate — LERIVO

Checklist gerbang keamanan sebelum deploy ke pengguna nyata. Semua item
wajib tercentang dengan bukti (hasil test/konfigurasi yang diperiksa),
bukan klaim. Item yang belum relevan ditandai N/A beserta alasannya,
bukan dihapus. Selaras standar di `docs/BASE_KNOWLEDGE.md` (deny-by-default,
mobile untrusted, AI mengusulkan — Go memvalidasi).

## Auth & akses

- [x] Register/login/refresh berjalan; refresh token berotasi dengan
      deteksi reuse; logout mencabut sesi di server. (docs/bmad/81: test dijalankan ulang 29 Des hijau — TestAuthRotationReuseAndGuards, TestAccessTokenExpiry, TestQA29BSessionsLabelAndRevokeAll)
- [ ] Verifikasi email dan reset kata sandi berfungsi ujung ke ujung.
- [x] Semua endpoint deny-by-default; otorisasi diperiksa di server,
      bukan dipercaya dari mobile. (docs/bmad/81: TestSecurityGateRouteInventoryDenyByDefault — inventaris 125 rute, 111 non-publik diprobe tanpa token/token sampah 401, admin token learner 403)
- [x] RBAC admin terpisah dari pengguna biasa; akses admin tercatat di
      audit log. (docs/bmad/81: mutasi + baca admin tercatat audit_log, baca dikoalesensi 60 detik per admin+aksi anti-banjir, TestAdminReadAuditRecordedAndCoalesced)
- [x] Rate limit pada login/register/reset dan endpoint mahal (voice,
      AI) per IP dan per akun. (docs/bmad/78: voice/TTS/pronunciation/
      tutor/writing/checkout/reservasi per akun+IP, tes 429)

## Rahasia & konfigurasi

- [ ] Tidak ada rahasia di repo, image, atau log; rahasia hanya dari
      secret manager/vault, berbeda per environment. (Sebagian,
      docs/bmad/81: gitleaks v8.30.1 terpin+SHA256 di CI atas seluruh
      riwayat, scan lokal 136 commit bersih sesudah 7 fingerprint
      false-positive terjustifikasi di .gitleaksignore; sisa vault +
      pemisahan per-environment di rumah produksi + jalan pertama CI)
- [x] Kredensial provider permanen tidak pernah ke mobile; mobile hanya
      token realtime berumur pendek, terbatas scope dan sesi. (docs/bmad/81: kunci AES-256-GCM server, admin masked, stream token 60 detik single-use, TestVoiceTokenExpiryReaperAndEncryptedKey)
- [x] Konfigurasi production menolak nilai dev/placeholder (gagal
      start, bukan jalan diam-diam). (docs/bmad/81: TestProductionConfigGuards + TestLoadConfigFailClosed hijau 29 Des)
- [ ] TLS aktif di semua jalur publik; cookie/token memakai atribut
      aman yang sesuai.

## Privasi data belajar & voice

- [ ] Consent perekaman suara eksplisit sebelum sesi voice pertama;
      pengguna tahu apa yang direkam dan berapa lama disimpan.
- [ ] Retensi audio/transkrip/learner memory sesuai keputusan di
      `docs/KEPUTUSAN_TERBUKA.md`; penghapusan benar-benar menghapus.
- [x] Ekspor dan hapus akun berfungsi; hapus akun menghapus data
      belajar, transkrip, dan memory, bukan hanya menonaktifkan login. (docs/bmad/81: TestWave6PrivacyExportDeleteSupport, TestExportBundlePurgedAndComplete, TestDeleteAccountVerifiesBeforeClosingSession, TestPushPrivacyExportDeletePurge)
- [x] Bila segmen mencakup pengguna di bawah umur: persetujuan dan
      perlindungan khusus usia terpasang sebelum rilis ke segmen itu. N/A + bukti: segmen terkunci 16+, age gate tanggal lahir wajib, TestAudit47RegisterAgeGate + TestAudit47AgeGateUnit (docs/bmad/81)
- [x] Data ke provider AI/voice seminimal mungkin; tidak ada data
      pengguna lain yang ikut terkirim sebagai konteks. (docs/bmad/81: TestProviderPayloadVoiceMinimal + TestProviderPayloadTextTutorMinimal — payload tangkapan fake provider tanpa email/nama/id/DOB/data pengguna lain)

## Pembayaran & quota

- [ ] Verifikasi pembelian di server (receipt/webhook), bukan percaya
      klaim mobile; idempotency pada verifikasi dan pemberian
      entitlement.
- [x] Usage ledger append-only; reservasi quota voice atomik dan cutoff
      tengah sesi terbukti dengan test. (docs/bmad/81: TestQuotaConcurrency, TestVoiceCutoffAndWrapUp, TestGenericReservationFences, TestParallelTextQuotaCannotBypass)
- [x] Uang integer minor units; tidak ada perhitungan harga di mobile. (docs/bmad/81: amount_minor int64, TestParseMinorExact menolak pembulatan, mobile hanya memformat harga server)

## Data & backup

- [ ] Database dan object storage privat, tidak terekspos publik;
      enkripsi saat transit dan saat diam.
- [ ] Backup terjadwal berjalan dan **restore drill** ke environment
      kosong terbukti berhasil sebelum deploy, bukan hanya backup ada.
- [x] Konten published berversi dan immutable; answer key tidak bocor
      ke payload mobile. (docs/bmad/82: impor berubah = versi baru +
      arsip versi lama, trigger DB menolak UPDATE konten/DELETE,
      snapshot dokumen append-only, attempt memaku versi soal;
      TestSecurityGate20PublishedContentVersionedImmutable +
      TestSecurityGate20AnswerKeyNeverInLearnerPayloadBeforeSubmit
      sentinel semua kind + ekspor, mutation-check tertangkap;
      kebocoran nyata seed demo bundle yang menduplikasi kunci
      placement aq1–aq10 diganti bank demo-only + test mobile
      test:gate20; gate 14/25, belum push/deploy)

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

- [x] Test keamanan dasar lulus: akses lintas pengguna ditolak, token
      kedaluwarsa/dicabut ditolak, quota tidak bisa dilewati dari
      mobile. (docs/bmad/81: TestSecurityGateCrossUserMatrix percakapan/order/ekspor/voice/assessment/draft A diakses B ditolak/terisolasi + replay Idempotency-Key; kedaluwarsa/dicabut item 1, quota item 16)
- [ ] Daftar keputusan terbuka yang memblokir deploy sudah kosong atau
      diterima risikonya secara tertulis oleh Juragan.
