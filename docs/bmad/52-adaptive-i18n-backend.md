# 52 — Adaptive engine + i18n pesan backend

Keputusan Juragan: i18n penuh ID/EN (UI bisa diganti, tersimpan sebagai
preferensi) + adaptive engine nyata. Dokumen ini adalah kontrak backend
(`services/api`) untuk integrasi FE. Semua angka dihitung dari data
server tersimpan — tidak ada stub/mock/angka karangan.

## 1. Endpoint baru

### `GET /v1/me/adaptive` (auth Bearer)

Query opsional: `limit` (1–100, default 20, di-clamp maks 50) = jumlah
maksimum item `dueReviews`.

Respons 200:

```json
{
  "language": "id",
  "estimatedLevel": "B1",
  "focusSkill": "vocabulary",
  "mastery": [
    {
      "skill": "grammar",
      "mastery": 45,
      "status": "emerging",
      "evidenceCount": 2,
      "evidenceBySource": { "lesson": 2, "assessment": 0, "review": 0 },
      "lastEvidenceAt": "2026-12-26T01:00:00Z",
      "trend": [40, 50]
    }
  ],
  "recommendedLesson": { "...": "objek rekomendasi pertama atau null" },
  "recommendations": [
    {
      "lessonId": "l-a1-introduce",
      "title": "Introducing yourself",
      "objective": "Say where you are from and what you do.",
      "level": "A1",
      "kind": "speaking",
      "skill": "speaking",
      "courseId": "english-a1-foundations",
      "moduleId": "m-a1-hello",
      "durationMinutes": 6,
      "xpReward": 20,
      "proOnly": false,
      "locked": false,
      "state": "not_started",
      "bestScore": 0,
      "reasonCode": "weak_skill_focus",
      "reason": "Fokus memperkuat berbicara yang masih lemah"
    }
  ],
  "pathComplete": false,
  "lessonsCompleted": 1,
  "lessonsTotal": 7,
  "dueReviews": [
    {
      "id": "v-polite", "word": "polite", "partOfSpeech": "adjective",
      "phonetic": "/pəˈlaɪt/", "definition": "Showing good manners and respect.",
      "example": "It is polite to say thank you.", "translationId": "sopan",
      "related": ["courteous", "respectful"], "level": "A2",
      "repetitions": 0, "lapses": 0, "easeFactor": 2.5,
      "intervalDays": 0, "dueAt": "2026-12-26T01:00:00Z",
      "lastGrade": null, "lastReviewedAt": null
    }
  ],
  "dueReviewCount": 1,
  "nextReviewDueAt": null,
  "reviewDeck": { "total": 1, "due": 1, "new": 1, "learning": 0, "mastered": 0 },
  "generatedAt": "2026-12-26T01:00:00Z"
}
```

Semantik:

- `mastery` selalu 7 skill: `speaking, listening, reading, writing,
  vocabulary, grammar, pronunciation` (urutan tetap).
  - `mastery`: 0–100 atau **`null` bila belum ada bukti** (bukan 0).
  - `status`: `no_evidence` | `emerging` (<55) | `developing` (55–74) |
    `proficient` (75–89) | `mastered` (≥90).
  - Bukti nyata: skor `learning_activity_events` per skill (hasil
    lesson/conversation/writing yang dinilai server), `skill_scores`
    asesmen terkumpul, dan grade review kosakata (skill `vocabulary`).
  - Rumus: rata-rata tertimbang resensi, half-life 30 hari
    (`w = 0.5^(umur_hari/30)`), dibulatkan. Bukti lama memudar, bukan
    mengunci learner ke skor lama.
  - `trend`: maks 4 skor bukti terakhir, kronologis.
- `focusSkill`: skill dengan mastery terendah di antara yang punya
  bukti, atau `null`.
- `recommendations`: maks 5 lesson published yang **belum selesai dan
  tidak terkunci prasyarat** (aturan kunci sama persis dengan katalog:
  lesson sebelumnya di course yang sama harus selesai; yang sudah
  dimulai selalu terbuka). Urutan: (1) resume `in_progress`,
  (2) dapat diakses (lesson Pro turun ke belakang untuk user Free),
  (3) skill terlemah bila mastery <55, (4) kecocokan level dengan
  `estimatedLevel` (di level sama > di bawah untuk remediasi > di atas),
  (5) mastery skill terendah (belum terukur dianggap 45),
  (6) urutan jalur kurikulum (level, course, modul, sort_order).
  - `reasonCode` stabil untuk logika FE: `resume_in_progress` |
    `weak_skill_focus` | `explore_new_skill` | `level_fit` |
    `next_in_path`. `reason` sudah terlokalisasi ID/EN.
  - `recommendedLesson` = `recommendations[0]` atau `null` (semua
    selesai/terkunci). `pathComplete=true` bila semua lesson published
    selesai. Learning Path FE menyesuaikan dari sini: sorot
    `recommendedLesson`, urutkan/tandai dari `recommendations`,
    tampilkan `mastery`/`focusSkill` per skill.
- `dueReviews`: kata di dek tersimpan yang `dueAt <= sekarang`, urut
  jatuh tempo terlama. `dueReviewCount` = total jatuh tempo (bisa >
  panjang array bila kena `limit`). `nextReviewDueAt` = jadwal
  berikutnya yang belum jatuh tempo, atau `null`.
- `reviewDeck`: `total` kata tersimpan, `due` jatuh tempo, `new` belum
  pernah direview, `learning` repetitions>0 & interval<21 hari,
  `mastered` interval ≥21 hari.

### `POST /v1/me/vocabulary-reviews/{id}` (auth Bearer)

Catat hasil review satu kata yang **ada di dek tersimpan**
(`PUT /v1/me/saved-vocabulary/{id}` mendaftarkan kata ke dek, langsung
jatuh tempo; `DELETE` mengeluarkannya beserta jadwalnya, riwayat review
tetap jadi bukti mastery).

Body: `{ "grade": 2 }` — `0`=again/lupa, `1`=hard, `2`=good, `3`=easy.
Header opsional `Idempotency-Key` (maks 128 char): retry dengan key sama
mengembalikan hasil tersimpan tanpa menggeser jadwal lagi
(`replayed:true`); key sama untuk kata lain → `409 CONFLICT`.

Respons 200:

```json
{
  "vocabularyId": "v-polite", "grade": 2, "repetitions": 1, "lapses": 0,
  "easeFactor": 2.5, "intervalDays": 2, "dueAt": "2026-12-28T01:00:00Z",
  "lastReviewedAt": "2026-12-26T01:00:00Z", "dueReviewCount": 0,
  "replayed": false
}
```

Error: grade hilang/di luar 0–3 → `400 VALIDATION_ERROR` +
`details.fields.grade`; kata tidak dikenal → `404 NOT_FOUND`
("Kosakata tidak ditemukan" / "Vocabulary not found"); kata dikenal tapi
tidak di dek → `404 NOT_FOUND` ("Kosakata ini tidak ada di dek
tersimpanmu" / "Vocabulary is not in your saved deck").

Algoritma SRS (SM-2 variant, deterministik, diuji unit):

| grade | ease | interval berikutnya |
|---|---|---|
| 0 again | −0.20 | repetitions reset, lapses+1, due +10 menit |
| 1 hard | −0.15 | rep1: 1 hari, rep2: 3 hari, rep≥3: `round(base × ease × 0.7)` |
| 2 good | tetap | rep1: 2 hari, rep2: 6 hari, rep≥3: `round(base × ease)` |
| 3 easy | +0.15 | rep1: 4 hari, rep2: 10 hari, rep≥3: `round(base × ease × 1.3)` |

Ease di-clamp [1.3, 2.8]; interval sukses [1, 365] hari dan selalu
tumbuh; `base = max(interval sebelumnya, hari sejak review terakhir)`
(review terlambat yang berhasil dapat kredit hari yang berlalu).
Review mencatat hari aktivitas (streak, timezone learner), tanpa XP
(anti-farming). Grade menjadi bukti mastery `vocabulary`
(0→0, 1→40, 2→75, 3→100).

Migrasi `0021_adaptive_srs.sql`: tabel `vocabulary_reviews` +
`vocabulary_review_events` (riwayat + idempotency), backfill dari
`saved_vocabulary` (due = `saved_at`). Ekspor data pribadi kini memuat
`vocabularyReviews` + `vocabularyReviewEvents`; hapus akun cascade.

## 2. i18n pesan backend (ID/EN)

Kontrak error **tidak berubah**: status, `error.code`, bentuk JSON sama.
Yang mengikuti bahasa hanya `error.message` dan `details.fields.*`.

Urutan penentuan bahasa:

1. **Preferensi tersimpan** pengguna terautentikasi:
   `preferences.accessibility.appLanguage` →
   `learner_profiles.ui_language` → `users.locale`.
2. Header **`Accept-Language`** (id/en, menghormati q-value) — jalur
   utama sebelum login (register/login/recovery).
3. Default **`id`** (produk Indonesia-first; `users.locale` default
   `id-ID`, jadi pengguna baru menerima Bahasa Indonesia).

Tiga permukaan preferensi adalah **satu preferensi tersimpan** dan
disinkronkan server: `PATCH /v1/me {locale:"en-US"|"id-ID"}`,
`PATCH /v1/me {uiLanguage:"en"|"id"}` (kini divalidasi), dan
`PATCH /v1/me/preferences {accessibility:{appLanguage:"en"|"id"}}`
saling memperbarui `users.locale` + `ui_language` + `appLanguage`.
FE cukup memakai salah satu; saat user mengganti bahasa UI, panggil
salah satunya dan pesan backend berikutnya mengikuti. Untuk request
belum login, kirim `Accept-Language` sesuai bahasa UI.

Cakupan terjemahan (katalog `internal/httpapi/i18n.go`, 183 entri +
pola dinamis; audit mekanis: semua pesan error/field statis yang
menghadap learner ter-cover):

- Semua pesan envelope error + pesan validasi per-field (termasuk
  age gate 16+, kata sandi, onboarding, preferensi, asesmen, voice/
  kuota, tutor, langganan, privasi, adaptive/SRS).
- String sukses utama: `evidence`/`nextStep` di `GET /v1/me/progress`
  dan `GET /v1/me/skills/{skill}`, `assessmentsNote`/`invoicesNote` di
  subscription, `note` batal langganan store, `scoringNote` hasil
  asesmen, `reason` rekomendasi adaptive, summary akhir percakapan
  tutor teks.
- Notifikasi in-app dilokalisasi **saat dibuat** mengikuti bahasa
  penerima (welcome, reminder, milestone, premium, ekspor data).
  Notifikasi lama tidak diterjemahkan ulang.

Batas jujur:

- Konten kurikulum/katalog dari database (judul lesson, definisi
  kosakata, FAQ, legal, nama/tagline/benefit paket, judul milestone,
  teks persetujuan consent) tetap satu bahasa sesuai data — lokalisasi
  konten adalah pekerjaan konten/kurikulum, bukan pesan backend.
- Pesan operator admin murni boleh jatuh ke Inggris; pesan yang belum
  ada di katalog selalu jatuh ke teks Inggris sumbernya, tidak pernah
  kosong. Pesan auth sebelum sesi terverifikasi (token invalid/sesi
  dicabut) mengikuti `Accept-Language`/default karena preferensi
  tersimpan belum dapat dibaca.
- `billingSource` tetap label stabil Inggris; FE memetakan dari
  `source` bila perlu.

## 3. Bukti tes

`internal/httpapi/adaptive_i18n_test.go` (DB nyata):

- Unit: mastery resensi (bukti baru mengalahkan bukti lama), transisi
  SRS semua grade + clamp ease/interval + kredit review terlambat,
  parsing `Accept-Language` q-value, katalog/pola terjemahan,
  urutan rekomendasi (resume > skill lemah > Pro untuk Free, lesson
  terkunci tidak pernah direkomendasikan).
- Integrasi HTTP+DB: learner baru (mastery null/`no_evidence`,
  rekomendasi lesson pertama, bahasa `id`), simpan kata → jatuh tempo,
  review good → interval 2 hari + replay idempoten tidak menggeser
  jadwal, again → lapse+reset, grade invalid/kata di luar dek/kata
  tidak dikenal (pesan ID), bukti lesson+asesmen+review → mastery/
  `focusSkill` nyata, ganti bahasa via `locale` lalu `appLanguage`
  (sinkronisasi tiga permukaan + preferensi tersimpan mengalahkan
  header), login/register mengikuti `Accept-Language`/default ID
  (termasuk age gate), unsave menghapus jadwal, tanpa auth 401.
- Asersi lama yang mengharapkan teks Inggris diperbarui ke default ID
  (pf03, pf09, pf12, pf13, qa36, waves milestone) — perilaku memang
  berubah sesuai keputusan i18n; kode error tidak berubah.
- `openapi/openapi.yaml` memuat dua route baru (tes kontrak OpenAPI).
