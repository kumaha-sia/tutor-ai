# 06 — Bukti Backend Irisan Vertikal Pertama (BMad Dev)

23 Des 2026. Implementasi di `services/api/` sesuai scope
`01-prd-irisan-vertikal.md` §4 (subset irisan, bukan 98 endpoint penuh).
Catatan proses: skill `bmad-agent-dev` mensyaratkan `_bmad/` di proyek;
repo ini belum memilikinya, jadi pekerjaan mengikuti dokumen
`docs/bmad/01–05` langsung. Toolchain ditemukan di `~/workspace/tools/`
(Go 1.27.5, PostgreSQL 17.12 portable dari muse-lab; PG dijalankan
sebagai user `nobody` di 127.0.0.1:55432 karena postgres menolak root).

## Struktur

```
services/api/
  go.mod                  # pgx/v5 + x/crypto saja
  cmd/api|seed|adminctl   # server+migrate, seed+bootstrap admin env, CLI admin
  internal/platform/      # config (prod guard), Argon2id, JWT EdDSA, AES-GCM, UUIDv7
  internal/store/         # pool pgx, migrasi runner, seed idempoten, EnsureAdmin
  internal/httpapi/       # handler per domain: auth profile catalog assessment
                          # progress quota admin (+ server/middleware/rate-limit)
  migrations/0001_init.sql# up+down gaya goose, di-embed
  openapi/openapi.yaml    # kontrak subset irisan
  scripts/proof-curl.sh   # bukti alur curl di bawah
```

Keputusan teknis (ADR ringkas) ada di `services/api/README.md`.

## Endpoint terimplementasi (26)

`GET /v1/health` · `POST /v1/auth/register|login|refresh|logout` ·
`GET|PATCH /v1/me` · `GET|PUT /v1/me/onboarding` ·
`GET /v1/courses`, `GET /v1/courses/{slug}`, `GET /v1/lessons`,
`GET /v1/lessons/{slug}` (tanpa answer key, cursor pagination) ·
`POST /v1/lessons/{slug}/attempts`, `POST /v1/attempts/{id}/submit`
(idempoten) · `GET /v1/me/progress` · `GET /v1/plans`,
`GET /v1/me/subscription`, `GET /v1/me/quota/ledger` ·
`POST /v1/voice/reservations`, `…/{id}/heartbeat`, `…/{id}/settle` ·
`POST /v1/webhooks/voice/{providerKey}` (HMAC, idempoten) ·
`GET /v1/admin/providers`, `PUT /v1/admin/providers/{cap}/{key}`,
`PUT …/api-key` (terenkripsi, ter-mask), `POST /v1/admin/users/{id}/grant-plan`,
`POST …/revoke-plan`, `GET /v1/admin/audit-log`.

## Bukti tes (dijalankan 23 Des 2026)

`gofmt -l .` kosong · `go vet ./...` bersih ·
`TEST_DATABASE_URL=postgres://lerivo@127.0.0.1:55432/lerivo_test?sslmode=disable go test ./... -count=1 -v`:

```
--- PASS: TestE2EFlow (register→onboarding→katalog tanpa answer key→
    attempt→submit 5/5 & 3/5→progress/XP/streak→quota 600→reserve→
    409 kedua→heartbeat→settle 420→sisa 180→ledger grant/reserve/settle/release)
--- PASS: TestAuthRotationReuseAndGuards (rotasi, reuse mencabut family,
    logout, learner→admin 403, tanpa token 401, hash Argon2id)
--- PASS: TestQuotaConcurrency (20 reservasi paralel: tepat 1×201, 19×409,
    total reserve ≤ grant)
--- PASS: TestAdminProviderBudgetKeyAndGrant (key terenkripsi/ter-mask,
    fallback pagar biaya, 503 saat semua di atas pagar tanpa ledger,
    paksa pindah priority, kill switch cutoff, grant/revoke premium, audit)
--- PASS: TestWebhookSettleAndHeartbeatExpiry (HMAC salah 401, settle
    idempoten, heartbeat lewat TTL 410 + sisa kembali)
--- PASS: TestStreakTimezones (Asia/Jakarta vs America/New_York, hari kosong memutus)
--- PASS: TestOpenAPIContractCoversRoutes
--- PASS: TestPasswordArgon2id / TestAccessTokenExpiry /
    TestEncryptSecretRoundtrip / TestProductionConfigGuards
ok  internal/httpapi   ok  internal/platform
```

Migrasi dari kosong + seed dua kali = 1 course/2 module/6 lesson/30 soal
(diasertasi di tes); `migrate down` lalu `migrate`+`seed` juga dijalankan OK.

## Bukti curl (server + DB nyata, `scripts/proof-curl.sh`, tanpa secret)

```
== health            200 {"status":"ok"}
== register          201
== onboarding        200 {"onboardingStatus":"selesai","xpAwarded":10}
== katalog           {"id":"l-a1-greetings","exercises":5} answer key: tidak ada di payload
== submit 5/5        200 {"scorePercent":100,"passed":true,"xpAwarded":20}
== progress          {"xp":30,"streakDays":1,"lessonsCompleted":1,"activeToday":true}
== subscription      {"planId":"free","quota":{...,"availableSeconds":600}}
== reservasi 600     201 {"providerKey":"gemini_live","reservedSeconds":600}
   kedua             409 "SESSION_ALREADY_ACTIVE"
   heartbeat         200
   settle 420        200 {"settledSeconds":420,"releasedSeconds":180,"available":180}
== ledger            release 180, settle 420, reserve 600, grant 600
== admin             learner→admin 403; put key 200 {"apiKeyMasked":"••••9876"};
                     grant premium 201 → {"planId":"premium","available":18000};
                     audit [entitlement.grant, provider.api_key.rotate], tanpa secret
```

## Gap jujur

- **Belum ada sesi voice live** ke Gemini/OpenAI/Azure/Cartesia, token
  ephemeral, transkrip — yang terbukti mesin quota+konfigurasinya (PRD §6).
- Belum ada: verifikasi email, reset password, login sosial, MFA admin,
  pembayaran/store receipt, wiring mobile, admin web UI, ekspor/hapus akun.
- sqlc belum dipakai (SQL tangan via pgx); package domain belum dipecah
  sesuai arsitektur §3 (handler per domain di `httpapi`).
- Worker reaper berkala belum ada: reservasi kedaluwarsa ditutup malas
  saat akses berikutnya/heartbeat. Rate limit in-memory per instance.
- Contract test OpenAPI masih cek cakupan path + bentuk respons di tes
  integrasi, bukan validasi skema penuh. P95 belum diukur beban.
- Konten seed 30 soal A1 membuktikan pipa, bukan kurikulum (keputusan #3).
- Belum di-push; commit lokal saja. CI GitHub belum menjalankan ini.
