# 61 — Koreksi label skor pronunciation

Tanggal: 26 Des 2026. Koreksi Juragan atas doc 60: maksudnya hanya
tulisan labelnya saja — "83 skor pelafalan" menjadi "Skor 83" —
bukan mengubah design dan menghilangkan yang lainnya.

## Perubahan

- Tampilan hasil pronunciation dikembalikan persis seperti sebelum
  doc 60: ring skor 96px, ilustrasi celebrate, teks terdengar,
  bar Ketepatan/Kelancaran/Kelengkapan/Prosodi, chip kata per kata
  dengan angka dan label error, catatan aksen, hint rekam semula.
- Satu-satunya perbedaan dari versi sebelum doc 60: label skor
  utama kini "Skor {nilai}" (ID) / "Score {nilai}" (EN), contoh
  "Skor 83", menggantikan "Skor pelafalan" / "Pronunciation score".

## Bukti

- Stack VM nyata (backend Go + PostgreSQL + fake provider Azure/
  Cartesia setia protokol + web export terbaru, Chromium fake mic,
  390×844): empat varian ID/EN × light/dark menampilkan "Skor 83" /
  "Score 83" dengan bar dan per kata utuh —
  `32-score83-id-light.png`, `33-score83-en-light.png`,
  `34-score83-id-dark.png`, `35-score83-en-dark.png` di
  `apps/mobile/docs/screenshots/qa-speech/` (gitignored).
- `npm run typecheck` hijau; `npm test` hijau semua suite
  (termasuk speech 13/13 dan i18n parity).

## Batas jujur

Provider masih fake setia protokol; belum smoke test key
Azure/Cartesia asli dan perangkat fisik.
