# Kurikulum LERIVO — authoring terstruktur

Konten kurikulum ditulis sebagai **satu file JSON per level CEFR** di
direktori ini: `A1.json`, `A2.json`, `B1.json`, `B2.json`, `C1.json`
(ejaan huruf kecil `a1.json` juga diterima; nama kanonis huruf besar).
File divalidasi ketat lalu diimpor idempoten ke database — tidak lagi
lewat seed/migrasi manual (docs/bmad/43).

## Skema persis

```json
{
  "level": "A1",
  "course": {"slug": "lerivo-a1", "title": "...", "description": "..."},
  "modules": [
    {"slug": "m-a1-...", "title": "...", "lessons": [
      {"slug": "l-a1-...", "title": "...", "kind": "grammar",
       "skill": "grammar", "body": "...",
       "questions": [
         {"prompt": "...", "options": ["...", "...", "..."],
          "correctIndex": 0, "explanation": "..."}
       ]}
    ]}
  ],
  "vocabulary": [
    {"word": "...", "phonetic": "/.../", "meaning_id": "...", "example": "..."}
  ],
  "pronunciation": [
    {"phrase": "...", "focus": "..."}
  ],
  "assessment": {"title": "...", "questions": [
    {"prompt": "...", "options": ["...", "...", "..."], "correctIndex": 0,
     "explanation": "...", "skill": "grammar"}
  ]}
}
```

Field di luar skema ditolak (typo tidak boleh menghilangkan konten
diam-diam).

## Aturan validator (semua wajib)

- `level` salah satu `A1 A2 B1 B2 C1` dan sama dengan nama file.
- Slug: huruf kecil/angka dipisah tanda hubung tunggal, maks 80
  karakter, **unik di seluruh file** (course + module + lesson), dan
  tidak bentrok slug turunan importer (`<lesson>-q1`, `<lesson>-body`,
  `<lesson>-q1-block`).
- Semua bagian wajib ada dan tidak kosong: modules (tiap module
  ≥1 lesson), vocabulary, pronunciation, assessment (≥1 soal).
  Satu file = satu level utuh.
- `kind`/`skill` lesson dan `skill` soal assessment salah satu:
  `grammar vocabulary listening reading speaking writing`.
- `body` lesson tidak kosong. **Baris pertama body menjadi objective**
  lesson di daftar course — tulis tujuan singkat di baris pertama
  (maks 140 karakter, divalidasi; doc 45), materi sesudahnya.
  Lesson `writing` boleh tanpa `questions`
  (body-nya adalah tugas); lesson lain wajib ≥1 soal.
- Tiap soal: `prompt` + `explanation` tidak kosong, opsi ≥3 (maks 6),
  unik (case-insensitive), tidak kosong, `correctIndex` wajib ada dan
  di dalam rentang opsi.
- Kata vocabulary unik, frasa pronunciation unik; `phonetic`,
  `meaning_id`, `example`, `focus` tidak kosong.

## Hasil impor (pemetaan ke DB)

- course → `courses` (level_from/level_to = level, skills diturunkan
  dari lesson); module → `modules`; lesson → `lessons` dengan
  `sort_order` global urutan file (rantai kunci learning path),
  `xp_reward` 20, durasi diturunkan dari jumlah soal.
- `body` → blok materi `<lesson>-body`; soal → `exercises`
  `<lesson>-q<N>` (kunci jawaban hanya di server) + blok soal.
- vocabulary → `vocabulary_items` id `v-<level>-<kata>`
  (`meaning_id` → `translation_id`).
- pronunciation → `pronunciation_phrases` slug `p-<level>-<N>`.
- assessment → tipe `level-<level>` + bank soal sendiri
  `aq-<level>-<N>` (tidak berbagi bank starter).
- Impor ulang file yang sama = hasil sama (idempoten). Konten yang
  dihapus dari file diarsipkan/dibuang dari sajian (lesson course itu,
  frasa/soal assessment berawalan slug level, soal/blok lesson yang
  diimpor); vocabulary tidak pernah dihapus (mungkin sudah disimpan
  learner). Memakai slug yang sama dengan konten seed = mengambil
  alih baris itu.

## Cara menjalankan

```bash
# CLI (dari services/api; CURRICULUM_DIR meng-override lokasi)
go run ./cmd/api curriculum validate          # semua file yang ada
go run ./cmd/api curriculum validate A1 B1    # level tertentu
go run ./cmd/api curriculum import            # impor semua file yang ada
go run ./cmd/api curriculum import A1
```

Atau lewat admin API (token admin):

- `GET  /v1/admin/curriculum/status` — status per level: file
  (ada/valid/hitungan/hash), isi DB, impor terakhir, `inSync`.
- `POST /v1/admin/curriculum/{level}/validate`
- `POST /v1/admin/curriculum/{level}/import` — 422 + daftar issue
  bila tidak valid (tidak ada yang diimpor); semua tindakan masuk
  audit log.

Deploy wajib menyertakan direktori `content/curriculum/` di samping
binary (atau set `CURRICULUM_DIR` ke lokasinya).
