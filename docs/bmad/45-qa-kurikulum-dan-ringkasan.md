# 45 — QA adversarial kurikulum + ringkasan kurikulum A1–C1

Tanggal: 26 Des 2026. QA independen atas hasil doc 43–44 (commit
348e6ac): konten dibaca soal-per-soal, diimpor ke database segar,
API learner + admin ditelusuri, file invalid / impor ganda /
non-admin dicoba. Temuan nyata diperbaiki di commit ini.

## Ringkasan kurikulum (sesudah perbaikan)

Per level persis sama strukturnya — 4 modul, 12 lesson, 60 soal
lesson (5/lesson), 60 vocabulary, 20 pronunciation, 20 soal
assessment `level-<level>`:

| Level | Course | Modul | Lesson | Soal lesson | Vocab | Pron | Soal assessment |
|---|---|---|---|---|---|---|---|
| A1 | a1-foundations | 4 | 12 | 60 | 60 | 20 | 20 |
| A2 | a2-everyday-confidence | 4 | 12 | 60 | 60 | 20 | 20 |
| B1 | b1-independent-english | 4 | 12 | 60 | 60 | 20 | 20 |
| B2 | b2-upper-intermediate | 4 | 12 | 60 | 60 | 20 | 20 |
| C1 | c1-advanced | 4 | 12 | 60 | 60 | 20 | 20 |
| **Total** | 5 course | 20 | 60 | 300 | 300 | 100 | 100 |

- 400 soal total, semua 4 opsi; kunci jawaban assessment kini
  terdistribusi rata 5/5/5/5 per posisi di tiap level.
- Vocabulary 300 kata **unik** lintas level (sebelum QA: 285).
- Tiap level mencakup 6 skill (grammar, vocabulary, listening,
  reading, speaking, writing) di lesson dan assessment; porsi
  terbesar assessment C1 reading 7/20, vocabulary hanya 1/20.
- Materi lesson naik bertahap: body median ±606 karakter (A1) →
  ±976 (C1); topik bergerak dari perkenalan/rutinitas (A1),
  pengalaman lampau & rencana (A2), opini/berita/debat (B1),
  wawancara kerja/bias media/iklim (B2), ke argumen berbasis
  bukti, riset, etika, ekonomi global (C1).

## Metode QA

1. **Baca semua 400 soal** (300 lesson + 100 assessment) beserta
   opsi dan kunci: tidak ditemukan kunci jawaban yang salah.
   Sampel vocabulary/pronunciation/lesson tiap level dicek arti,
   fonetik, dan kesesuaian contoh — bersih.
2. **Analisis otomatis**: duplikat lintas level (prompt, kata,
   frasa, slug, judul), distribusi posisi kunci, opsi duplikat,
   jawaban benar terpanjang, jawaban bocor di prompt.
3. **DB segar** (Postgres ephemeral): migrate + seed + impor
   kelima file lewat CLI; seed starter terarsip saat impor A1.
4. **Telusuri API** sebagai learner dan admin (server nyata):
   katalog persis 5 course, tiap course 4 modul/12 lesson,
   lesson terkunci tanpa blok/soal, lesson pertama selesai dengan
   jawaban benar membuka lesson berikutnya, attempt assessment
   B2/C1 20 soal tergrading server-side, vocab/pronunciation
   terjangkau, **tidak ada kunci jawaban** (`correctIndex` dsb.)
   di payload learner mana pun.
5. **Kasus jahat**: file invalid (correctIndex 99, objective
   kepanjangan, kata duplikat, JSON rusak) → CLI exit 1 dengan
   issue berpath, endpoint admin validate menampilkan issue,
   import 422 tanpa tulisan parsial (hash impor terakhir dan
   60 lesson terbit tidak berubah); impor ganda A1 idempoten;
   non-admin 403, tanpa token 401, level asing 422.

## Temuan & perbaikan

1. **Objective lesson terpotong di tengah kalimat (60/60 lesson).**
   Semua body satu paragraf, padahal baris pertama body menjadi
   objective dan importer memotongnya di 140 karakter — daftar
   course menampilkan potongan materi. Diperbaiki: baris tujuan
   singkat ditambahkan di awal tiap body, dan validator kini
   menolak baris pertama >140 karakter (tes mutasi baru; README
   authoring diperbarui) supaya tidak regresi.
2. **15 kata vocabulary duplikat lintas level** (B2 mengulang
   deadline/salary/luggage dari A2 dan evidence/flexible/
   promotion/headline/reliable/refund/compensation/custom/
   sustainable/responsibility dari B1; C1 mengulang belonging/
   interpretation dari B2) — diganti kata baru setingkat
   (workload, hypothesis, adaptable, income, recruitment,
   coverage, consistent, belongings, reimbursement, settlement,
   norm, renewable, ownership, affiliation, reading).
3. **Distraktor absurd formulaik di B2/C1** ("for desk",
   "at yesterday", "with always", "powers always", ±35 opsi di
   soal isian) membuat soal bisa dijawab tanpa paham materi —
   diganti distraktor masuk akal (preposisi/bentuk kata salah
   yang plausibel); kunci tidak berubah.
4. **Posisi kunci assessment miring** ke indeks 3 (A1 8/20,
   B2 9/20, C1 9/20) — opsi diacak ulang deterministik sampai
   rata 5/5/5/5 tiap level. (Soal assessment memang diacak
   server per attempt; ini kerapian file sumber.)
5. **Skill lesson tidak konsisten**: `b2-planning-journeys` dan
   `c1-art-and-interpretation` kind vocabulary tapi skill
   reading (satu-satunya yang kind≠skill) — skill disamakan ke
   vocabulary.
6. **Ambiguitas A1**: "Go by foot" ditandai salah padahal
   teratestasi — distraktor diganti "Go at foot".

## Batas jujur kualitas

- **Bukan kurikulum bersertifikat CEFR**: level adalah label
  authoring yang masuk akal secara topik dan gradasi, belum
  divalidasi penilai eksternal / uji coba learner. Di C1 topiknya
  lanjut (warrant, korelasi-kausasi, negosiasi) tetapi tuntutan
  bahasanya lebih ringan dari C1 ujian nyata — opsi jawaban
  pendek dan banyak soal menguji pemahaman konsep lesson, bukan
  produksi bahasa bebas.
- **Listening/speaking/writing di lesson adalah pilihan ganda**
  (listening memakai transkrip tertulis "Listen: '…'", bukan
  audio); produksi nyata tetap lewat voice tutor dan writing
  draft, bukan soal lesson ini.
- **Jawaban benar adalah opsi terpanjang** di 34–64% soal per
  level (tertinggi B2 51/80) — isyarat test-wiseness yang belum
  dihilangkan; distraktor konseptual memang cenderung lebih
  pendek. Menghilangkannya perlu penulisan ulang distraktor
  menyeluruh, bukan tambalan.
- Kedalaman per level terbatas: 12 lesson/level adalah jalur
  inti, bukan silabus penuh setara kursus CEFR komersial
  (yang lazimnya ratusan jam per level).
- Sisa seed lama masih terjangkau di luar katalog course:
  vocabulary A1 di DB 64 (60 file + 4 seed) dan pronunciation
  total 104 (100 file + 4 seed A2/B1) — importer memang tidak
  pernah menghapus vocabulary/frasa lama (doc 43–44).
- Belum ada workflow Draft→Review→Approved (doc 43); gerbang
  kualitasnya validator + audit + admin-only.

## Verifikasi

- `go vet ./...` + `go test ./...` dengan `TEST_DATABASE_URL`
  (Postgres ephemeral): semua paket hijau, termasuk mutasi
  validator objective baru.
- Admin: `npm test` 11/11, `npm run build` hijau.
- Mobile: `tsc --noEmit` + `npm test` (27 suite termasuk
  test:curr) hijau.
- Impor ulang kelima file sesudah perbaikan: valid, hitungan
  sama, katalog learner dan status admin `inSync`.
