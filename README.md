# LERIVO (tutor-ai) — AI English Companion

Aplikasi belajar bahasa Inggris berpusat speaking untuk segmen 16+:
kurikulum CEFR, placement, learning engine adaptif, voice realtime
(Gemini Live), assessment, gamifikasi, langganan. Backend Go modular
monolith + PostgreSQL, mobile/web React Native + TypeScript, admin web
React + Vite + TypeScript terpisah.

Status jujur (26 Des 2026): mesin lengkap dan teruji di VM (64 layar +
web learner + admin, backend fitur penuh, voice nyata, audit per fitur
dan gerbang kualitas bersih), isi kurikulum masih starter A1 dan
gerbang rilis belum lengkap. Rencana menuju production-ready:
`docs/bmad/41-rencana-production-ready.md` (Tahap 0–11); selama develop
rumah tesnya InstaBox, VPS + domain baru menjelang rilis.

- Deploy reproduksibel (compose postgres+api+web, backup/restore):
  `deploy/README.md`
- Admin web: `apps/admin/` (README di dalamnya; produksi selalu
  same-origin, override `?api=` hanya build dev ke localhost)
- Mobile/web learner: `apps/mobile/`
- Backend API: `services/api/` (migrasi + seed idempoten di binary)
- Dokumen sumber: `docs/implementation-pack/` (19 dokumen, apa adanya)
- Peta produk & arsitektur: `docs/BASE_KNOWLEDGE.md`
- Audit & keputusan: `docs/bmad/` (terbaru doc 40 audit kesenjangan,
  doc 41 rencana production-ready), `docs/KEPUTUSAN_TERBUKA.md`
