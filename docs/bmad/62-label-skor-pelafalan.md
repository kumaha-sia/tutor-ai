# 62 — Label skor pronunciation jadi "Skor pelafalan"

Tanggal: 26 Des 2026. Arahan Juragan: tulisan "Skor 83" di layar
pronunciation diubah jadi "Skor pelafalan" saja, hanya label itu,
tampilan lain tidak berubah.

## Perubahan

- `speechScoreOverall` di `apps/mobile/src/i18n/strings.ts`:
  ID "Skor {nilai}" → "Skor pelafalan",
  EN "Score {nilai}" → "Pronunciation score".
- Tidak ada perubahan layout/komponen: ring 83/100, ilustrasi,
  teks terdengar, bar Ketepatan/Kelancaran/Kelengkapan/Prosodi,
  dan chip kata per kata tetap persis seperti doc 61.

## Bukti

- Stack VM nyata (backend Go + PostgreSQL + fake provider Azure/
  Cartesia setia protokol + web export terbaru, Chromium fake mic,
  390×844): empat varian ID/EN × light/dark menampilkan
  "Skor pelafalan" / "Pronunciation score" dengan bar dan per
  kata utuh — `36-skorpelafalan-id-light.png`,
  `37-skorpelafalan-en-light.png`, `38-skorpelafalan-id-dark.png`,
  `39-skorpelafalan-en-dark.png` di
  `apps/mobile/docs/screenshots/qa-speech/` (gitignored).
- `npm run typecheck` hijau; `npm test` hijau semua suite.

## Batas jujur

Provider masih fake setia protokol; belum smoke test key
Azure/Cartesia asli dan perangkat fisik.
