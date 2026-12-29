# 81 — Batch sisa SECURITY_GATE di VM (29 Des 2026)

Brief: audit sisa gate 29 Des pagi (7 terbukti tinggal centang, 7 gap
VM, 9 terblokir kredensial/VPS/keputusan). Batch ini mengerjakan
rekomendasi 1–4 brief; item 20 (versi konten) dan 21 (alert tambahan)
di luar batch sesuai brief.

## Test (a) dijalankan ulang, lalu dicentang

PostgreSQL 17.12 nyata + Go 1.27.5, 29 Des 2026. Hijau:
TestAuthRotationReuseAndGuards, TestAccessTokenExpiry,
TestQA29BSessionsLabelAndRevokeAll (item 1);
TestVoiceTokenExpiryReaperAndEncryptedKey (7);
TestProductionConfigGuards, TestLoadConfigFailClosed (8);
TestWave6PrivacyExportDeleteSupport, TestExportBundlePurgedAndComplete,
TestDeleteAccountVerifiesBeforeClosingSession,
TestPushPrivacyExportDeletePurge (12);
TestAudit47RegisterAgeGate, TestAudit47AgeGateUnit (13, N/A 16+);
TestQuotaConcurrency, TestVoiceCutoffAndWrapUp,
TestGenericReservationFences, TestParallelTextQuotaCannotBypass (16);
TestParseMinorExact (17). Ketujuh item dicentang di
`docs/SECURITY_GATE.md` dengan bukti tertulis per item.

## Pagar baru (b)

- **Item 3 deny-by-default** —
  `TestSecurityGateRouteInventoryDenyByDefault`: parse server.go,
  inventaris persis 125 rute (88 auth, 23 admin, 7 public
  rate-limited, 7 bare), allowlist publik/token 14 rute beralasan,
  probe 111 rute non-publik tanpa token + token sampah → 401, admin
  token learner → 403. Mutation-check: rute bare tambahan membuat
  test gagal.
- **Item 24 lintas pengguna** — `TestSecurityGateCrossUserMatrix`:
  percakapan, order, ekspor, sesi voice, assessment milik A diakses
  B → 404/401, data A utuh; draft writing terisolasi per
  (user_id, lesson_slug) dibuktikan lewat isi (kontrak 200 draft
  kosong milik sendiri dipertahankan); replay Idempotency-Key A oleh
  B selalu membuat objek B. Mutation-check: melepas scope user_id
  order membuat test gagal. Tidak ada bug nyata ditemukan.
- **Item 4 audit baca admin** — semua GET admin (overview, users,
  providers, audit-log, curriculum/status, payment-gateway,
  payments, support/messages, analytics, mfa status) tercatat di
  audit_log sesudah role+rate-limit+MFA lolos dan respons 2xx;
  koalesensi 60 detik per (admin, aksi) via advisory lock +
  INSERT WHERE NOT EXISTS, plafon 6–10 baris/menit/admin, query
  string tidak disimpan. `TestAdminReadAuditRecordedAndCoalesced`
  membuktikan pencatatan, koalesensi, jendela lewat, dan 20 baca
  konkuren = 1 baris. Kegagalan tulis audit tidak menggagalkan
  respons, dicatat di log server.
- **Item 14 payload provider** — `TestProviderPayloadVoiceMinimal`
  dan `TestProviderPayloadTextTutorMinimal`: payload tangkapan fake
  provider memuat level/skenario/riwayat sendiri (kontrol positif),
  tanpa nama/email/id/DOB pengguna mana pun, tanpa data pengguna
  lain, pagu riwayat 12 ditegakkan.
- **Item 6 secret scan** — job CI `secret-scan`: gitleaks CLI
  v8.30.1 terpin versi + SHA256 terverifikasi, `gitleaks git
  --redact` seluruh riwayat (checkout fetch-depth 0). Scan lokal
  sekali jalan: 136 commit, 8 temuan generic-api-key, semua false
  positive (vektor test, env lokal, dummy); 7 fingerprint persis di
  `.gitleaksignore` berjustifikasi, sesudahnya no leaks found;
  kontrol negatif kunci acak tertangkap. Item 6 tetap belum
  tercentang: vault + pemisahan per-environment rumah produksi dan
  jalan pertama CI belum terbukti.

## Hasil gate

13/25 tercentang (2 lama + 7 (a) + item 3, 4, 14, 24). Brief
memperkirakan 14/25 dengan item 6 ikut tercentang; di sini item 6
sengaja tidak dicentang karena bunyinya menuntut vault per
environment yang belum ada — dicatat sebagian di gate. Sisa 12:
item 6, 20, 21 dari (b) dan 9 item (c) menunggu SMTP/Midtrans,
VPS+domain, hasil CI pertama, keputusan #3/#6/#10.
