# LERIVO API — irisan vertikal pertama

Go modular monolith (satu binary API; `cmd/seed`, `cmd/adminctl`).
Scope persis `docs/bmad/01-prd-irisan-vertikal.md` §4: auth
register/login/refresh berotasi+reuse/logout, profil+onboarding,
katalog seed, assessment pilihan ganda (skor server, idempoten),
progress/XP/streak, entitlement, quota voice ledger+reservasi/
heartbeat/settle+webhook, konfigurasi provider admin+pagar biaya+audit.
**Belum ada**: sesi voice live ke provider, pembayaran, verifikasi
email/reset/sosial/MFA, wiring mobile, admin web UI (PRD §6).

## Menjalankan

```bash
export PATH="$HOME/workspace/tools/go/bin:$PATH"   # Go dari muse-lab
# PostgreSQL 17 portable di ~/workspace/tools/postgres (lihat bukti 06)
export DATABASE_URL='postgres://lerivo@127.0.0.1:55432/lerivo_dev?sslmode=disable'
export APP_ENV=dev
go run ./cmd/api migrate
BOOTSTRAP_ADMIN_EMAIL=admin@example.com BOOTSTRAP_ADMIN_PASSWORD='<min-10-char>' go run ./cmd/seed
ADDR=:18080 go run ./cmd/api        # REST /v1
curl localhost:18080/v1/health
```

Env: `DATABASE_URL` (wajib), `APP_ENV`, `ADDR`, `JWT_PRIVATE_KEY`
(base64 seed Ed25519 32B), `ENCRYPTION_MASTER_KEY` (base64 32B),
`WEBHOOK_SECRET`, `RESERVATION_TTL_SECONDS` (default 90),
`CORS_ALLOWED_ORIGINS` (daftar origin browser persis, koma; di luar
production origin localhost otomatis diizinkan untuk Expo web dev).
Production menolak DATABASE_URL dev/sslmode=disable dan mewajibkan
ketiga secret di atas (gagal start). Di dev, kunci JWT/enkripsi
ephemeral bila env kosong (token/key lama tidak terbaca sesudah restart).

Tes: `TEST_DATABASE_URL=postgres://…/lerivo_test?sslmode=disable go test ./...`
(tanpa env itu, tes integrasi dilewati dan unit tetap jalan).

## ADR slice (keputusan teknis, PRD §4.9 / epic 0.4)

- Router `net/http` stdlib (pattern routing), log `log/slog`.
- SQL eksplisit via `pgx/v5`; **sqlc belum dipakai** — query ditulis
  tangan di handler per domain agar slice ini selesai dengan dependensi
  minimal; migrasi ke sqlc adalah pekerjaan mekanis berikutnya.
- Migrasi SQL berversi gaya goose (`migrations/NNNN_*.sql`, up+down,
  di-embed, runner sendiri) — tanpa dependensi goose.
- Password Argon2id (64 MiB, t=3, p=2, format PHC); access token JWT
  EdDSA 15 menit (implementasi stdlib `crypto/ed25519`); refresh opaque
  256-bit berotasi, disimpan hash SHA-256, deteksi reuse mencabut family.
- API key provider AES-256-GCM, kunci master dari env, write-only,
  tampil ter-mask 4 karakter terakhir.
- Tanpa Redis/Python/worker terpisah: rate limit in-memory per instance,
  kedaluwarsa reservasi ditutup malas (lazy) saat akses berikutnya +
  heartbeat 410 — worker reaper berkala belum dibangun.
- Batas modul: `platform` (config/crypto), `store` (pool/migrasi/seed),
  `httpapi` (handler per domain: auth/profile/catalog/assessment/
  progress/quota/admin). Package domain terpisah sesuai arsitektur §3
  belum dipecah; handler memegang SQL domainnya sendiri.
- Angka plan/quota adalah data (`plans`): free 600 dtk, premium
  18.000 dtk; batas sesi 900 dtk, minimum 60 dtk (asumsi PRD).
- Seed: 1 course A1 / 2 module / 6 lesson / 30 soal pilihan ganda,
  idempoten, answer key hanya kolom server. Bukan kurikulum final.
