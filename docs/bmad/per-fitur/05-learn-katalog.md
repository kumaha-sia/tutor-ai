# Per-fitur 05 — Learn / katalog (24 Des 2026, malam WIB)

Stack VM sama (API 18190, web 18191 re-export setelah perbaikan).
Chromium 390×844 + 1440×900, light + dark. Katalog server saat ini:
1 course (English A1 Foundations, 6 lesson, 33 menit), tanpa
course Pro. Tidak deploy, tidak push.

## Yang ditelusuri
Learning Path: node saat ini → overview, node terkunci, pill
Finish line, Up Next, All lessons (available/locked), link Catalog
dan Course. Catalog: search cocok/tidak cocok/reset, chip skill,
level, topik (toggle on/off), Saved kosong → empty state, Saved
setelah bookmark lesson via API → course tampil, sort
Recommended/Shortest/A–Z, Review saved words kosong → toast jujur,
kartu course (klik ganda = satu navigasi, satu back), refresh.
Course detail: hero, badge skill/topik, prerequisites, daftar
lesson terkunci (tap → overview terkunci yang jujur), footer Start
next lesson, deep-link courseId sampah → error state jujur +
Try again, back. Offline katalog → banner + error state.
1440 tanpa overflow; dark path+katalog terbaca.

## Temuan & perbaikan (0 kritis, 0 tinggi, 1 sedang, 4 rendah)

### PF05-S1 (sedang) Tap lesson terkunci di bawah path terasa mati
Banner "Why is this locked?" dirender di atas halaman panjang;
tap node/daftar terkunci di bagian bawah menampilkan banner
1572px di atas viewport — tidak ada feedback terlihat.
Perbaikan: semua tap terkunci (node journey, pill Finish line,
daftar All lessons) juga memunculkan toast info yang terlihat di
posisi mana pun, banner tetap ada. Ikon toast info di komponen
bersama dibetulkan dari centang menjadi information-circle.

### PF05-R1 (rendah) Search peka spasi pinggir
"  ENGLISH " tidak menemukan course. Query kini di-trim +
spasi ganda diciutkan; query spasi-saja berperilaku kosong
(hero kembali, katalog penuh).

### PF05-R2 (rendah) Range level "A1–A1"
Course satu level menampilkan A1–A1 di badge katalog dan eyebrow
detail. Kini "A1"; range beda level tetap "A1–B1".

### PF05-R3 (rendah) Copy XP path tidak jujur
"0% to next level" + label a11y "Progress to B2" padahal persen
itu terhadap XP goal rencana. Kini "of your XP goal" / "XP goal
progress". Subtitle katalog "Courses matched to your goal and
level" juga diganti "Browse courses and pick your next step"
(katalog menampilkan semua course, bukan hasil matching).

### PF05-R4 (rendah) Hero katalog mendorong course ke bawah lipatan
Hero minHeight 112→96 di 390 agar kartu course mulai terlihat di
viewport pertama.

## Design (screenshot dilihat sendiri)
Path: jalur titik berliku violet, node 3D gloss (current membesar
+ halo, locked gembok), label samping, Leri 3D di awan, pill
Finish line, Up Next, daftar All lessons berliku — playful, lega,
tidak sempit, konsisten light/dark. Katalog: hero pastel Leri
membaca, search pill, chip gradien terpilih, segmented sort,
kartu course badge+progress. Detail: hero gradien, badge,
daftar lesson dengan badge Locked. Tidak flat/kartu kosong.

## Bukti
- Screenshot (untracked): `05-path-390-light`, `-light-bottom`,
  `-locked-banner`, `-locked-bottom-tap`, `-locked-bottom-fix`,
  `-390-dark`, `-1440-light`, `05-catalog-390-light`, `-light-fix`,
  `-search-nomatch`, `-saved-empty`, `-offline`, `-390-dark`,
  `-1440-light`, `05-course-detail-390-light`, `05-course-bogus`.
- API: 1 course/6 lesson cocok UI (33 menit, lock berurutan);
  bookmark PUT 200 → filter Saved menampilkan course.
- Tes regresi `tests/pf05Learn.test.ts` 4 tes; `tsc` hijau,
  `npm test` penuh hijau 16 suite. Backend tidak disentuh.

## Sisa jujur
- Seed server baru 1 course A1 tanpa Pro: filter/sort/Pro-badge
  terbukti mekaniknya, belum terbukti dengan katalog besar/Pro
  asli. Konten A1–B1 penuh masih pekerjaan kurikulum.
- Tap lesson terkunci di course detail membuka overview terkunci
  (jujur + jalan ke lesson sebelumnya), beda dari path yang
  menjelaskan di tempat — disengaja, keduanya tidak membuka isi.
