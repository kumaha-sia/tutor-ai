# 03 — Arsitektur Backend LERIVO (BMad Architect)

Status: rancangan untuk disetujui sebelum slice backend pertama dibangun.
Dokumen pasangan: `docs/bmad/04-api-contract.md` (kontrak endpoint).
Sumber yang dihormati: `docs/BASE_KNOWLEDGE.md` (arsitektur terkunci dari
implementation pack), `docs/AUDIT_DOKUMEN.md`, `docs/KEPUTUSAN_TERBUKA.md`
(termasuk keputusan terkunci provider voice + strategi harga 23 Des 2026),
`docs/RISET_PROVIDER_VOICE.md`, `docs/SECURITY_GATE.md`,
`docs/SCOPE_CONTRACT.md`, dan data layer mobile di `apps/mobile/src`
(`domain/types.ts`, `data/repository.ts`, `data/seed.ts`,
`data/mockRepository.ts`, `state/AppContext.tsx`, `navigation/routes.ts` —
64 layar A1–G13).

Penanda mengikuti `docs/KEPUTUSAN_TERBUKA.md`: `[NEEDS CLARIFICATION]`
tidak ditebak di sini; `[ASSUMPTION]` adalah asumsi kerja yang boleh jalan
dan bisa dibatalkan tanpa bongkar besar. Dokumen ini tidak menulis kode
implementasi; nama package/tabel/endpoint adalah keputusan rancangan.

## 1. Ringkasan keputusan

| Hal | Keputusan |
|---|---|
| Bentuk | Go modular monolith, satu binary API + satu binary worker dari codebase yang sama |
| Path | `services/api/` di repo `tutor-ai` (diizinkan `SCOPE_CONTRACT.md` setelah slice backend disetujui) |
| Database | PostgreSQL 16+ sebagai satu-satunya state otoritatif |
| Queue/cache | Belum ada Redis/queue eksternal: transactional outbox + worker polling PostgreSQL (`FOR UPDATE SKIP LOCKED`). Redis hanya bila ada bukti kebutuhan (ADR) |
| Object storage | S3-compatible privat untuk audio materi (TTS cache), rekaman pronunciation bila retensi mengizinkan, ekspor data |
| AI service Python | **Tidak dibangun dulu** `[ASSUMPTION #11]`: orkestrasi LLM teks + provider voice lewat adapter di Go. Python/FastAPI masuk hanya bila ada workload yang membuktikan perlu |
| Auth | Argon2id; access token JWT EdDSA 15 menit; refresh token opaque berotasi dengan deteksi reuse; MFA TOTP bisa di-on/off oleh admin sendiri (keputusan Juragan 27 Des 2026, doc 77) — bila aktif, sesi admin wajib verifikasi kode |
| Quota voice | Ledger append-only + entitas reservasi dengan heartbeat dan cutoff server (menjawab audit kritis #4 dan keputusan terbuka #5) |
| Provider | Konfigurasi per kemampuan di admin, satu interface adapter di Go, pagar biaya harian per provider (keputusan terkunci 23 Des 2026) |
| ID | UUIDv7 untuk data pengguna/transaksi; slug stabil untuk konten published (cocok dengan id seed mobile seperti `c-everyday`, `l-daily-1`) |
| Uang/biaya | Harga integer minor units; biaya provider integer micro-USD (1 USD = 1.000.000) karena biaya voice per menit pecahan sen |

Prinsip yang tidak ditawar (dari base knowledge + security gate):
mobile untrusted; semua otorisasi/quota/scoring di server; kredensial
provider permanen tidak pernah ke mobile; AI mengusulkan, Go memvalidasi
dan menyimpan; deny-by-default; konten published berversi dan immutable;
usage ledger append-only; answer key tidak bocor ke payload mobile.

## 2. Topologi runtime

```
┌─────────────┐   HTTPS /v1    ┌──────────────────────────────────────┐
│ Mobile RN   │ ─────────────► │ services/api (Go modular monolith)   │
│ (untrusted) │ ◄───────────── │  cmd/api    : REST /v1 + webhook     │
└──────┬──────┘                │  cmd/worker : outbox, reaper quota,  │
       │ WebRTC (LiveKit)      │               notifikasi, retensi,   │
       │ token sesi pendek     │               rekonsiliasi provider  │
       ▼                       └──────┬───────────────┬───────────────┘
┌─────────────┐                       │               │
│ LiveKit +   │ ◄── adapter Go ───────┘               ▼
│ Gemini Live │   (buat sesi, injeksi konteks,   PostgreSQL 16+
│ / OpenAI    │    akhiri sesi, webhook usage)   (state kanonis)
│ Realtime    │                       │
└─────────────┘                       ▼
       Azure Pronunciation      Object storage privat (S3-compat)
       Cartesia TTS materi      Email transaksional (adapter)
       LLM teks (tutor/writing) Push notification (adapter, fase lanjut)
```

- Mobile hanya bicara ke dua tempat: API Go (`/v1`) dan transport voice
  (LiveKit) memakai token sesi berumur pendek yang diterbitkan Go.
  Mobile tidak tahu provider mana yang aktif.
- Go memegang state sesi voice, quota, dan ledger. Provider tidak pernah
  memutuskan entitlement.
- Worker adalah binary kedua dari modul yang sama; di deployment kecil
  boleh jalan sebagai proses terpisah di host yang sama. Tidak ada
  microservices/Kubernetes/Kafka (di luar scope sampai ada bukti + ADR).

## 3. Struktur `services/api/`

```
services/api/
  go.mod
  cmd/
    api/            # entrypoint HTTP server
    worker/         # entrypoint worker (outbox + job terjadwal)
    seed/           # importer seed konten (idempoten, lihat §10)
    adminctl/       # bootstrap admin pertama, reset MFA admin (CLI lokal)
  internal/
    platform/       # config, logging, request-id, error envelope, pgx pool,
                    # migrasi runner, outbox, idempotency, rate limit
    identity/       # register/login/refresh/verifikasi/reset, sesi, device, role
    learner/        # profil, onboarding, preferensi, consent
    curriculum/     # course/lesson/block/vocabulary, versi & publish
    learning/       # path, lesson progress, attempt, mastery, spaced repetition
    tutor/          # mode/scenario, percakapan teks, writing feedback
    voice/          # sesi voice, reservasi quota voice, transkrip, pronunciation
    assessment/     # tipe soal, attempt, scoring, hasil, review
    progress/       # XP/gems/streak/milestone/history/dashboard aggregate
    subscription/   # plan, entitlement, quota ledger, pembelian, invoice
    provider/       # registry konfigurasi per kemampuan, adapter, pagar biaya
    notification/   # notifikasi in-app, device token, email/push adapter
    contentadmin/   # authoring/review/publish, support lookup, audit log
    httpapi/        # routing /v1, middleware auth/role, handler tipis per domain
  migrations/       # file migrasi goose bernomor urut
  seeds/            # JSON seed konten berversi (sumber: seed mobile saat ini)
  openapi/          # openapi.yaml — kontrak mesin dari 04-api-contract.md
```

Aturan batas modul (dari base knowledge, ditegakkan review + lint import):

1. Antar-domain hanya lewat interface aplikasi yang diekspor domain
   pemilik (mis. `subscription.QuotaService` dipakai `voice`).
   Dilarang mengimpor repository/query domain lain.
2. `httpapi` hanya menerjemahkan HTTP ↔ service domain; tidak ada logika
   bisnis, SQL, atau keputusan quota di handler.
3. `provider` adalah satu-satunya package yang tahu SDK/HTTP provider
   AI/voice. Domain lain bicara ke interface kemampuan (§9).
4. `platform` tidak mengimpor domain mana pun.
5. Setiap domain memiliki tabelnya; join lintas domain untuk baca
   (dashboard) lewat query baca khusus di domain pemilik aggregate
   (`progress`), bukan menulis tabel domain lain.

Pemetaan modul implementation pack 02–15: 02→`platform`, 03→`identity`,
04→`learner`, 05→`curriculum`, 06→`learning`, 07→`voice`,
08→`provider`+`tutor` (orkestrasi di Go, bukan service Python),
09→`assessment`, 10→`progress`, 11→`subscription`, 12→mobile,
13→`contentadmin`, 14→`openapi/`+konvensi §4 dokumen kontrak,
15→strategi testing §13 dokumen ini.

## 4. Pilihan teknologi (ADR ringkas)

| Keputusan | Pilihan | Alasan / alternatif yang ditolak |
|---|---|---|
| Router HTTP | `net/http` stdlib (pattern routing Go ≥1.22) | Boring, nol dependensi; chi/gin tidak memberi apa-apa yang dibutuhkan slice ini |
| Akses SQL | `pgx/v5` + `sqlc` (query SQL eksplisit, tipe digenerate) | Preferensi dokumen sumber; ORM ditolak karena quota/ledger butuh kontrol transaksi & locking yang persis |
| Migrasi | `goose` (file SQL bernomor, di-embed ke binary) | Sederhana, jalan di CI dan lokal sama persis |
| Hash password | Argon2id (`golang.org/x/crypto/argon2`), parameter §6 | Standar OWASP; bcrypt cadangan bila memori server sangat kecil |
| Access token | JWT EdDSA (Ed25519), 15 menit | Verifikasi murah; kunci privat hanya di server, rotasi kunci via `kid` |
| Refresh token | Opaque 256-bit acak, disimpan sebagai hash SHA-256 | Bisa dicabut & dideteksi reuse; JWT refresh ditolak karena tidak bisa dicabut |
| ID | UUIDv7 digenerate aplikasi | Urut waktu (indeks ramah), tidak membocorkan urutan bisnis seperti serial |
| Queue | Outbox PostgreSQL + worker `SKIP LOCKED` | Satu sistem state; queue provider `[ASSUMPTION #12]` diputuskan ulang hanya bila throughput membuktikan |
| Rate limit | In-memory per instance (token bucket) + batas per akun di DB untuk endpoint mahal | Cukup untuk satu instance; pindah ke Redis bila multi-instance |
| Config | Environment variable, gagal start bila nilai production berupa placeholder dev | Security gate: config production menolak nilai dev |
| Log | `log/slog` JSON terstruktur, `request_id` di semua log, tanpa rahasia/PII berlebih | Stdlib, cukup |
| Go version | Go ≥1.24; versi persis dipin di `go.mod` (`go` + `toolchain`) saat slice dimulai dan diverifikasi di CI | Menghindari klaim versi "terbaru" yang tidak terverifikasi |

Dependensi backend belum disetujui di `SCOPE_CONTRACT.md`; daftar di atas
adalah usulan untuk dicatat alasannya di commit slice pertama, sesuai
aturan scope contract. Dependensi yang benar-benar masuk slice pertama
dijaga minimal: pgx, goose, x/crypto, pustaka JWT EdDSA kecil (atau
implementasi stdlib `crypto/ed25519` + encoding manual yang dites ketat —
diputuskan saat implementasi; preferensi pustaka terawat).

## 5. Skema PostgreSQL

### 5.1 Konvensi

- Nama tabel/ kolom `snake_case` jamak; PK `id uuid` (UUIDv7) kecuali
  konten published yang PK-nya `(slug, version)` dengan `slug text`.
- Semua waktu `timestamptz` UTC; API mengeluarkan ISO-8601 UTC.
- `created_at`/`updated_at` di semua tabel mutable; tabel ledger/attempt
  hanya `created_at` (append-only, tidak ada UPDATE/DELETE dari aplikasi;
  ditegakkan hak akses role DB aplikasi + trigger penolak bila perlu).
- Uang: `amount_minor bigint` + `currency char(3)`. Biaya provider:
  `*_micro_usd bigint`.
- Enum sebagai `text` + `CHECK` (bukan tipe enum PG) supaya migrasi
  penambahan nilai murah; nilai enum kanonis didaftarkan di §5.3 dan
  dokumen kontrak.
- JSONB hanya untuk: payload block konten, konfigurasi provider
  non-rahasia, detail audit, payload outbox, preferensi ekstensibel.
  Field yang di-query/di-join/di-agregasi adalah kolom betulan.
- Soft delete hanya untuk akun pengguna (tombstone saat hapus akun,
  §6.6); data belajar benar-benar dihapus. Konten tidak dihapus,
  di-`archived`.
- FK `ON DELETE CASCADE` hanya di dalam agregat milik pengguna
  (hapus akun); konten yang dirujuk attempt memakai `RESTRICT` supaya
  riwayat tidak yatim.

### 5.2 Tabel per domain

**identity**

| Tabel | Kolom kunci & relasi |
|---|---|
| `users` | `id`, `email citext UNIQUE` (dinormalisasi lowercase), `password_hash` (Argon2id, null bila hanya sosial), `name`, `locale`, `role` (`learner`/`admin`), `status` (`active`/`suspended`/`deleted`), `email_verified_at`, `mfa_secret_ciphertext` (admin), `deleted_at` |
| `auth_sessions` | `id`, `user_id FK`, `device_name`, `platform`, `created_at`, `last_active_at`, `revoked_at`, `revoke_reason` — satu baris per device login (layar B7) |
| `refresh_tokens` | `id`, `session_id FK`, `family_id`, `token_hash bytea UNIQUE`, `issued_at`, `expires_at`, `used_at`, `replaced_by_id`, `revoked_at` — rantai rotasi per family (§6) |
| `email_verifications` | `user_id FK`, `code_hash`, `expires_at`, `attempts`, `consumed_at` |
| `password_resets` | `user_id FK`, `token_hash UNIQUE`, `expires_at`, `consumed_at` |
| `social_identities` | `user_id FK`, `provider` (`google`/`apple`), `subject`, `UNIQUE(provider, subject)` |

**learner**

| Tabel | Kolom kunci & relasi |
|---|---|
| `learner_profiles` | `user_id PK/FK`, `estimated_level` (CEFR, hanya diubah hasil placement/periodic-review), `timezone` (IANA, untuk streak & reminder), `onboarding jsonb` (goals, experience, dailyMinutes, interests, pilihan notifikasi/mikrofon, completed — bentuk `OnboardingAnswers` mobile), `onboarding_completed_at` |
| `user_preferences` | `user_id PK/FK`, `learning jsonb`, `accessibility jsonb`, `notifications jsonb`, `privacy jsonb`, `theme_mode` — bentuk persis `LearningPrefs`/`AccessibilityPrefs`/`NotificationPrefs`/`PrivacyPrefs` mobile, divalidasi skema di Go |
| `consents` | `id`, `user_id FK`, `kind` (`recording`/`ai_processing`/`analytics`/`marketing`), `granted bool`, `policy_version`, `recorded_at`, `source` — append-only; status terkini = baris terakhir per kind |

**curriculum** (konten berversi; `slug` = id yang dilihat mobile)

| Tabel | Kolom kunci & relasi |
|---|---|
| `courses` | `slug`, `version`, `status` (`draft`/`in_review`/`published`/`archived`), `title`, `outcome`, `description`, `level_from`, `level_to`, `topics text[]`, `skills text[]`, `prerequisites`, `icon`, `pro_only bool`, `published_at`; PK `(slug, version)`; satu versi published per slug (unique index parsial) |
| `lessons` | `slug`, `version`, `course_slug`, `status`, `title`, `objective`, `kind`, `skill`, `level`, `duration_minutes`, `xp_reward`, `transcript`, `article`, `writing_prompt`, `sort_order`; PK `(slug, version)` |
| `lesson_blocks` | `lesson_slug`, `lesson_version`, `block_id` (id lokal seperti `b1`), `sort_order`, `kind`, `title`, `body`, `detail`, `vocabulary_slug`, `question jsonb` — question menyimpan `correctIndex`+`explanation` di server saja, tidak dikirim sebelum dijawab (§15) |
| `vocabulary_items` | `slug`, `version`, `status`, `word`, `part_of_speech`, `phonetic`, `definition`, `example`, `translation_id`, `related text[]`, `level` |
| `lesson_vocabulary` | `lesson_slug`, `lesson_version`, `vocabulary_slug`, `sort_order` |
| `tutor_modes` / `scenarios` | bentuk `TutorMode`/`Scenario` mobile + `status`, `version`; scenario menyimpan `system_prompt_template` server-only (tidak pernah ke mobile) |
| `pronunciation_phrases` | `slug`, `phrase`, `focus`, `level`, `status`, `sort_order` |
| `faqs`, `legal_documents` | `slug`, `version`, `status`, isi; legal berversi untuk consent `policy_version` |

**learning / progress**

| Tabel | Kolom kunci & relasi |
|---|---|
| `lesson_progress` | `user_id`, `lesson_slug`, `lesson_version`, `state` (`in_progress`/`completed`), `current_step`, `attempts`, `best_score`, `xp_awarded`, `completed_at`; PK `(user_id, lesson_slug)` |
| `saved_vocabulary` / `lesson_bookmarks` | `user_id`, slug, `created_at`; PK gabungan |
| `skill_mastery` | `user_id`, `skill`, `score 0–100`, `evidence text`, `next_step text`, `updated_at`; PK `(user_id, skill)` — sumber `SkillProgress`; tren mingguan dari `skill_score_snapshots` (`user_id`, `skill`, `week_start`, `score`) yang ditulis worker |
| `xp_ledger` | append-only: `user_id`, `kind` (`xp`/`gems`), `delta`, `reason` (`lesson_complete`/`assessment`/`conversation`/`milestone`/…), `ref_type`, `ref_id`, `created_at`; saldo = `SUM(delta)` (di-cache di `learner_profiles` bila perlu, ledger tetap sumber kebenaran) |
| `daily_activity` | `user_id`, `activity_date` (tanggal lokal pengguna), `minutes`, `speaking_minutes`, `sessions`, `xp_earned`; PK `(user_id, activity_date)` — sumber streak, menit hari ini, grafik mingguan/bulanan. Menit hanya dari event server (sesi/lesson selesai), tidak dari klaim mobile |
| `milestones` / `user_milestones` | definisi (`slug`, `target`, `metric`) dan pencapaian (`user_id`, `milestone_slug`, `achieved_at`, `progress`) |
| `history_entries` | `id`, `user_id`, `type` (`lesson`/`voice`/`assessment`/`writing`/`conversation`), `title`, `duration_minutes`, `score_label`, `xp_earned`, `lesson_slug`, `ref_id`, `occurred_at` — bentuk `HistoryEntry` mobile; ditulis server saat event selesai, bukan oleh mobile |
| `writing_drafts` | `user_id`, `lesson_slug`, `text`, `updated_at`; PK gabungan |

**tutor / voice / assessment**

| Tabel | Kolom kunci & relasi |
|---|---|
| `conversations` | `id`, `user_id`, `mode_slug`, `scenario_slug`, `channel` (`text`/`voice`), `setup jsonb` (bentuk `ConversationSetup`), `title`, `started_at`, `ended_at`, `duration_seconds`, `summary` |
| `conversation_messages` | `id`, `conversation_id FK`, `speaker` (`learner`/`tutor`/`system`), `text`, `correction`, `explanation`, `reported_at`, `created_at` |
| `voice_sessions` | `id`, `user_id`, `conversation_id FK`, `provider_config_id FK`, `provider_session_ref`, `status` (`reserved`/`active`/`wrapping_up`/`ended`/`cutoff`/`failed`/`expired`), `setup jsonb`, `started_at`, `last_heartbeat_at`, `ended_at`, `billed_seconds`, `end_reason` |
| `voice_transcript_segments` | `id`, `voice_session_id FK`, `speaker`, `text`, `started_ms`, `ended_ms`, `confidence`, `source` (`provider`/`stt`) |
| `pronunciation_attempts` | `id`, `user_id`, `phrase_slug`, `provider_config_id`, `audio_object_key` (null bila retensi session-only), `scores jsonb` (akurasi/fluency/prosody/per-fonem dari Azure), `overall_score`, `created_at` |
| `assessment_types` | `slug` (`placement`/`skill-check`/`lesson-quiz`/`periodic-review`), `title`, `description`, `duration_minutes`, `skills text[]`, `affects_path`, `timed`, `retake_cooldown_days` |
| `assessment_questions` | `slug`, `version`, `status`, `kind`, `skill`, `prompt`, `passage`, `transcript`, `options jsonb`, `pairs jsonb`, `points`, dan kolom server-only `correct_index`, `accepted_answers text[]`, `explanation`, `rubric jsonb` |
| `assessment_attempts` | `id`, `user_id`, `type_slug`, `status` (`in_progress`/`paused`/`submitted`/`scored`/`expired`), `question_slugs text[]` (set yang dibekukan saat mulai), `started_at`, `submitted_at`, `score_percent`, `estimated_level`, `skill_scores jsonb`, `strengths text[]`, `priorities text[]` |
| `assessment_answers` | `attempt_id FK`, `question_slug`, `value text`, `correct bool null` (null = dinilai rubrik), `points_earned`, `feedback`; PK `(attempt_id, question_slug)` |

**subscription / quota** (inti §7–§8)

| Tabel | Kolom kunci & relasi |
|---|---|
| `plans` | `slug` (`free`/`pro-monthly`/`pro-annual`), `name`, `tagline`, `interval` (`free`/`month`/`year`), `recommended`, `active`, `sort_order` |
| `plan_prices` | `plan_slug`, `currency`, `amount_minor`, `store_product_id` (App Store/Play), `active_from` — harga per mata uang/store; `priceLabel` mobile diturunkan server dari baris ini |
| `plan_entitlements` | `plan_slug`, `feature_code`, `limit_value` (detik untuk menit, jumlah untuk assessment, `-1` = tanpa batas), `period` (`month`/`subscription_period`/`none`); PK `(plan_slug, feature_code)` |
| `subscriptions` | `id`, `user_id`, `plan_slug`, `status` (`active`/`cancelled`/`expired`/`grace`/`refunded`), `source` (`app_store`/`google_play`/`manual_grant`), `store_original_transaction_id`, `current_period_start`, `current_period_end`, `cancel_at_period_end`, `auto_renew` |
| `purchase_receipts` | `id`, `user_id`, `source`, `receipt_hash UNIQUE`, `raw_payload jsonb`, `verified_at`, `subscription_id FK` — idempotency verifikasi pembelian |
| `invoices` | `id`, `user_id`, `subscription_id FK`, `amount_minor`, `currency`, `status`, `issued_at`, `store_invoice_ref` |
| `quota_accounts` | `id`, `user_id`, `feature_code`, `period_start`, `period_end`, `limit_value`, `committed_value`, `UNIQUE(user_id, feature_code, period_start)` — baris yang di-lock saat reservasi |
| `usage_reservations` | `id`, `quota_account_id FK`, `user_id`, `feature_code`, `ref_type` (`voice_session`/`text_conversation`/`assessment`), `ref_id`, `reserved_value`, `committed_value`, `status` (`active`/`committed`/`released`/`expired`), `heartbeat_at`, `expires_at`, `idempotency_key UNIQUE` |
| `usage_ledger` | append-only: `id`, `user_id`, `feature_code`, `kind` (`grant`/`reserve`/`commit`/`release`/`adjust`/`expire`), `delta_value`, `balance_after`, `reservation_id FK null`, `ref_type`, `ref_id`, `reason`, `created_at` |

**provider / platform / admin**

| Tabel | Kolom kunci & relasi |
|---|---|
| `provider_configs` | `id`, `capability` (§9), `provider_key`, `display_name`, `priority`, `enabled`, `model`, `voice`, `cost_params jsonb` (mis. `perMinuteMicroUsd`), `daily_budget_micro_usd`, `on_budget_exceeded` (`fallback`/`reject`), `config jsonb` non-rahasia, `api_key_ciphertext`, `api_key_last4`, `updated_by`, `updated_at`; `UNIQUE(capability, provider_key)` |
| `provider_daily_spend` | `spend_date` (UTC), `provider_config_id FK`, `estimated_cost_micro_usd`, `reserved_cost_micro_usd`, `sessions`, `seconds`; PK `(spend_date, provider_config_id)` — baris pagar biaya yang di-lock |
| `provider_usage_events` | `id`, `provider_config_id`, `voice_session_id null`, `external_event_id UNIQUE` (idempotency webhook), `seconds`, `input_tokens`, `output_tokens`, `cost_micro_usd`, `raw_payload jsonb`, `received_at` |
| `prompt_templates` | `slug`, `version`, `capability`, `template text`, `active` — persona/instruksi tutor milik Go (§9.3) |
| `notifications` | `id`, `user_id`, `kind` (`reminder`/`recommendation`/`subscription`/`product`), `title`, `body`, `read_at`, `created_at` |
| `device_tokens` | `user_id`, `platform`, `token UNIQUE`, `last_seen_at`, `revoked_at` |
| `content_reports` | `id`, `user_id`, `target_type`, `target_id`, `reason`, `status` (`open`/`triaged`/`closed`), `created_at` |
| `data_requests` | `id`, `user_id`, `kind` (`export`/`delete`), `status`, `object_key`, `requested_at`, `completed_at` |
| `audit_log` | append-only: `id`, `actor_user_id`, `action`, `target_type`, `target_id`, `detail jsonb`, `ip`, `created_at` — semua mutasi admin |
| `outbox_events` | `id`, `aggregate_type`, `aggregate_id`, `event_type`, `payload jsonb`, `created_at`, `processed_at`, `attempts`, `last_error` |
| `idempotency_keys` | `key`, `user_id`, `endpoint`, `request_hash`, `response_status`, `response_body jsonb`, `created_at`, `expires_at`; PK `(user_id, key)` |

Indeks penting: `users(email)`; `refresh_tokens(token_hash)`;
`auth_sessions(user_id) WHERE revoked_at IS NULL`;
`lesson_progress(user_id, state)`; `history_entries(user_id, occurred_at DESC)`;
`conversations(user_id, started_at DESC)`;
`voice_sessions(user_id, status)` + parsial `WHERE status IN ('reserved','active')`
untuk cek sesi konkuren; `usage_reservations(quota_account_id, status)`;
`usage_ledger(user_id, feature_code, created_at)`;
`assessment_attempts(user_id, type_slug, submitted_at DESC)`;
`notifications(user_id, read_at, created_at DESC)`;
`outbox_events(created_at) WHERE processed_at IS NULL`;
unique parsial satu versi `published` per slug konten.

### 5.3 Enum kanonis

Menutup lubang audit #7 untuk slice ini: `CefrLevel`
(`Pre-A1,A1,A2,B1,B2,C1,C2`), `SkillKey` (7 nilai mobile), `LessonKind`,
`LessonBlock.kind`, `QuestionKind`, `AssessmentTypeId`, `PathNodeState`
— semua persis tipe mobile. Tambahan server: `role`, `user.status`,
`content.status`, `voice_session.status`, `reservation.status`,
`ledger.kind`, `feature_code` (`voice_seconds`, `tutor_seconds`,
`assessments`, `pronunciation_attempts`), `capability`
(`realtime_conversation`, `pronunciation_assessment`, `tts_material`,
`text_tutor`), `provider_key` (`gemini_live`, `openai_realtime_mini`,
`azure_pronunciation`, `cartesia_tts`, `deepgram_voice` khusus spike),
`subscription.status`, `consent.kind`. Nilai baru hanya ditambah lewat
migrasi + update dokumen kontrak, tidak pernah diganti maknanya.

### 5.4 Migrasi

- File `migrations/NNNN_nama.sql` (goose, `up`+`down`), dijalankan
  eksplisit (`api migrate` / langkah deploy), bukan diam-diam saat start
  di production.
- Pola expand→migrate→contract untuk perubahan yang tidak kompatibel;
  tidak ada migrasi destruktif pada tabel ledger/attempt/audit.
- Seed konten terpisah dari migrasi (§10); migrasi hanya skema + data
  referensi yang wajib ada agar sistem jalan (plan `free`, assessment
  types) — itupun lewat seed agar satu jalur.

## 6. Auth, sesi, dan role admin

### 6.1 Password & pendaftaran

- Hash Argon2id: memori 64 MiB, iterasi 3, paralelisme 2, salt 16 byte
  acak, output 32 byte; parameter disimpan di string hash (format PHC)
  agar bisa dinaikkan kelak dan di-rehash saat login berikutnya.
- Kebijakan password: minimal 10 karakter, cek daftar password umum,
  tidak ada aturan kompleksitas simbol. Email dinormalisasi
  (trim+lowercase, `citext`), unik.
- Register → akun `active` tapi `email_verified_at` kosong; kode
  verifikasi 6 digit dikirim via email, disimpan sebagai hash,
  berlaku 15 menit, maks 5 percobaan, kirim ulang maks 1/60 detik dan
  5/jam. Fitur berbayar/voice mensyaratkan email terverifikasi;
  belajar teks boleh jalan sebelum verifikasi `[ASSUMPTION — sesuaikan
  dengan keputusan segmen #1]`.
- Login gagal tidak membedakan email tak dikenal vs password salah
  (pesan sama, waktu respons disamakan dengan verifikasi hash dummy).
- Rate limit login/register/reset: per IP dan per email (token bucket),
  lockout progresif per akun setelah kegagalan beruntun.
- Reset password: token opaque 256-bit di tautan email, hash disimpan,
  sekali pakai, berlaku 60 menit; sukses reset mencabut semua
  `auth_sessions` pengguna.
- Social sign-in (layar B6): mobile mengirim ID token Google/Apple;
  Go memverifikasi tanda tangan, issuer, audience, expiry ke JWKS
  provider, lalu menautkan/membuat akun via `social_identities`.
  Email dari provider yang terverifikasi menandai `email_verified_at`.
  `[ASSUMPTION: provider sosial = Google + Apple; konfirmasi sebelum
  dibangun, bergantung segmen #1]`

### 6.2 Access + refresh token, rotasi, reuse detection

- **Access token**: JWT EdDSA, umur **15 menit**, klaim `sub` (user id),
  `sid` (auth session id), `role`, `iat`, `exp`, `jti`. Dikirim mobile
  sebagai `Authorization: Bearer …`; disimpan mobile di secure storage
  (bukan AsyncStorage biasa — kebutuhan integrasi mobile dicatat di
  dokumen kontrak).
- **Refresh token**: opaque 256-bit, umur **30 hari** per token dengan
  batas absolut family **90 hari**; hanya hash SHA-256 yang disimpan.
- **Rotasi**: setiap `POST /v1/auth/refresh` menandai token lama
  `used_at`, menerbitkan token baru dalam `family_id` yang sama, dan
  access token baru. Klien wajib mengganti token tersimpan.
- **Reuse detection**: refresh token yang sudah `used_at` dipakai lagi
  → seluruh family + `auth_sessions` dicabut, event keamanan dicatat,
  respons `401 TOKEN_REUSE_DETECTED`. Ini menandakan token bocor.
- **Pencabutan device (B7)**: `DELETE /v1/auth/sessions/{id}` mencabut
  sesi; karena access token berumur pendek, pencabutan efektif penuh
  ≤15 menit. Untuk endpoint sensitif (admin, ubah email/password,
  hapus akun, buat sesi voice) server juga memeriksa `sid` masih aktif
  di DB (indeks PK, murah) sehingga pencabutan langsung berlaku di sana.
- Logout mencabut sesi saat ini di server (security gate), bukan hanya
  menghapus token di mobile.

### 6.3 Role admin

- `users.role`: `learner` | `admin`. Tidak ada RBAC granular dulu;
  admin adalah operator internal (konten, provider, support lookup,
  penyesuaian quota). Role hanya bisa diberikan lewat CLI `adminctl`
  atau oleh admin lain (tercatat audit), tidak pernah dari payload
  register.
- MFA TOTP admin bisa di-on/off oleh admin sendiri (keputusan
  Juragan 27 Des 2026, doc 77; menggantikan "wajib permanen" yang
  dulu menyelesaikan kontradiksi audit #9). Default off; admin yang
  mengaktifkan wajib memasukkan kode TOTP/kode pemulihan untuk
  membuka permukaan admin pada tiap sesi baru. Secret TOTP
  terenkripsi at-rest (§9.4), kode pemulihan hanya tersimpan
  sebagai hash.
- Semua endpoint `/v1/admin/*`: deny-by-default, cek role di middleware
  + cek sesi aktif, setiap mutasi menulis `audit_log`. Admin tidak bisa
  membaca password hash, API key provider (hanya `last4`), atau isi
  transkrip pengguna kecuali lewat support lookup yang tercatat audit
  dengan alasan.
- Bootstrap admin pertama: `adminctl create-admin` dijalankan operator
  di server (email+password dari prompt/env sesaat), bukan endpoint
  publik.

### 6.4 Otorisasi

Setiap query data pengguna selalu ter-scope `user_id = sub`; akses lintas
pengguna mengembalikan `404` (bukan 403) agar tidak membocorkan
keberadaan. Konten `pro_only` dicek entitlement di server saat lesson/
course/scenario diakses, bukan hanya disembunyikan UI.

### 6.5 Consent & privasi

- Consent perekaman eksplisit sebelum sesi voice pertama (security
  gate): `POST /v1/me/consents` mencatat versi kebijakan; membuat sesi
  voice tanpa consent `recording` aktif → `403 CONSENT_REQUIRED`.
- Retensi mengikuti `PrivacyPrefs.recordingRetention` pengguna dan
  keputusan terbuka #10 `[NEEDS CLARIFICATION]`: default
  `session-only` (audio tidak disimpan; transkrip disimpan sebagai
  bahan feedback kecuali pengguna memilih sebaliknya). Worker retensi
  menghapus audio/transkrip kedaluwarsa dan membuktikan penghapusan di
  log audit.
- Segmen/usia `[NEEDS CLARIFICATION #1]`: skema menyediakan
  `consents` + `policy_version` dan gerbang consent, tetapi rezim
  pengguna di bawah umur (persetujuan orang tua dsb.) **tidak**
  dirancang di sini dan harus diputuskan sebelum kode fitur backend
  dirilis ke segmen itu.

### 6.6 Ekspor & hapus akun

`POST /v1/me/data-export` → job worker menyusun JSON (profil, progres,
riwayat, percakapan, transkrip, ledger) ke object storage privat,
tautan unduh bertanda tangan berumur pendek. `DELETE /v1/me` dengan
konfirmasi password → cabut semua sesi, hapus data belajar/transkrip/
memory, anonimkan baris `users` (tombstone email hash untuk mencegah
klaim ulang trial), batalkan entitlement; catatan keuangan/ledger
dianonimkan sesuai kewajiban retensi pembayaran. Keduanya tercatat di
`data_requests`.

## 7. Entitlement & subscription

- **Plan adalah data, bukan kode**: `plans` + `plan_prices` +
  `plan_entitlements`. Angka awal mengikuti keputusan terkunci strategi
  harga: Free ±10 menit voice; Pro $4.99/bulan atau $39.99/tahun,
  quota voice ±300 menit/bulan. **Catatan konflik**: seed mobile saat
  ini menampilkan $9.99/$59.99 — nilai server menang; seed mobile
  diperbarui saat integrasi (dokumen kontrak §9). Angka final
  dikonfirmasi setelah spike biaya nyata, jadi tidak ada angka harga/
  quota yang di-hardcode di Go.
- **Feature code & limit** (satuan internal detik untuk waktu):
  `voice_seconds` (Free 600, Pro 18.000), `tutor_seconds` (percakapan
  teks+voice gabungan sesuai tampilan Usage mobile — diputuskan:
  `tutor_seconds` adalah payung, `voice_seconds` sub-batas voice;
  keduanya dipotong saat sesi voice, hanya `tutor_seconds` saat teks),
  `assessments` (Free 3, Pro 30 per periode), `pronunciation_attempts`
  (mengikuti voice; limit terpisah agar Azure bisa dipagari).
  Konten pro bukan feature code quota melainkan flag `pro_only` +
  cek plan berbayar aktif.
- **Periode quota**: pengguna Free = bulan kalender UTC; pengguna Pro =
  periode subscription (`current_period_start..end`). `quota_accounts`
  dibuat malas (lazy) saat pertama dibutuhkan dalam periode, limit
  disalin dari entitlement plan saat itu (snapshot; perubahan plan di
  tengah periode membuat akun periode baru, sisa lama tidak hangus
  diam-diam — prorata disederhanakan: limit baru berlaku penuh,
  pemakaian terbawa).
- **Sumber kebenaran pembelian**: store (App Store / Google Play).
  Mobile mengirim receipt/purchase token; Go memverifikasi ke store,
  menulis `purchase_receipts` (idempoten via `receipt_hash`), lalu
  mengaktifkan `subscriptions`. Webhook store (App Store Server
  Notifications / Play RTDN) memperbarui status (renew, cancel, refund,
  grace). Klaim mobile tidak pernah dipercaya (security gate).
  `manual_grant` untuk pemberian admin (beta/kompensasi), tercatat audit.
- **Status turunan untuk mobile** (`SubscriptionState`): `planId`,
  `status` (`active`/`cancelled`/`free` — `cancelled` berarti
  `cancel_at_period_end` tapi masih dalam periode), `renewalDate`,
  `billingSource`, `usage` dari `quota_accounts`, `invoices`.
  Cancel dari mobile hanya mengarahkan ke pengelolaan store + menandai
  niat; status akhir dari webhook store.
- Restore purchase: verifikasi ulang receipt yang sama, idempoten,
  mengembalikan subscription aktif bila ada.

## 8. Quota ledger + reservasi sesi voice

Ini mekanisme yang hilang di dokumen sumber (audit kritis #4, keputusan
terbuka #5). Prinsip: **tidak ada sesi voice tanpa reservasi atomik;
tidak ada menit berjalan tanpa heartbeat; server yang memutus, bukan
mobile yang berjanji berhenti.**

### 8.1 Model

- `usage_ledger` append-only adalah riwayat; `quota_accounts.committed_value`
  + reservasi aktif adalah keadaan terkini. Saldo tersedia =
  `limit_value − committed_value − Σ(reserved_value − committed_value
  reservasi aktif)`.
- Reservasi per sesi, dipotong per **chunk**: chunk awal dan tiap
  perpanjangan = `min(300 detik, sisa quota, sisa batas durasi sesi)`.
  Batas durasi satu sesi: dapat dikonfigurasi per plan (awal: Free
  10 menit, Pro 30 menit) agar satu sesi tidak menghabiskan sebulan.
- Satu pengguna maks **1 sesi voice aktif** (unique parsial + cek di
  transaksi); sesi kedua → `409 SESSION_ALREADY_ACTIVE`.

### 8.2 Alur reserve → heartbeat/commit → release

1. **Reserve** (`POST /v1/voice/sessions`, wajib `Idempotency-Key`):
   satu transaksi DB — kunci baris `quota_accounts` (`voice_seconds`
   dan `tutor_seconds`) `FOR UPDATE`; hitung saldo; bila 0 →
   `403 QUOTA_EXHAUSTED` (dengan `resetDate`); buat `voice_sessions`
   (`reserved`), `usage_reservations` chunk awal, baris ledger
   `reserve`; cek pagar biaya provider dan pilih provider (§9.2) dalam
   transaksi yang sama; commit. Baru setelah itu adapter membuat sesi
   provider/LiveKit room dan mengembalikan token sesi pendek ke mobile.
   Bila pembuatan sesi provider gagal → reservasi di-`release` penuh.
2. **Heartbeat** (`POST /v1/voice/sessions/{id}/heartbeat`, tiap
   **30 detik** dari mobile): server menghitung detik berlalu dari
   jam server (`started_at`/heartbeat terakhir), bukan klaim mobile.
   Transaksi: commit detik berlalu ke ledger (`commit`,
   `committed_value` naik), lalu perpanjang reservasi chunk berikutnya
   bila saldo masih ada. Respons berisi `remainingSeconds`,
   `quotaRemainingSeconds`, `action`: `continue` | `wrap_up`
   (≤60 detik tersisa) | `stop` (quota/batas sesi habis).
3. **Cutoff**: saat `action=stop` atau heartbeat berhenti, server
   mengakhiri sesi di provider lewat adapter (tutup LiveKit room /
   disconnect provider) — tidak menunggu mobile patuh. Status sesi
   `cutoff`, `end_reason=quota_exhausted|max_duration|heartbeat_lost`.
   Peringatan `wrap_up` memberi tutor kesempatan menutup percakapan
   dengan sopan sebelum diputus.
4. **End normal** (`POST /v1/voice/sessions/{id}/end`): commit detik
   aktual terakhir, `release` sisa reservasi yang tidak terpakai,
   simpan transkrip, tulis `history_entries` + XP + `daily_activity`,
   picu feedback/summary async via outbox.
5. **Reaper** (worker, tiap 30 detik): reservasi `active` dengan
   `heartbeat_at` lebih tua dari **90 detik** → commit hanya sampai
   heartbeat terakhir + toleransi 30 detik, release sisanya, akhiri
   sesi provider bila masih hidup, status `expired`. Sesi yang
   ditinggalkan tidak membakar quota pengguna maupun biaya provider
   tanpa batas.
6. **Rekonsiliasi provider**: webhook usage provider masuk ke
   `provider_usage_events` (idempoten via `external_event_id`).
   Detik provider dibandingkan detik ter-commit: selisih kecil
   (<5 detik/sesi) dicatat saja; selisih besar menulis ledger `adjust`
   dengan alasan dan alert. Ledger pengguna tidak pernah dihitung
   ulang dari nol oleh webhook — tidak ada double-count (audit #8):
   quota pengguna milik `subscription`, biaya provider milik
   `provider`, keduanya bertemu hanya di rekonsiliasi ini.

### 8.3 Konkurensi & idempotency

- Semua mutasi quota dalam transaksi yang mengunci baris
  `quota_accounts` pengguna+feature+periode; dua request bersamaan
  terserialisasi di baris itu. Uji konkurensi wajib (§13): N reservasi
  paralel tidak pernah melebihi limit.
- `POST` pembuat sesi/attempt/pembelian wajib `Idempotency-Key`;
  pengulangan dengan key sama mengembalikan respons tersimpan
  (`idempotency_keys`), key sama payload beda → `409`.
- Percakapan teks memakai pola sama versi ringan: reservasi per pesan
  tidak perlu; `tutor_seconds` dipotong per menit aktif percakapan
  teks yang diukur server dari timestamp pesan, dicek sebelum balasan
  AI dibuat (`403 QUOTA_EXHAUSTED` bila habis). Assessment: reservasi
  1 slot saat attempt dimulai, commit saat submit, release bila
  attempt kedaluwarsa tanpa submit.

### 8.4 Contoh angka

Free 600 detik: sesi pertama reserve 300, heartbeat memperpanjang
sampai 600, `wrap_up` di detik 540, cutoff di 600. Pro 18.000 detik
dengan batas sesi 1.800: maks 10 sesi penuh/bulan. Di biaya Gemini Live
±$0.013/menit, pengguna Pro penuh 300 menit ≈ $3.90 (sesuai riset);
pagar harian §9.2 melindungi dari lonjakan tak terduga.

## 9. Provider per kemampuan + pagar biaya

### 9.1 Kemampuan & adapter

Empat kemampuan, masing-masing interface adapter sendiri di package
`provider`; domain memanggil kemampuan, bukan vendor:

| Kemampuan | Isi awal (keputusan terkunci) | Operasi adapter (konseptual) |
|---|---|---|
| `realtime_conversation` | Gemini Live via LiveKit (utama), OpenAI Realtime mini (cadangan) | buat sesi (konteks+persona), terbitkan token transport, akhiri sesi, terima webhook usage/transkrip |
| `pronunciation_assessment` | Azure Pronunciation Assessment | nilai potongan audio → skor fonem/prosody terstruktur |
| `tts_material` | Cartesia | sintesis audio materi → object storage (di-cache, sekali untuk semua pengguna) |
| `text_tutor` | LLM teks (vendor dipilih saat slice tutor; belum terkunci) | balasan percakapan teks + koreksi, feedback writing — keluaran JSON tervalidasi skema |

Deepgram hanya untuk spike (kredit gratis), didaftarkan sebagai
`provider_key` non-produksi agar hasil spike bisa dibandingkan lewat
jalur yang sama. ElevenLabs/Vapi/Retell/Hume tidak dibangun (ditolak
keputusan terkunci). Urutan bangun: interface + konfigurasi sejak awal,
isi satu provider dulu (Gemini Live) sampai terbukti, lalu Azure,
cadangan OpenAI menyusul.

Keluaran AI selalu divalidasi skema JSON di Go sebelum disimpan/dikirim
ke mobile; respons tidak valid = error provider, bukan data pengguna.
Setiap hasil AI menyimpan provenance: `provider_config_id`, model,
versi prompt template, waktu.

### 9.2 Routing, fallback, pagar biaya harian

- Admin mengatur per kemampuan: daftar provider terurut `priority`,
  `enabled`, model/voice, `cost_params` (biaya tercatat, mis.
  `perMinuteMicroUsd: 13000` untuk Gemini Live), `daily_budget_micro_usd`,
  `on_budget_exceeded` (`fallback`|`reject`), dan kill switch
  (`enabled=false`). Perubahan berlaku tanpa deploy (dibaca per
  pembuatan sesi, cache ≤30 detik).
- **Pagar biaya**: sebelum sesi dibuat, transaksi yang sama dengan
  reservasi quota mengunci `provider_daily_spend` hari UTC berjalan dan
  menambahkan estimasi biaya chunk awal ke `reserved_cost_micro_usd`.
  Bila `estimated + reserved` melewati `daily_budget_micro_usd`:
  `fallback` → coba provider prioritas berikutnya; `reject` (atau semua
  penuh) → `503 PROVIDER_BUDGET_EXHAUSTED` dan tidak ada reservasi
  quota pengguna yang tertinggal. Heartbeat menambahkan estimasi biaya
  chunk perpanjangan dengan cara yang sama; pagar tercapai di tengah
  sesi → sesi diakhiri sopan di batas chunk (`wrap_up` lalu `stop`,
  `end_reason=provider_budget`), bukan diputus kasar di tengah kalimat
  kecuali kill switch darurat.
- Biaya aktual dari webhook usage menggantikan estimasi di
  `provider_daily_spend.estimated_cost_micro_usd`; selisih estimasi vs
  aktual terlihat di dashboard admin per provider per hari.
- Alert (log + notifikasi admin) pada 80% dan 100% pagar harian, dan
  pada lonjakan biaya per sesi di luar kewajaran (security gate:
  monitoring lonjakan biaya provider).
- Paksa pindah dari admin: ubah `priority`/`enabled`; sesi berjalan
  tidak dipindah di tengah jalan, sesi baru mengikuti konfigurasi baru.

### 9.3 Persona, konteks, memory (menjawab audit #5/#6)

Provider speech-to-speech tidak menjalankan orchestration kita, jadi
**Go menyusun bundel konteks saat sesi dibuat** dan menyuntikkannya lewat
adapter: persona tutor dari `prompt_templates` (berversi), scenario
(role, objective, opening line), level CEFR + kesulitan + gaya koreksi
dari `ConversationSetup`, ringkasan memory belajar terbatas (kekuatan/
prioritas terakhir, kosakata tersimpan terakhir — seminimal mungkin,
tanpa data pengguna lain), dan instruksi bahasa penjelasan. Mobile tidak
pernah mengirim system prompt. Kepemilikan: prompt/memory/routing milik
Go (`provider`+`tutor`); provider hanya menjalankan sesi. Hasil sesi
(transkrip, koreksi, ringkasan) kembali ke Go untuk divalidasi dan
disimpan sebagai state kanonis. Mekanisme injeksi persis per provider
(session config Gemini vs LiveKit agent) dibuktikan di spike; kontrak
adapter menyembunyikan perbedaan itu dari domain `voice`.

### 9.4 Rahasia provider

Sesuai keputusan terkunci: API key terenkripsi di server, mobile hanya
token sesi pendek. Implementasi rancangan: AES-256-GCM envelope
encryption, kunci master dari secret manager/environment (bukan DB,
bukan repo), nonce per baris; admin menulis key lewat endpoint khusus
(write-only, respons hanya `api_key_last4`), rotasi = tulis key baru;
key tidak pernah muncul di log/audit detail. Token transport voice
(LiveKit JWT / ephemeral provider) diterbitkan Go, terikat
`voice_session_id` + pengguna, umur ≤ durasi chunk + toleransi,
diperbarui lewat heartbeat bila perlu.

## 10. Konten & strategi seed

- **Sumber seed awal adalah seed mobile saat ini** (`seed.ts`): 7 course,
  12 lesson, 8 vocabulary, 6 tutor mode, 6 scenario, 4 frasa
  pronunciation, 4 assessment type, 10 soal, 3 plan, 7 milestone, 7 FAQ.
  Isi itu konten contoh/demo — cukup untuk membuktikan jalur, **bukan**
  scope konten produksi (`[NEEDS CLARIFICATION #3]`: scope CEFR, jumlah
  lesson, penulis/validator, lisensi belum diputuskan).
- Seed disimpan sebagai file JSON berversi di `services/api/seeds/`
  (satu file per jenis konten), diimpor `cmd/seed`: upsert idempoten
  berdasarkan `(slug, version)`, menolak menimpa versi yang sudah
  `published` dengan isi berbeda (naikkan versi), mencetak ringkasan
  dibuat/diperbarui/dilewati. Aman dijalankan ulang di setiap deploy.
- Plan seed memakai angka keputusan terkunci ($4.99/$39.99, quota §7),
  bukan angka demo mobile. Assessment question seed memisahkan answer
  key ke kolom server-only saat impor.
- Pengguna demo (`seedUser` mobile) hanya dibuat bila flag eksplisit
  `SEED_DEMO_USER=true` dan environment bukan production; config
  production menolak flag itu (gagal start).
- Setelah admin konten ada, seed hanya untuk bootstrap; perubahan konten
  lewat workflow draft→in_review→published di `contentadmin`, versi
  published immutable, rollback = publish ulang versi lama sebagai versi
  baru. Attempt lama tetap merujuk versi soal yang mereka kerjakan.

## 11. Async & worker

Transactional outbox: mutasi domain yang butuh efek samping menulis
`outbox_events` dalam transaksi yang sama; worker mengklaim dengan
`SKIP LOCKED`, memproses at-least-once, consumer idempoten (cek
`processed_at`/kunci alami). Job awal:

| Job | Pemicu | Isi |
|---|---|---|
| `send_email` | verifikasi/reset/notifikasi | adapter email transaksional |
| `voice_reaper` | tiap 30 detik | §8.2 langkah 5 |
| `quota_period_rollover` | harian | buat akun periode baru, notifikasi reset quota |
| `subscription_reconcile` | webhook store + harian | samakan status subscription dengan store |
| `provider_cost_rollup` | tiap jam | ringkasan biaya, cek ambang alert 80/100% |
| `retention_sweep` | harian | hapus audio/transkrip kedaluwarsa, buktikan di audit |
| `data_export` / `account_delete` | permintaan pengguna | §6.6 |
| `skill_snapshot` | mingguan | `skill_score_snapshots` untuk tren |
| `streak_reminder` | per timezone pengguna | notifikasi in-app (+push fase lanjut) |
| `tts_material` | publish lesson | sintesis + cache audio materi via Cartesia |

Push notification (device token sudah diskemakan) dan analitik produk
adalah fase lanjut; in-app notification jalan lebih dulu (audit #9
dicatat sebagai pemilik: `notification`).

## 12. Observability, config, keamanan operasional

- `GET /healthz` (proses hidup) dan `GET /readyz` (DB terjangkau,
  migrasi mutakhir) tanpa auth, tanpa detail internal.
- Log JSON: `request_id`, `user_id` (bukan email), route, status,
  durasi; dilarang mencatat token, password, API key, isi transkrip.
- Metrik minimum: latensi per route (target non-AI P95 ≤500 ms dari
  base knowledge), error rate per `code`, sesi voice aktif, biaya
  provider per kemampuan/hari, kedalaman outbox, kegagalan webhook.
- Config via env: `DATABASE_URL`, `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEYS`,
  `ENCRYPTION_MASTER_KEY`, `OBJECT_STORAGE_*`, `EMAIL_*`, `APP_ENV`,
  `SEED_DEMO_USER`. Production menolak nilai placeholder/dev dan
  menolak start tanpa TLS di depan (terminasi TLS di reverse proxy/
  platform; cookie tidak dipakai untuk API mobile).
- Pemetaan `SECURITY_GATE.md`: auth/rotasi/reuse (§6), RBAC+audit
  (§6.3), rate limit (§6.1 + endpoint mahal voice/AI per akun),
  rahasia (§9.4), consent+retensi (§6.5), ekspor/hapus (§6.6),
  verifikasi pembelian+idempotency (§7), ledger+cutoff teruji (§8, §13),
  backup+restore drill (operasional deploy, wajib sebelum pengguna
  nyata), kill switch provider (§9.2), answer key (§15).

## 13. Strategi testing

| Lapis | Isi | Alat/cara |
|---|---|---|
| Unit domain | aturan quota (saldo, chunk, cutoff), entitlement, scoring assessment, transisi status sesi/reservasi, validasi preferensi | `go test ./...`, tabel-driven, tanpa DB |
| Integrasi DB | repository sqlc, transaksi reservasi, rotasi refresh+reuse, webhook idempoten, outbox claim | PostgreSQL sungguhan ephemeral (CI service / docker compose lokal §14); migrasi dijalankan dari kosong di tiap suite |
| Konkurensi quota | N goroutine reserve bersamaan untuk pengguna yang sama; assert total ter-reserve ≤ limit dan ledger konsisten | test integrasi khusus, wajib hijau sebelum voice dirilis |
| Kontrak API | respons endpoint cocok `openapi.yaml`; contoh JSON dokumen kontrak jadi fixture | validasi skema di test handler |
| Adapter provider | fake adapter untuk semua kemampuan; test kontrak terhadap sandbox provider hanya di spike/manual, tidak di CI | interface §9.1 membuat ini mungkin tanpa biaya |
| Keamanan | akses lintas pengguna 404, token kedaluwarsa/dicabut ditolak, quota tidak bisa dilewati dari mobile, answer key tidak ada di payload, admin yang mengaktifkan MFA ditolak membuka panel sebelum verifikasi kode sesi itu | suite test keamanan memetakan security gate |
| E2E slice | register→verifikasi→onboarding→placement→lesson→feedback→progress; voice dengan fake provider reserve→heartbeat→cutoff | test HTTP terhadap server + DB ephemeral |
| Evaluasi AI | golden dataset untuk koreksi teks/writing/pronunciation dengan rubrik dan ambang | di luar CI unit; prasyarat sebelum fitur AI dinyatakan selesai (audit #12) — dataset & ambang `[NEEDS CLARIFICATION]` mengikuti segmen/bahasa target |
| Beban asap | dashboard & katalog pada data seed besar; target P95 non-AI ≤500 ms | k6/vegeta manual sebelum rilis, bukan gerbang CI awal |

Aturan bukti: tidak mengklaim test lulus tanpa menjalankannya
(scope contract). CI menjalankan `gofmt`, `go vet`, unit+integrasi
dengan service PostgreSQL, dan build kedua binary.

## 14. Toolchain di VM ini — temuan & cara menjalankan

Diperiksa 23 Des 2026 di VM kerja ini (Ubuntu 24.04.5 LTS, x86_64,
±144 GB disk bebas, berjalan sebagai root):

| Alat | Status |
|---|---|
| `go` | **tidak ada** (`command not found`) |
| `psql` / PostgreSQL | **tidak ada** |
| `docker` | **tidak ada** |
| Node / npm | ada (Node v24.22.1) — untuk mobile |
| Python | ada (3.12.3) — tidak dibutuhkan backend Go |
| `gcc`, `sqlite3`, `curl`, `wget`, `git`, `make` | ada |

Artinya slice backend **belum bisa dibangun/dijalankan di VM ini**
sebelum toolchain dipasang. Cara memasang (dilakukan saat slice backend
disetujui, bukan sekarang; versi persis diverifikasi saat itu):

```bash
# 1) Go — tarball resmi ke lokasi user, tanpa mengubah sistem
#    (ganti versi dengan yang dipin go.mod; verifikasi checksum dari go.dev)
mkdir -p ~/workspace/.tools
curl -LO https://go.dev/dl/go<versi>.linux-amd64.tar.gz
tar -C ~/workspace/.tools -xzf go<versi>.linux-amd64.tar.gz
export PATH="$HOME/workspace/.tools/go/bin:$PATH"
go version

# 2) PostgreSQL — karena VM ini root, apt adalah jalur termudah
apt-get update && apt-get install -y postgresql
service postgresql start   # atau pg_ctlcluster
sudo -u postgres psql -c "CREATE USER lerivo WITH PASSWORD 'dev-only';"
sudo -u postgres psql -c "CREATE DATABASE lerivo_dev OWNER lerivo;"

# 3) Jalankan (setelah services/api ada)
cd ~/workspace/tutor-ai/services/api
export DATABASE_URL='postgres://lerivo:dev-only@localhost:5432/lerivo_dev?sslmode=disable'
export APP_ENV=dev
go run ./cmd/api migrate     # migrasi goose
go run ./cmd/seed            # seed konten idempoten
go run ./cmd/api             # REST /v1 di :8080
go run ./cmd/worker          # terminal terpisah
go test ./...                # unit; integrasi butuh DATABASE_URL test
```

Alternatif PostgreSQL tanpa apt: binary portabel (mis. paket
`postgres` dari conda-forge/`embedded-postgres` untuk test) — apt dipilih
karena VM root dan sederhana. Docker Compose untuk dev/CI baru relevan
bila Docker dipasang; rancangan tidak bergantung padanya. Password
`dev-only` di atas hanya contoh lokal dan config production menolak
nilai seperti itu.

## 15. Deviasi & risiko yang harus diketahui

1. **Answer key di tipe mobile.** `QuizQuestion.correctIndex` dan
   `AssessmentQuestion.correctIndex/acceptedAnswers/explanation` ada di
   tipe mobile karena mock menilai di klien. API **tidak** mengirim
   field itu sebelum jawaban disubmit (security gate: answer key tidak
   bocor). Saat integrasi, tipe mobile diubah: field menjadi opsional/
   dihapus dari payload soal, dan hasil penilaian datang dari respons
   submit. Ini perubahan mobile yang disengaja, dicatat di dokumen
   kontrak §9.
2. **Harga seed mobile basi.** $9.99/$59.99 di `seed.ts` bertentangan
   dengan strategi terkunci $4.99/$39.99; server adalah sumber harga.
3. **Keputusan terbuka yang memblokir sebagian rancangan**: segmen/usia
   (#1 — privasi & consent), MVP cutline (#2 — urutan slice), konten
   (#3 — isi seed produksi), bahasa UI (#7 — `priceLabel`/benefits
   terlokalisasi), retensi (#10). Rancangan menyediakan tempatnya
   (consent, plan data, i18n label server) tanpa menebak isinya.
4. **Spike provider tetap prasyarat voice produksi**: latensi dari
   Indonesia, barge-in, biaya nyata per sesi, webhook usage Gemini,
   ketepatan cutoff, transkrip untuk assessment (daftar ukur di
   `RISET_PROVIDER_VOICE.md`). Interface adapter dirancang agar hasil
   spike mengubah isi adapter, bukan kontrak mobile.
5. **Satu instance dulu.** Rate limit in-memory dan worker polling
   mengasumsikan deployment kecil; skala horizontal butuh ADR
   (Redis/queue, leader election worker) dengan bukti beban.
6. **Admin web belum dirancang.** Endpoint `/v1/admin/*` ada di kontrak;
   stack UI admin `[NEEDS CLARIFICATION]` dari dokumen sumber, di luar
   dokumen ini.
