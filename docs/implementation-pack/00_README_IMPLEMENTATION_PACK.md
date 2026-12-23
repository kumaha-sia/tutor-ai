# AI English Companion --- Implementation Pack

**Versi:** 1.0\
**Tanggal:** 15 Desember 2026\
**Status:** Baseline implementasi untuk AI coding agents\
**Backend utama:** Go\
**AI workload service:** Python + FastAPI\
**Mobile:** React Native + TypeScript

## 1. Tujuan paket

Paket ini memecah Master Technical Design menjadi domain yang dapat
dikerjakan bertahap oleh AI coding agents. Setiap domain memiliki
boundary, dependensi, kontrak, acceptance criteria, test plan, dan
Definition of Done.

## 2. Perubahan arsitektur utama

Laravel dihapus dari target arsitektur. Core backend menggunakan **Go
modular monolith**. Python/FastAPI tetap dipakai secara terbatas untuk
AI/ML workloads dan eksperimen yang membutuhkan ekosistem Python. Python
service bukan pemilik data bisnis dan tidak boleh mengambil keputusan
otorisasi, billing, entitlement, atau progres final.

## 3. Dokumen dalam paket

  -----------------------------------------------------------------------
  Dokumen                             Tujuan
  ----------------------------------- -----------------------------------
  01 Architecture & Engineering       Arsitektur target, standar lintas
  Standards                           domain, ADR

  02 Platform Foundation & Go Core    Bootstrap repo, konfigurasi, DB,
                                      Redis, queue, observability

  03 Identity & Access                Registrasi, login, token, RBAC,
                                      sesi

  04 Learner Profile & Preferences    Profil, tujuan, preferensi, skill
                                      baseline

  05 Curriculum & Content             CEFR, course, lesson, exercise,
                                      content publishing

  06 Learning Engine                  Placement, lesson runtime, adaptive
                                      learning, mastery

  07 Realtime Voice & Session         Voice session, WebRTC provider
                                      adapter, transcript

  08 AI Orchestration & Tutor Agents  AI gateway, prompt, tools, model
                                      routing, memory

  09 Assessment & Feedback            Grammar, vocabulary, writing,
                                      pronunciation, feedback

  10 Progress, Dashboard &            Progress, streak, dashboard,
  Gamification                        challenge, achievements

  11 Subscription, Entitlement &      Plans, quota, usage ledger, billing
  Usage                               integration boundary

  12 Mobile Application               React Native app, offline, voice
                                      UX, API integration

  13 Admin & Content Operations       Admin workflows, moderation,
                                      publishing

  14 Integration Contracts & Event    API conventions, event envelope,
  Catalog                             idempotency

  15 QA, Security & Release           Test strategy, release gates,
  Engineering                         security controls

  16 AI Agent Execution Plan          Dependency graph, parallelization,
                                      prompts, handoff protocol
  -----------------------------------------------------------------------

## 4. Urutan implementasi

1.  Domain 01 dan 02: architecture and platform foundation.
2.  Domain 03, 04, 14: identity, learner profile, integration contracts.
3.  Domain 05 and 13: curriculum/content and admin operations.
4.  Domain 06 and 09: learning engine and assessment.
5.  Domain 08 and 07: AI orchestration, then realtime voice integration.
6.  Domain 10 and 11: progress and entitlement.
7.  Domain 12: mobile vertical slices integrated with stable APIs.
8.  Domain 15: continuous QA; release readiness after all gates pass.

## 5. Cara menggunakan dengan AI coding agent

-   Berikan **01 Architecture** dan **14 Integration Contracts** sebagai
    shared context.
-   Berikan hanya satu domain implementation spec sebagai scope utama
    agent.
-   Jangan meminta agent mengimplementasikan domain yang dependensinya
    belum memiliki contract atau stub.
-   Agent wajib membuat plan, mengidentifikasi file yang akan diubah,
    mengimplementasikan, menjalankan test, dan melaporkan bukti.
-   Agent tidak boleh mengubah kontrak lintas domain tanpa ADR dan
    persetujuan integrator.
-   Semua acceptance criteria wajib ditautkan ke test ID dan hasil
    eksekusi.

## 6. Global definition of done

Sebuah domain dianggap selesai hanya jika: - Semua acceptance criteria
domain terpenuhi. - Unit, integration, contract, dan regression tests
relevan lulus. - Migration up/down atau strategi rollback tersedia. -
API/event contract dan contoh payload diperbarui. - Authorization,
validation, idempotency, dan error handling diuji. - Logging, metrics,
tracing, dan audit yang relevan tersedia. - Tidak ada secret di source
code/log. - Dokumentasi operasional dan README domain diperbarui. - CI
lulus dan tidak ada blocker security/high severity yang belum ditangani.

## 7. Catatan baseline

Angka performa pada dokumen ini adalah target awal yang harus divalidasi
lewat benchmark. Pemilihan provider AI, speech, payment, dan voice tetap
melalui adapter dan technical discovery. Jangan mengunci aplikasi ke
satu vendor.
