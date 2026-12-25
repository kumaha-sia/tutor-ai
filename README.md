# LERIVO (tutor-ai) — AI English Companion

Aplikasi belajar bahasa Inggris berpusat speaking untuk segmen 16+:
kurikulum CEFR A1–C1, placement, voice realtime (Gemini Live),
assessment, gamifikasi, langganan. Backend Go modular monolith +
PostgreSQL, mobile/web learner React Native + TypeScript, admin web
React + Vite + TypeScript terpisah. Learning engine adaptif
(mastery/SRS/learning plan) **belum dibangun** — itu Tahap 5 rencana
production-ready, bukan fitur yang hidup sekarang.

Status jujur (26 Des 2026): mesin jauh dan teruji di VM (64 layar +
web learner + admin, backend fitur penuh, voice Gemini nyata, audit
per fitur), kurikulum A1–C1 sudah terimpor sebagai file authoring
tervalidasi (5 level × 4 modul/12 lesson; kedalaman silabus dan
validasi CEFR eksternal masih pekerjaan lanjutan), tetapi gerbang
rilis belum lengkap: age gate 16+, pembayaran gateway lokal
Rp49 ribu/bulan, UI dua bahasa penuh, adapter provider selain Gemini
(OpenAI/Azure/Cartesia masih konfigurasi berlabel "belum dibangun"),
dan deploy build terbaru ke rumah tes. Rencana menuju
production-ready: `docs/bmad/41-rencana-production-ready.md`
(Tahap 0–11); selama develop rumah tesnya InstaBox, VPS + domain
baru menjelang rilis.

- Deploy reproduksibel (compose postgres+api+web, backup/restore):
  `deploy/README.md`
- Admin web: `apps/admin/` (README di dalamnya; produksi selalu
  same-origin, override `?api=` hanya build dev ke localhost)
- Mobile/web learner: `apps/mobile/`
- Backend API: `services/api/` (migrasi + seed idempoten di binary)
- Kurikulum authoring A1–C1: `content/curriculum/`
- CI: `.github/workflows/api.yml` (api + admin + mobile +
  content/deploy)
- Dokumen sumber: `docs/implementation-pack/` (19 dokumen, apa adanya)
- Peta produk & arsitektur: `docs/BASE_KNOWLEDGE.md`
- Audit & keputusan: `docs/bmad/` (terbaru doc 46–50 audit learner,
  backend/admin/keamanan, kurikulum, keputusan/rencana, dan
  kode/tes/deploy), `docs/KEPUTUSAN_TERBUKA.md`
