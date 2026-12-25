# LERIVO API

Go modular monolith (satu binary API; `cmd/seed`, `cmd/adminctl`).
Scope persis `docs/bmad/01-prd-irisan-vertikal.md` §4: auth
register/login/refresh berotasi+reuse/logout, profil+onboarding,
katalog seed, assessment pilihan ganda (skor server, idempoten),
progress/XP/streak, entitlement, quota voice ledger+reservasi/
heartbeat/settle+webhook, konfigurasi provider admin+pagar biaya+audit.
Irisan voice live (`docs/bmad/08..10`): consent perekaman, sesi speaking
Gemini Live ter-proxy WebSocket backend (token stream sekali pakai,
cutoff+settle server, transkrip tersimpan, audio tidak disimpan).
Katalog tutor (`GET /v1/tutor/modes|scenarios|scenarios/{id}`, migrasi
`0003` + seed 6 mode/6 skenario starter) melayani D1/D2/D4 mobile;
tanpanya alur voice API-mode tidak bisa mencapai VoiceReady (ditemukan
QA screenshot 24 Des 2026, `docs/bmad/11` §8).
Gelombang fitur `docs/bmad/20` (migrasi `0005`–`0009`, bukti
`docs/bmad/21`): katalog statis server (milestones/FAQ/legal draft/
frasa pronunciation), pemulihan akun (verify/resend/forgot/reset/
change-password/reauth; outbox + SMTP env-gated jujur, kode manual
`adminctl issue-reset-code|issue-verify-code <email>`), tutor teks +
writing feedback via kemampuan `text_generation`/`gemini_text` di
`provider_configs` (key terenkripsi admin, pagar biaya, kuota harian,
consent AI; tanpa key 503 jujur), assessment mandiri
(types/attempts/answers/submit/result/review + estimatedLevel nyata),
plans tahunan $39.99 + cancel/uncancel manual grant, ekspor data
bundle JSON tautan sekali pakai, `DELETE /me` hard delete +
tombstone, penyelarasan kontrak (profil locale, preferences
deep-merge, onboarding utuh, progress menit/skill nyata, lesson
start/step/complete + metadata, notifikasi produsen, bookmark/draft
terbaca, gating Pro server).
**Belum ada (gerbang pihak ketiga doc 20 §11)**: pembayaran/IAP +
verify/restore/webhook store, email produksi (domain/SMTP/SPF/DKIM —
tanpa itu forgot/resend 503 dan jalur manual operator yang jalan),
push notification, Azure pronunciation berskor, Cartesia TTS, social
sign-in, LiveKit/OpenAI fallback, admin web UI, konten kurikulum
final (seed starter A1 + 10 soal assessment starter), bukti perangkat
fisik.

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
production origin localhost otomatis diizinkan untuk Expo web dev),
`VOICE_MAX_CONCURRENT` (default 20), `CURRICULUM_DIR` (lokasi file
kurikulum terstruktur; default `content/curriculum` relatif CWD
atau `../../content/curriculum`). Email: `EMAIL_DELIVERY=smtp` +
`SMTP_HOST/SMTP_PORT/SMTP_USERNAME/SMTP_PASSWORD/SMTP_FROM` lengkap
mengaktifkan sender SMTP stdlib (STARTTLS); selain itu pengiriman
tidak terkonfigurasi — outbox menumpuk `queued`, forgot/resend 503
`EMAIL_NOT_CONFIGURED`, verifikasi tidak menggerbangi aplikasi.
Tutor teks: key Gemini dimasukkan admin untuk
`text_generation/gemini_text` lewat `PUT /v1/admin/providers/
text_generation/gemini_text/api-key`; dev override `GEMINI_API_KEY`
juga berlaku untuknya dan `GEMINI_TEXT_BASE_URL` meng-override base
URL generateContent (fake provider di tes); diabaikan di production.
Voice live: key Gemini dari
`provider_configs` terenkripsi (admin `PUT .../api-key`); khusus dev,
`GEMINI_API_KEY` meng-override key itu dan `GEMINI_LIVE_WS_URL`
meng-override endpoint (mis. fake server `cmd/fakegemini` — harness
test, bukan provider); keduanya **diabaikan di production**. Dial ke
provider menghormati `HTTPS_PROXY`/`HTTP_PROXY` env. Instalasi lama:
seed tidak menimpa konfigurasi, jadi set model
`gemini-2.5-flash-native-audio-latest` + voice `Kore` + pagar harian
> 0 lewat admin sebelum sesi live pertama.
Production menolak DATABASE_URL dev/sslmode=disable dan mewajibkan
ketiga secret di atas (gagal start). Di dev, kunci JWT/enkripsi
ephemeral bila env kosong (token/key lama tidak terbaca sesudah restart).

Kurikulum terstruktur (doc 43, migrasi `0019`): konten level ditulis
sebagai `content/curriculum/<level>.json` (A1–C1, panduan author di
`content/curriculum/README.md`), divalidasi ketat, diimpor idempoten
ke katalog yang ada. CLI `go run ./cmd/api curriculum
validate|import [level...]` atau admin API `GET
/v1/admin/curriculum/status`, `POST
/v1/admin/curriculum/{level}/validate|import` (audit log; file
invalid 422 tanpa impor parsial). Deploy wajib menyertakan
`content/curriculum/` atau set `CURRICULUM_DIR`.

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
- Tanpa Redis/Python/worker terpisah: rate limit in-memory per instance;
  reaper voice in-process (ticker 30 dtk) menutup token tak terpakai
  (settle 0) dan sesi yatim sesudah restart (settle heartbeat terakhir).
- Batas modul: `platform` (config/crypto), `store` (pool/migrasi/seed),
  `voiceprovider` (interface adapter `realtime_conversation` + Gemini
  Live; kekhasan vendor tidak bocor ke domain), `httpapi` (handler per
  domain: auth/profile/catalog/assessment/progress/quota/admin/voice).
  `fakegemini`+`cmd/fakegemini` adalah harness test berlabel, tidak
  diimpor binary API.
- Sesi voice live satu instance (registry sesi di memori untuk kill
  switch/cutoff); multi-instance butuh ADR tersendiri.
- Angka plan/quota adalah data (`plans`): free 600 dtk, premium
  18.000 dtk; batas sesi 900 dtk, minimum 60 dtk (asumsi PRD).
- Seed: 1 course A1 / 2 module / 6 lesson / 30 soal pilihan ganda,
  idempoten, answer key hanya kolom server. Bukan kurikulum final.
