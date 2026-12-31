# 82 — SECURITY_GATE item 20: konten published berversi/immutable + answer key (30 Des 2026)

Brief: slice proaktif privat, commit lokal saja (tidak push/deploy).
Item 20: "Konten published berversi dan immutable; answer key tidak
bocor ke payload mobile."

## Temuan audit (sebelum perbaikan)

1. **Mutasi diam-diam nyata.** Skema punya `(slug, version)`, tetapi
   `curriculum.Import` memaku versi 1 dan `ON CONFLICT DO UPDATE`
   menimpa course/module/lesson/block/exercise/vocabulary/
   pronunciation/assessment di tempat, menghapus exercise/block basi.
   Edit file kurikulum mengubah soal + kunci yang sedang dikerjakan
   learner tanpa versi baru. `curriculum_imports` hanya hash+hitungan,
   tanpa snapshot/versi. Assessment attempt hanya memaku slug soal,
   jadi review/grading memakai kunci terbaru, bukan yang dilihat
   learner.
2. **Kebocoran kunci nyata di bundle mobile.** Payload API sebelum
   submit bersih (lesson/attempt/assessment tidak memilih
   `correct_index`/`accepted_answers`/`pairs`/`explanation`), tetapi
   seed demo mobile (`apps/mobile/src/data/seed.ts`, ikut ter-bundle
   di build produksi walau hanya dipakai mode demo eksplisit)
   menduplikasi persis bank placement server `aq1`–`aq10` beserta
   `correctIndex`/`acceptedAnswers`/`explanation`-nya. Siapa pun yang
   mengekstrak bundle bisa membaca kunci placement asli.
3. Matching assessment diacak deterministik, tetapi hasil acakan bisa
   menyisakan pasangan di posisi aslinya (termasuk semua posisi =
   kunci utuh terbaca dari urutan).
4. Transkrip listening memang dikirim sebelum submit (keputusan
   PF07: tidak ada aset audio, UI melabelinya transkrip untuk
   dibaca) — itu materi soal, bukan kunci; penjelasan/kunci tetap
   tidak dikirim.

## Perbaikan

- **Migrasi `0032_content_versioning.sql`**: `vocabulary_items`,
  `pronunciation_phrases`, `assessment_types` dapat kolom `version`
  (+`status` untuk vocabulary), PK menjadi `(slug/id, version)`,
  `modules` dapat `status`, indeks unik parsial tepat satu versi
  `published` per slug di semua tabel konten kurikulum,
  `curriculum_imports` dapat `version` + snapshot `document`,
  `assessment_attempts` dapat `question_versions`. Trigger DB
  menolak UPDATE kolom konten dan DELETE pada courses/modules/
  lessons/lesson_blocks/exercises/vocabulary/pronunciation/
  assessment types+questions (hanya `status` dan flag operasional
  `pro_only`/`icon` boleh berubah) dan menolak UPDATE/DELETE
  `curriculum_imports` (append-only).
- **Importer berversi** (`internal/curriculum/import.go`): hash sama
  dengan impor terakhir = versi sama, idempoten tanpa mutasi; hash
  berubah (atau takeover slug seed tanpa riwayat) = versi baru
  `max+1` untuk semua entitas file, versi published lama diarsipkan,
  tidak ada baris dihapus. Nilai operasional yang tidak ada di file
  (icon/pro_only, definition/part_of_speech/related vocabulary,
  flag assessment type) disalin ke versi baru. Snapshot dokumen +
  versi tercatat di `curriculum_imports` dan audit log; `Result`
  dan status admin menampilkan `version` (admin LevelCard ikut
  menampilkan "versi N").
- **Attempt memaku versi**: assessment attempt menyimpan
  `question_versions` saat start; save/submit/review memuat baris
  versi terpaku walau sudah diarsipkan. Lesson attempt sudah memaku
  `lesson_version` dan submit menilai versi itu.
- **Pembaca hanya versi published** (modul di course detail/path,
  vocabulary list/detail/save; saved vocabulary + SRS review
  menyelesaikan id ke versi terbaru walau terarsip).
- **Seed demo mobile** diganti bank demo-only `demo-aq1..10` dengan
  soal berbeda dari semua bank server; kuncinya hanya membuka soal
  demo.
- **Matching deranged**: tidak ada item kanan di posisi pasangannya.
- Update copy legacy di `store.Seed` dihapus (mutasi published saat
  deploy; perbaikan copy lewat impor versi baru).

## Bukti test (PostgreSQL 17.12 nyata, Go 1.27.5)

- `TestSecurityGate20PublishedContentVersionedImmutable`
  (curriculum): impor v1 → 15 mutasi langsung (UPDATE kunci/
  penjelasan/judul di 10 tabel + DELETE + ubah/hapus riwayat impor)
  semua ditolak trigger; flag `pro_only` tetap boleh; impor berubah
  = v2, v1 byte-identik, tepat satu published per slug, snapshot
  v2 tersimpan; re-impor hash sama tetap v2 tanpa baris v3; revert
  ke dokumen v1 = v3.
- `TestSecurityGate20AnswerKeyNeverInLearnerPayloadBeforeSubmit`
  (httpapi): soal sentinel semua kind assessment + penjelasan bank
  seed sebagai sentinel; payload courses/course/lessons/lesson/
  vocabulary/pronunciation/adaptive/assessment-types/results,
  lesson attempt start, submit+complete parsial (422), placement +
  sentinel assessment start, review sebelum submit (409), save
  answer, dan ekspor data sebelum submit — tidak ada field
  `correctIndex`/`acceptedAnswers`/`explanation`/`pairs` dan tidak
  ada string sentinel. Matching terbukti deranged. Kontrol positif:
  submit lesson + review assessment sesudah submit memuat kunci/
  penjelasan; publikasi v2 di tengah attempt tidak mengubah
  grading/review attempt v1. Mutation-check: menyuntikkan
  `correctIndex` ke payload lesson membuat test gagal di lesson
  detail (lalu dikembalikan).
- `securityGate20Seed.test.ts` (mobile, `npm run test:gate20`,
  masuk rantai `npm test`): id demo `demo-aq*`, tidak ada prompt
  bank placement server, tidak ada id exercise server.
- Suite terkait: `go test ./...` penuh hijau (curriculum, httpapi,
  platform, voiceprovider) sesudah 4 test lama disesuaikan ke
  kontrak baru (draft writing tidak lagi meng-UPDATE lesson
  published; `ON CONFLICT (slug,version)`); impor CLI kurikulum
  nyata `a1.json` dua kali = versi 1 dua-duanya (12 lesson/60
  soal); mobile typecheck + `test:gate20`/`test:pf07`/`test:curr`
  hijau; admin test 45/45 + typecheck hijau. E2E tidak dijalankan:
  kontrak API hanya aditif (`version`) dan seed demo tidak dipakai
  mode API.

## Sisa / batas jujur

- Konten katalog statis di luar kurikulum (FAQ, milestone, tutor
  mode/scenario, legal, plans) berubah hanya lewat migrasi/seed
  `DO NOTHING` (legal punya field versi sendiri); trigger
  immutability mencakup konten kurikulum + seed starter, bukan
  tabel statis itu.
- `completeLesson` menilai versi lesson published saat complete,
  bukan versi saat draft dimulai (submit attempt dan assessment
  sudah terpaku). Impor di tengah lesson + complete tanpa reload
  bisa menilai jawaban draft terhadap opsi versi baru.
- Migrasi down hanya aman sebelum ada versi >1 (sengaja gagal
  daripada menghapus riwayat). Di DB lama, indeks unik parsial
  gagal keras bila ada slug dengan >1 versi published manual —
  itu sinyal untuk dibersihkan manual sebelum deploy, bukan
  ditimpa diam-diam.
- Belum terdeploy: InstaBox/produksi masih kode lama sampai Juragan
  memilih push+deploy.

Gate: 13/25 → **14/25** (item 20 dicentang).
