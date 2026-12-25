# Per-fitur 11 — Vocabulary (24 Des 2026, malam WIB)

Stack VM (API 18190, web 18191, PG 55450), Chromium 390×844 +
1440×900, light + dark. Tidak deploy, tidak push, screenshot
untracked. Audio kata/Azure pronunciation belum terhubung dan
dinyatakan jujur di layar ("no audio model for words yet").

## Yang ditelusuri

Word of Day di Home → detail kata, save/unsave (termasuk tap
cepat berurutan), refresh sesudah save, translasi Indonesia
show/hide, related words (yang ada di katalog bisa dibuka, yang
tidak tampil sebagai chip), saved words chips + review berurutan,
offline save/unsave, back, deep-link kata sampah, Practise saying
it, API: katalog 12 kata, get/save/unsave sampah, save/unsave
ganda idempoten, milestone words-10 (10 kata tersimpan →
milestonesEarned 1, unsave di bawah ambang milestone tetap),
isolasi user lain.

## Temuan & perbaikan (0 tinggi, 3 sedang, 4 rendah)

### PF11-S1 (sedang) "Word of Day" tidak pernah berganti hari
Kata tersimpan pertama selalu menang selamanya; tanpa saved,
kata level terdekat pertama alfabetis selalu sama ("bill" tiap
hari untuk A1). Perbaikan: pool jarak CEFR terdekat, kata belum
tersimpan didahulukan, rotasi deterministik menurut tanggal
lokal. Terbukti: 24 Des 2026 A1 → "order", 4 hari berurutan 4
kata A1 berbeda, stabil dalam hari yang sama.

### PF11-S2 (sedang) Save/unsave: toast sukses sebelum server, race tap cepat
Toast "saved for review" muncul sebelum request selesai (offline:
toast sukses lalu toast error), dan tap save→unsave cepat bisa
mendarat terbalik di server; rollback bisa menduplikasi id.
Perbaikan: request dirantai per kata dalam urutan tap, rollback
hanya bila tidak ada tap lebih baru, tombol loading selama
pending, toast hanya sesudah server konfirmasi. Terbukti
offline unsave: toast error saja, tombol tetap "Saved", server
tidak berubah.

### PF11-S3 (sedang) Review saved words hanya membuka kata pertama
Tombol Review selalu kata tersimpan pertama; tidak ada cara
berurutan meninjau sisanya selain chip. Perbaikan: tombol
"Review next saved word" di kartu saved words (siklus dengan
wraparound), label Review di Learn menampilkan jumlah. Terbukti
bill → order → menu berurutan.

### PF11-R1..R4 (rendah)
- R1 Translasi yang sudah dibuka menempel ke kata berikutnya
  (navigasi related/saved dalam mount sama). Kini reset per kata.
- R2 Chip "New word" tetap tampil untuk kata yang sudah
  tersimpan. Kini "Saved for review".
- R3 Kartu "Meaning" menduplikasi definisi+contoh yang sudah ada
  di kartu utama (contoh tampil 3×). Kini kartu "Bahasa
  Indonesia" show/hide dengan ajakan menebak dulu; related di
  luar katalog tampil sebagai chip, bukan teks polos.
- R4 "Practise saying it" membuka Pronunciation generik tanpa
  kalimat kata itu; unsave kata sampah 200 sedangkan save 404.
  Kini kalimat contoh menjadi frasa pertama di Pronunciation
  (route+hash membawa phrase/focus, refresh aman), dan unsave
  sampah 404 konsisten.

## Design (screenshot dilihat sendiri)

390 light: kartu gradien soft violet-peach + Leri 3D membaca,
chip status, kata display besar + badge level coral, contoh di
panel lavender-pink, "Now say it" + CTA mic gradien, gelembung
Leri, kartu Bahasa Indonesia, related/saved chips, footer Save
gradien. 1440 dark: sidebar, panel tengah, terbaca, overflow 0.
Playful premium, tidak flat/sempit/kartu kosong.

## Bukti

- Screenshot (untracked): `11-detail-390-light`,
  `11-detail-bottom-390-light`, `11-offline-save-390-light`,
  `11-bogus-390-light`, `11fix-detail-saved-390-light`,
  `11fix-detail-bottom-390-light`,
  `11fix-pronunciation-phrase-390-light`, `11fix-detail-1440-dark`.
- Verifikasi ulang: Word of Day berotasi; save → chip "Saved for
  review" + toast sesudah server; refresh tetap tersimpan;
  review next berurutan; translasi reset antar kata; Pronunciation
  frasa pertama = kalimat kata ("Could we see the menu, please?");
  offline unsave gagal jujur; unsave sampah 404; nol pageerror.
- Tes regresi: Go `pf11_test.go` (404 dua arah + idempoten) —
  `go test ./...` hijau. Mobile `tests/pf11Vocabulary.test.ts`
  4 tes (rotasi, tidak terpin saved, siklus review, reset
  translasi); `tsc` hijau; `npm test` penuh hijau 22 suite
  termasuk qa29 word-of-day lama.

## Sisa jujur

- Katalog masih 12 kata starter (A1–B1); related words sebagian
  belum punya entri katalog (chip info saja, tidak bisa dibuka).
- Tidak ada audio model kata / Azure pronunciation: latihan
  ucap masih typed-check jujur, bukan skor pengucapan.
- Tidak ada layar daftar/browse vocabulary tersendiri; masuk
  lewat Word of Day, preview lesson, related, dan saved words.
