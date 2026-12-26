# 60 — Skor pronunciation disederhanakan

Tanggal: 26 Des 2026. Koreksi Juragan atas hasil wiring doc 58/59:
"cukup skor saja gak usah skor pelafalan jadinya terlihat jelek".

## Perubahan

- Kartu hasil pronunciation kini satu skor besar saja: judul "Skor"
  (EN "Score"), ring gradien 148px di tengah, teks terdengar,
  lalu chip kata per kata sebagai penanda warna sederhana
  (gradien + centang = bagus, polos = perlu latihan) tanpa angka.
- Deretan bar Ketepatan/Kelancaran/Kelengkapan/Prosodi dihapus dari
  tampilan beserta string i18n-nya (ID+EN). Data sub-skor tetap ada
  di respons server, hanya tidak ditampilkan.
- Hint rekam disesuaikan: "Kamu dapat satu skor nyata" /
  "You get one real score".

## Bukti

- Stack VM nyata (backend Go + PostgreSQL + fake provider Azure/
  Cartesia setia protokol + web export terbaru, Chromium fake mic,
  390×844): skor 83 tampil sederhana di empat varian —
  `28-score-simple-id-light.png`, `29-score-simple-en-light.png`,
  `30-score-simple-id-dark.png`, `31-score-simple-en-dark.png`
  di `apps/mobile/docs/screenshots/qa-speech/` (gitignored).
- `npm run typecheck` hijau; `npm test` hijau semua suite
  (termasuk speech 13/13, i18n parity sesudah penghapusan key).

## Batas jujur

Provider masih fake setia protokol; belum smoke test key
Azure/Cartesia asli dan perangkat fisik.
