# 54 — Integrasi FE adaptive + QA adversarial integrasi

Tanggal: 2026-12-26. Scope: `apps/mobile` + dokumen ini.
`services/api` tidak diubah (tidak ditemukan bug integrasi backend).
Kontrak: doc 52 (backend adaptive+i18n), doc 53 (i18n mobile).

## 1. Klien API + bahasa

- `src/domain/adaptive.ts` — tipe kontrak persis doc 52
  (`AdaptiveState`, `SkillMastery` dengan `mastery: number | null`,
  `RecommendedLesson`, `DueReview`, `VocabularyReviewResult`,
  `ReviewGrade 0..3`) + helper murni: `weakestMastery` (null
  dikeluarkan, tidak pernah dianggap 0), `masteryStatusKey`,
  `reviewIntervalLabel` (again→menit, else hari), `applyReviewResult`.
- `src/data/api.ts` — `adaptiveApi.get(limit=50)`
  (`GET /v1/me/adaptive`) dan `adaptiveApi.reviewVocabulary(id, grade,
  idempotencyKey)` (`POST /v1/me/vocabulary-reviews/{id}` body
  `{grade}`, header `Idempotency-Key`). Bootstrap memuat adaptive
  sebagai slice sekunder: gagal → `adaptive: null` + warning, UI
  menyatakan gagal muat, tidak mengarang.
- `Accept-Language`: wiring doc 53 sudah benar untuk request biasa
  (termasuk pra-login: bahasa aktif module-level diset dari draft
  lokal sebelum render pertama, chip Welcome mengubahnya). Dua celah
  dilengkapi di slice ini:
  1. `apiDownloadText` (ekspor data) belum membawa `Accept-Language`
     — sekarang membawa.
  2. Mode demo belum membaca draft bahasa tersimpan sebelum render
     pertama — sekarang membaca (UI + header tidak mulai di bahasa
     salah).
- Ganti bahasa menyinkronkan server: `setAccessibility` →
  antrean prefs `PATCH /v1/me/preferences
  {accessibility:{appLanguage}}` (server mencerminkan ke
  `uiLanguage`/`locale`, doc 52). Pilihan pra-login terantre dengan
  owner null dan di-flush saat `completeSignIn` sebelum bootstrap,
  jadi bahasa pilihan di Welcome menjadi preferensi akun baru.
  Setelah flush bahasa berhasil, FE refetch adaptive agar `reason`
  rekomendasi ikut bahasa baru tanpa menunggu bootstrap berikutnya.
- Idempotensi review: satu `Idempotency-Key` per intent
  (kata+`dueAt`+grade) disimpan di AppContext; retry setelah gagal
  jaringan memakai key sama → server replay, jadwal tidak bergeser
  dua kali. Key dibuang setelah sukses.
- `state.adaptive` + `adaptiveError`; aksi `refreshAdaptive()` dan
  `reviewVocabulary(id, grade)` (terapkan hasil server, lalu refetch
  adaptive karena bukti mastery vocabulary berubah). Simpan/lepas
  kata (`toggleSavedVocabulary`) juga refetch adaptive (dek SRS
  berubah). Selesai lesson sudah refetch bootstrap penuh termasuk
  adaptive. Snapshot offline menyimpan adaptive terakhir dengan
  banner offline yang sudah ada.

## 2. UI dari data server

- **Home**: Today's mission = `recommendedLesson` server (judul,
  level, durasi, `reason` terlokalisasi server); `pathComplete`
  ditampilkan jujur. Kartu "Juga direkomendasikan" dari
  `recommendations[1..3]` + `lessonsCompleted/lessonsTotal`. Kartu
  due-review muncul bila `dueReviewCount > 0` (hitungan + statistik
  dek server). Skills-to-grow dari mastery terlemah ber-bukti; semua
  null → pesan "belum ada bukti", bukan bar 0.
- **Learning Path**: node "you are here" dan kartu Up Next mengikuti
  `recommendedLesson`; subtitle node rekomendasi = `reason` server.
- **Progress**: seksi Penguasaan kemampuan — 7 skill dari mastery
  server, null = badge "Belum ada bukti" + penjelasan (bukan 0/100),
  status (emerging/developing/proficient/mastered), jumlah bukti,
  `focusSkill`, ketuk → SkillDetail. Badge radar memakai mastery
  dengan `—` untuk null. Kartu due-review juga di sini.
- **Vocabulary review** (route baru `VocabularyReview`, layar
  `src/screens/adaptive.tsx`): antrean = `dueReviews` server,
  reveal arti, empat grade Again/Hard/Good/Easy (Ulangi/Sulit/
  Bagus/Mudah) → POST review → banner jadwal berikutnya dari hasil
  server (menit/besok/N hari) → kata berikutnya. Selesai/kosong:
  statistik dek + `nextReviewDueAt`. Gagal POST: error jujur, grade
  bisa diketuk ulang dengan key idempoten yang sama. Pintu masuk:
  kartu due di Home/Progress, tombol review di katalog, tombol
  "Mulai review" di detail vocabulary.
- **Demo/offline jujur**: demo tidak menampilkan mastery/jadwal
  karangan — layar review menyatakan mode demo tidak punya akun
  server (kata tersimpan demo tetap bisa dibuka). Adaptive gagal
  muat → pesan gagal, bukan angka pengganti.
- Copy baru: 44 key `adaptive*` di `src/i18n/strings.ts` ID+EN
  (paritas ditegakkan tes i18n + tes adaptive).

## 3. QA adversarial integrasi (VM, backend+Postgres nyata)

Skrip: `apps/mobile/scripts/adaptive-integration-qa.py`
(env `LERIVO_API_BASE`, default `http://127.0.0.1:18099/v1`).
Dijalankan 2026-12-26 melawan API lokal hasil build dari
`services/api` + PostgreSQL 17 portable, migrasi+seed nyata.
**34/34 PASS**, urutan:

1. Age gate pra-login: register DOB 2018 dengan `Accept-Language: id`
   → ditolak "Validasi gagal"; `en` → "Validation failed".
2. Register 16+ (ID) → adaptive awal: 7 mastery `null`/
   `no_evidence`, `focusSkill: null`, rekomendasi
   `l-a1-greetings` reason ID "Coba keterampilan tata bahasa yang
   belum terukur", due 0.
3. Simpan 2 kata (`v-although`, `v-bill`) → due 2.
4. Review good → interval 2 hari, due 1; replay key sama →
   `replayed: true`, `dueAt` sama; key sama untuk kata lain → 409.
5. Review again kata kedua → lapses 1, interval 0 (+10 menit);
   mastery vocabulary = 37 dari 2 bukti review (75+0), focus
   `vocabulary`.
6. Grade 9 → 400 field error; kata tak dikenal → 404 pesan ID;
   kata di luar dek → 404.
7. Selesaikan lesson rekomendasi (skor 100, XP 20) → bukti lesson
   masuk mastery, rekomendasi pindah ke `l-a1-introduce`
   ("Coba keterampilan berbicara yang belum terukur"), 1/7 selesai.
8. Ganti bahasa `PATCH preferences appLanguage=en` → adaptive
   `language: en` walau header `id` (preferensi tersimpan menang),
   reason EN "Try speaking, a skill you have not measured yet",
   error 404 EN, `locale` ikut `en`. Balik via
   `PATCH /me {uiLanguage:"id"}` → adaptive ID dan `appLanguage`
   tersinkron `id`.
9. Token ngawur → 401 (GET adaptive dan POST review); tanpa token
   → 401.
10. Unsave kata → dek menyusut (total 1).

Screenshot: tidak ada browser/Chromium di VM ini, jadi tidak ada
screenshot. Bukti visual pengganti: `expo export --platform web`
sukses dan bundle memuat copy ID adaptive ("Penguasaan kemampuan",
"Jatuh tempo", "Ulangi"). Belum diuji di perangkat fisik.

## 4. Suite

- `npx tsc --noEmit` hijau.
- `npm test` hijau penuh (semua suite lama + i18n + adaptive baru
  7 tes: helper mastery null, label interval, applyReviewResult,
  paritas key, wiring endpoint/idempotensi/Accept-Language/sinkron
  bahasa, layar render data server). `npm run test:adaptive`
  masuk rantai `npm test`.
- Go paket terkait hijau dengan `TEST_DATABASE_URL` nyata:
  `TestComputeMasteryRecency`, `TestNextReviewState`,
  `TestAcceptLanguageAndTranslate`, `TestRecommendLessonsOrdering`,
  `TestAdaptiveAndI18nFlow` — 5/5 PASS.

## Batas jujur

- Rekomendasi `reason` dan pesan backend mengikuti bahasa tersimpan;
  konten kurikulum (judul/definisi) tetap satu bahasa dari server
  (doc 52).
- Antrean sesi review adalah snapshot `dueReviews` saat masuk layar
  (maks 50 dari bootstrap); bila due > 50, sisa due ditampilkan
  sebagai hitungan dan sesi berikutnya mengambil batch baru.
- Pilihan bahasa pra-login menimpa preferensi akun saat login
  (flush sebelum bootstrap) — disengaja: pilihan eksplisit di
  Welcome menang; perangkat baru tanpa pilihan lokal mengikuti
  preferensi server dari bootstrap.
- Belum ada bukti perangkat fisik; bukti VM di atas.
