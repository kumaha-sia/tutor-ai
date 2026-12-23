# Base Knowledge — tutor-ai (AI English Companion)

Ringkasan hasil analisa 19 dokumen di `docs/implementation-pack/` (23 Des 2026).
Dokumen sumber tidak diubah; dokumen ini peta bacanya. Audit lengkap di
`docs/AUDIT_DOKUMEN.md`.

## Produk

Aplikasi belajar bahasa Inggris dengan tutor AI: kurikulum CEFR
(course/lesson/exercise), placement test, learning engine adaptif + mastery,
sesi voice realtime dengan AI, assessment (grammar, vocabulary, writing,
pronunciation), progress/streak/gamification. Mobile Android+iOS (React
Native + TypeScript), tanpa web learner. Monetisasi subscription dengan
plans/quota/usage ledger/entitlement.

Belum didefinisikan dokumen: segmen pengguna (usia, bahasa ibu, negara,
use case), proposisi nilai eksplisit, MVP cutline, harga/paket/free tier,
scope konten CEFR awal. Ini bukan PRD; paket ini dokumen arsitektur +
proses eksekusi agent.

## Arsitektur terkunci

- **Go modular monolith** = core backend, pemilik canonical learning state,
  otorisasi, subscription, usage. REST `/v1`, worker terpisah.
  Laravel/PHP dihapus total (keputusan migrasi utama paket ini).
- **Python + FastAPI** internal-only untuk AI workload; tidak memiliki data
  bisnis, tidak connect langsung ke core DB, tidak memutuskan
  otorisasi/billing/entitlement/progres. AI mengusulkan, Go memvalidasi
  dan menyimpan — konsisten di domain 06/08/09/14.
- **Mobile** React Native + TS, untrusted: semua otorisasi/quota/scoring di
  server; kredensial provider permanen tidak ke mobile, hanya token
  realtime short-lived scoped.
- **Data:** PostgreSQL authoritative, Redis ephemeral, object storage
  privat S3-compatible. Konten published berversi & immutable. Usage
  ledger append-only.
- **Async:** transactional outbox + queue adapter, at-least-once, consumer
  idempotent. Queue provider belum dipilih.
- **Voice:** WebRTC, mobile konek langsung ke provider dengan kredensial
  ephemeral, Go memegang state sesi + ledger, Python tidak di loop
  realtime. Provider belum dipilih.
- **Provider AI/voice** semua di balik adapter; tidak dikunci satu vendor.
- Modular monolith dulu; microservices/K8s/Kafka hanya dengan bukti + ADR.

Modul Go: `identity, learner, curriculum, learning, voice, assessment,
progress, subscription, content_admin, platform`. Cross-domain lewat
exported application interface, dilarang import repository domain lain.

Standar: error stabil (`code/message/details/request_id`), cursor
pagination, idempotency untuk payment/session/submission, UTC ISO-8601,
uang integer minor units, deny-by-default, output AI schema-validated +
provenance, OpenAPI + JSON Schema kontrak, target non-AI API P95 ≤500ms,
availability awal 99,5% (target belum divalidasi benchmark, diakui 00 §7).

## Peta modul (02–15)

| # | Modul | Inti |
|---|---|---|
| 02 | Platform Go Core | bootstrap, config, PG/Redis, outbox/queue, observability, health |
| 03 | Identity & Access | register/login/refresh rotasi+reuse detection, verifikasi, reset, RBAC admin |
| 04 | Learner Profile | profil, tujuan, preferensi tutor, skill baseline |
| 05 | Curriculum & Content | CEFR course/module/lesson/exercise, answer key, versioning, publish |
| 06 | Learning Engine | placement, attempt lifecycle, mastery, spaced repetition, rekomendasi |
| 07 | Realtime Voice | lifecycle sesi, kredensial ephemeral, webhook, transkrip, reconnect |
| 08 | AI Orchestration | gateway Python, routing model, prompt registry, memory, cost tracking |
| 09 | Assessment & Feedback | grammar/writing/vocabulary/speaking/pronunciation, rubric |
| 10 | Progress & Gamification | dashboard, streak, daily goal, challenge, achievement |
| 11 | Subscription & Usage | plan, entitlement, quota, usage ledger, verifikasi pembelian |
| 12 | Mobile | RN app, 5 primary flow, offline resilience, push |
| 13 | Admin & Content Ops | authoring/review/publish, support lookup, audit log |
| 14 | Contracts & Events | konvensi API, envelope + katalog 12 event, reliabilitas |
| 15 | QA/Security/Release | piramida tes, AI eval golden dataset, release gates |

Titik konsistensi yang sudah dibereskan dokumen: baseline (04) vs mastery
kanonis (06); kepemilikan placement (06 lifecycle, 09 skema hasil);
idempotency di submit/report/verify.

## Urutan bangun (Wave, dari 16 + Master Prompt)

Wave 0 arsitektur/ADR/kontrak beku → Wave 1 platform (02) + kontrak (14) →
Wave 2 identity/learner/curriculum (03/04/05) → Wave 3 learning/AI/
assessment (06/08/09) → Wave 4 voice/progress/subscription (07/10/11) →
Wave 5 admin + mobile (13/12) → Wave 6 verifikasi & release candidate (15).
Milestone M0–M7 sejajar wave. Tanpa tanggal/estimasi/tim/budget.

Catatan audit: tiga penyajian urutan (00 §4, 16 §3, Master Prompt §6)
tidak sepenuhnya sepakat — lihat AUDIT_DOKUMEN. Rekomendasi slice pertama
di sana.

## Keputusan yang masih terbuka (diakui dokumen)

Product owner: paket/harga/quota/free tier; scope konten CEFR + jumlah
lesson; provider voice/AI + bahasa/aksen target; retensi audio/transcript
+ consent; payment provider + kebijakan app-store; matriks device/OS MVP;
admin web app + stack-nya.

ADR pending: router/DI Go; SQL access (sqlc/pgx, preferensi sqlc); queue
provider; WebRTC provider + topologi sesi; AI model routing; retensi
audio/consent; subscription source of truth; deployment + secrets.
Juga belum dipilih: UUIDv7 vs UUID, HTTP router, managed queue vs Redis
Streams, metode auth persis, TTL token.

## Model kerja

Satu Orchestrator/Integrator + domain agent per domain + QA + Security
Reviewer. Workflow Understand → Plan → Implement → Verify → Handoff,
acceptance criteria tertaut bukti test, agent dilarang mengklaim test
lulus tanpa menjalankan. Aturan konflik: paket Go v1.0 menang atas master
lama; hierarki presedensi di Master Prompt §2.
