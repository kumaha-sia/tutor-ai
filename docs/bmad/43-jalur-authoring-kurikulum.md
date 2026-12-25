# 43 — Jalur authoring kurikulum terstruktur (Bagian 1 kurikulum)

Tanggal: 26 Des 2026. **Update doc 44:** admin web Curriculum, arsip seed starter setelah impor A1, dan artefak deploy + impor otomatis sudah dibangun; tiga butir "belum" di bawah superseded. Konteks: rencana production-ready doc 41 Tahap 4
(authoring/import konten dulu, baru produksi kurikulum A1–C1) dan
keputusan konten #3. Bagian ini membangun **jalurnya**; file konten
`content/curriculum/*.json` ditulis terpisah. Panduan author:
`content/curriculum/README.md`.

## Yang dibangun

- Package `services/api/internal/curriculum`:
  - Skema file persis `content/curriculum/<level>.json` (A1–C1;
    ejaan `a1.json` juga diterima):
    `{level, course{slug,title,description}, modules[{slug,title,
    lessons[{slug,title,kind,skill,body,questions[{prompt,options,
    correctIndex,explanation}]}]}], vocabulary[{word,phonetic,
    meaning_id,example}], pronunciation[{phrase,focus}],
    assessment{title,questions[{prompt,options,correctIndex,
    explanation,skill}]}}`.
  - Parser ketat: field tak dikenal ditolak, satu objek JSON,
    maks 8 MiB; `correctIndex` hilang ≠ 0 (pointer).
  - Validator ketat mengembalikan **semua** issue berpath JSON
    (`modules[0].lessons[2].questions[1].correctIndex`): level
    A1–C1, slug unik se-file (course/module/lesson) + tidak bentrok
    slug turunan, opsi ≥3 unik tidak kosong, correctIndex valid,
    body/prompt/explanation tidak kosong, kind/skill tertutup
    (`grammar vocabulary listening reading speaking writing`),
    semua bagian wajib tidak kosong, kata/frasa unik, batas ukuran.
    Lesson `writing` boleh tanpa soal (body = tugas, sama seperti
    seed PF10).
  - Importer idempoten satu transaksi (advisory lock) ke skema DB
    nyata: `courses/modules/lessons` (sort_order global = rantai
    kunci path, objective diturunkan dari baris pertama body,
    xp 20), `lesson_blocks` (body + blok soal), `exercises`
    server-graded `<lesson>-q<N>`, `vocabulary_items`
    `v-<level>-<kata>` (meaning_id→translation_id),
    `pronunciation_phrases` `p-<level>-<N>`, assessment per level
    `level-<level>` + bank sendiri `aq-<level>-<N>`. Versi baris
    tetap 1, file adalah sumber kebenaran; impor ulang = hasil sama.
    Konten yang dihapus dari file diarsipkan/dibuang dari sajian
    (lesson course itu, frasa & soal assessment berawalan slug
    level, exercise/blok basi, module tanpa lesson terbit);
    vocabulary tidak pernah dihapus. Slug course/module/lesson
    milik level lain ditolak (anti-bajak lintas level); reorganisasi
    selevel termasuk mengambil alih slug seed tetap boleh. Nilai yang bukan milik skema
    authoring (course outcome/icon/pro_only/prerequisites/topics,
    lesson vocabulary_ids/pro_only, vocab definition/part_of_speech/
    related, kebijakan retake assessment) **tidak ditimpa** impor.
  - Status per level: file (ada/valid/issue/hitungan/hash SHA-256
    kanonis), isi DB yang bisa dijangkau learner, impor terakhir,
    `inSync` (hash file = hash impor terakhir).
- Migrasi `0019_curriculum_imports.sql`: riwayat impor per level
  (hash + hitungan + aktor). Audit tindakan tetap `audit_log`.
- Endpoint admin (role admin, kunci jawaban tidak pernah keluar):
  `GET /v1/admin/curriculum/status`,
  `POST /v1/admin/curriculum/{level}/validate`,
  `POST /v1/admin/curriculum/{level}/import` (422 + issues bila
  tidak valid, tidak ada impor parsial). Audit:
  `curriculum.validate`, `curriculum.import` (di transaksi impor),
  `curriculum.import_rejected`.
- CLI: `cmd/api curriculum validate|import [level...]` (tanpa level:
  semua file yang ada; level eksplisit yang hilang/invalid = gagal).
  Lokasi file: `CURRICULUM_DIR`, else `content/curriculum` relatif
  CWD atau `../../content/curriculum` (dari `services/api`).

## Keputusan & batas jujur

- Seed starter **tidak dihapus**: ia bootstrap instalasi baru dan
  tes bergantung padanya. Jalur authoring menggantikan cara menulis
  konten berikutnya; file A1 yang memakai slug seed mengambil alih
  baris seed itu, slug course berbeda = course tambahan di samping
  seed (terlihat di status, keputusan author).
- Belum ada workflow Draft→Review→Approved→Published dan role
  Author/Reviewer/Publisher (doc 41 Tahap 4 penuh): impor langsung
  terbit, gerbangnya validator + audit + admin-only. Rollback =
  impor ulang file versi sebelumnya (hash tercatat).
- Skema authoring tidak punya `definition`/`part_of_speech`
  vocabulary, outcome/prasyarat course, objective/durasi/xp lesson,
  maupun kebijakan retake assessment: importer menurunkan yang bisa
  diturunkan secara faktual (objective baris pertama, durasi dari
  jumlah soal, skills dari lesson/soal) dan membiarkan sisanya
  apa adanya — bukan mengarang copy.
- Mengubah kunci jawaban soal yang sedang dikerjakan learner berlaku
  untuk attempt berjalan (baris versi 1 ditimpa); sama seperti edit
  seed selama ini.
- Deploy wajib menyertakan `content/curriculum/` atau set
  `CURRICULUM_DIR`; artefak deploy belum diubah di bagian ini.
- Admin web UI untuk status/impor belum dibangun (endpoint siap).

## Verifikasi

- `internal/curriculum/curriculum_test.go`: dokumen valid lolos;
  38 mutasi invalid ditolak di path yang tepat; parser ketat
  (field asing, JSON rusak, correctIndex hilang); LoadFile dua
  ejaan + mismatch level.
- `internal/curriculum/import_test.go` (Postgres nyata): pemetaan
  semua tabel, urutan path, objective turunan, kunci server-side,
  blok body+soal, impor ulang idempoten (hitungan sama, tidak ada
  yang diarsipkan, seed utuh), revisi file mengarsipkan konten
  terhapus, bajak slug lintas level ditolak, dokumen invalid tidak menulis apa pun, status
  file/DB/impor-terakhir/`inSync` termasuk file berubah sesudah impor.
- `internal/httpapi/admin_curriculum_test.go`: 401/403, status
  sebelum/sesudah impor, validate valid/invalid/hilang/level asing,
  impor invalid 422 tanpa tulisan, impor ganda idempoten, lesson
  hasil impor tersaji ke learner tanpa kunci jawaban, audit log
  berisi validate/import/import_rejected.
