# 44 — Integrasi kurikulum A1–C1 (admin, learner, seed, deploy)

Tanggal: 26 Des 2026. Lanjutan doc 43 (jalur authoring + importer +
endpoint admin) setelah file `content/curriculum/{a1,a2,b1,b2,c1}.json`
lengkap (per level 4 modul/12 lesson/60 soal/60 vocab/20 pronunciation/
20 soal assessment). Bagian ini menyambungkannya ke admin web, katalog
learner, dan artefak deploy.

## Yang dibangun

- **Admin web halaman Curriculum** (`#/curriculum`, dark premium sama
  seperti halaman lain, clean architecture modular):
  `domain/curriculum.ts` (model murni keadaan level + baris hitungan),
  `infrastructure/api/curriculum.ts` (status/validate/import),
  `features/curriculum/` (`useCurriculum` hook + `CurriculumPage` +
  `components/LevelCard`). Per level tampil: keadaan (file hilang /
  tidak valid / belum diimpor / file berubah / sinkron), tabel hitungan
  file vs database yang terjangkau learner, modul di file, course
  terbit, assessment `level-<level>` siap/belum, impor terakhir
  (waktu/file/hash), dan **semua issue validasi** berpath JSON (dari
  status maks 50 dengan catatan; Validate dan impor 422 menampilkan
  daftar penuh — `ApiError` kini membawa `details` terstruktur).
  Validate langsung; Import lewat konfirmasi modal (menyebut arsip
  starter untuk A1), hasil impor tampil di kartu (termasuk arsip seed),
  status dimuat ulang dari server sesudah setiap aksi. Semua nyata ke
  endpoint admin doc 43; tidak ada data contoh.
- **Learner (mobile/web)**: katalog menampilkan 5 course hasil impor
  A1–C1 (urutan slug = urutan level), tiap course 4 modul/12 lesson
  dengan rantai kunci per course; lesson, assessment bank
  `level-a1`..`level-c1`, vocab, dan pronunciation per level
  terjangkau. Perbaikan penghalang yang ditemukan:
  - `AssessmentTypeId` bukan lagi union tertutup 4 tipe seed — slug
    server termasuk `level-*` (sebelumnya tipe berbohong soal payload).
  - Course hasil impor tidak punya outcome/prasyarat authored:
    tampilan memakai deskripsi authored sebagai outcome dan menyatakan
    prasyarat kosong apa adanya (`courseDisplayCopy`), bukan subtitle
    kosong / "Before you start: ".
  - Vocab hasil impor tidak punya definisi Inggris/part-of-speech:
    arti Indonesia ditampilkan sebagai definisi
    (`vocabularyDisplayDefinition`), pemisah menggantung di detail
    vocab dibuang.
  - Vocab per level sebelumnya hanya terjangkau lewat word-of-day/
    saved/lesson-preview (lesson impor tidak membawa `vocabularyIds`):
    detail course kini memuat **Words in this course (N)** (chip kata
    level course → detail vocab), tombol assessment level (hanya bila
    bank `level-<level>` benar ada di server), dan tombol
    Pronunciation practice.
- **Seed starter diarsipkan setelah impor**: impor A1 dengan slug
  course berbeda mengarsipkan course `english-a1-foundations` +
  lesson-nya yang tersisa dalam transaksi impor yang sama
  (`archivedSeedCourse`/`archivedSeedLessons` di hasil + audit).
  Hanya A1 yang memicu (impor B2 duluan tidak mengosongkan katalog
  A1); file A1 yang memakai slug seed mengambil alih course itu.
  Baris tidak dihapus (progres learner lama utuh), dan `Seed()`
  insert-`ON CONFLICT DO NOTHING` sehingga seed/deploy berikutnya
  tidak menghidupkannya lagi. Instalasi baru sebelum impor tetap
  bootstrap dari seed; tes yang bergantung seed tidak berubah karena
  mereka tidak mengimpor A1.
- **Deploy menyertakan kurikulum**: `Dockerfile.api` menyalin
  `content/curriculum/` ke `/app/content/curriculum/` +
  `ENV CURRICULUM_DIR` (compose menegaskan nilai yang sama);
  `deploy.sh` menjalankan `api curriculum import` sesudah `seed`,
  sebelum stack naik — impor idempoten tervalidasi, file invalid
  menggagalkan deploy, bukan menerbitkan konten rusak. Rollback
  image tidak mengimpor ulang (konten DB tetap versi terakhir yang
  terimpor; rollback konten = impor file versi sebelumnya, doc 43).

## Verifikasi (VM, Postgres ephemeral)

- `go test ./...` dengan `TEST_DATABASE_URL`: hijau, termasuk tes baru
  arsip seed (impor A1, re-impor, re-seed tidak resurrect, impor B2
  tidak mengarsip, takeover slug seed) dan katalog learner sesudah
  impor A1 hanya course authored + detail seed 404.
- Impor nyata kelima file lewat CLI dari layout image simulasi
  (`CURRICULUM_DIR` ke salinan `content/curriculum`) + telusuri API
  sebagai learner: sebelum impor katalog hanya seed; sesudah impor +
  seed ulang katalog persis 5 course A1–C1, tiap course 4 modul/12
  lesson, total 60 lesson, vocab 60/level, pronunciation 20/level,
  assessment `level-a1..c1` ada, attempt `level-b2` 20 soal tanpa
  kunci jawaban dan submit tergrading, course+lesson seed 404.
  Sebagai admin: status 5 level `inSync`, validate C1 valid,
  re-import A1 idempoten (`archivedSeedCourse=false`).
- Admin: `npm test` (apiBase + model kurikulum) dan `npm run build`
  (tsc strict + vite) hijau. Mobile: `tsc --noEmit` + unit test
  (termasuk `test:curr` baru) hijau.
- Docker tidak tersedia di VM: image tidak dibuild di sini; yang
  diverifikasi adalah isi `Dockerfile.api`/compose/deploy.sh +
  simulasi layout file dan `CURRICULUM_DIR` yang sama persis.

## Batas jujur

- Hitungan database di halaman admin adalah yang terjangkau learner
  per level, jadi vocabulary/pronunciation A1 bisa lebih besar dari
  file (item seed lama tidak pernah dihapus importer, doc 43).
- Belum ada workflow Draft→Review→Approved (doc 43); halaman ini
  validate/import langsung dengan gerbang validator + audit.
