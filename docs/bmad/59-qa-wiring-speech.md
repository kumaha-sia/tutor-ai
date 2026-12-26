# 59 — QA adversarial wiring mobile pronunciation/TTS

Tanggal: 26 Des 2026. QA independen atas commit `9eec1c6` (doc 58).
Stack VM nyata: backend Go + PostgreSQL lokal (fresh, migrasi+seed+
impor kurikulum A1) + web export mobile, Chromium (Playwright, fake
mic `--use-fake-device-for-media-stream`, viewport 390×844).
Fake provider setia protokol lewat override dev
`AZURE_SPEECH_BASE_URL`/`CARTESIA_BASE_URL`: Azure memvalidasi header
`Pronunciation-Assessment` (ReferenceText, HundredMark, Phoneme,
Comprehensive, miscue+prosody), WAV PCM 16 kHz, key header; Cartesia
memvalidasi Bearer + `Cartesia-Version: 2026-08-14`, voice string id,
model sonic, output raw pcm_s16le 24000, membalas sine PCM 24 kHz.
Provider dikonfigurasi+enabled lewat admin API (key terenkripsi,
voice id). Screenshot bukti (29 file, gitignored sesuai pola repo):
`apps/mobile/docs/screenshots/qa-speech/`.

## Yang terbukti jalan

- **Belum konfigurasi = 503 jujur** (sebelum admin enable): dengarkan
  model, rekam+assess, dengarkan kata vocab — semua copy ID
  "tidak tersedia saat ini… belum dikonfigurasi", tanpa skor/audio
  karangan, provider tidak dipanggil sama sekali (counter 0/0).
- **Consent flow**: rekam → dialog AI-processing (kebijakan persis
  dari details 403) → setuju → dialog recording → setuju → skor,
  tanpa rekam ulang (Azure tepat 1 panggilan). Batal consent:
  dialog tutup, bisa rekam lagi, tanpa skor. TTS hanya consent AI.
- **Skor per kata**: overall 83, accuracy/fluency/completeness/
  prosody, chip per kata termasuk `mispronunciation`→"salah ucap"
  dan `omission`→"tidak terdengar", teks terdengar ditampilkan.
  Rekaman fake-mic nyata sampai ke provider sebagai WAV 16 kHz
  (±1,9 dtk, 59.488 byte).
- **Dengarkan**: model frasa, kata + kalimat contoh VocabularyDetail,
  transkrip lesson (sesudah fix di bawah) — state Memutar, tap stop
  menghentikan, selesai kembali ke label Dengarkan.
- **Cache replay tidak memanggil provider dua kali**: replay frasa,
  kata vocab, dan teks lesson = 0 panggilan Cartesia baru (counter
  provider), termasuk sesudah reload (cache persisten) dan saat
  kuota harian sudah habis.
- **Kuota + copy bilingual**: kuota dihabiskan sungguhan (TTS 30/30,
  pronunciation 20/20, rate-limit 429 kena lebih dulu di tengah
  pengisian). Copy kuota ID dan EN tampil dengan angka + tanggal
  reset untuk kedua fitur; label EN pronunciation/vocab benar;
  ganti bahasa lewat UI LanguageAccessibility bekerja.

## Bug ditemukan + diperbaiki (commit ini)

1. **SamplePlayer lesson mati di mode API nyata.** Lesson dari server
   tidak punya field `transcript` (hanya seed demo); materi ada di
   blok explanation, jadi tombol dengarkan transkrip tidak pernah
   muncul untuk pengguna nyata dan banner "belum punya audio" selalu
   tampil — klaim doc 58 tidak terbukti di jalur produksi.
   Fix: `lessonListenText()` (transcript → dialogue/audio →
   explanation body) dipakai LessonPlayer listening + blok
   audio/video; banner honesty baru "Menyimak dengan
   text-to-speech… bukan suara rekaman" (ID/EN). Terbukti sesudah
   fix: player tampil, consent, memutar, 1 panggilan Cartesia untuk
   teks 613 char, replay cache 0 panggilan.
2. **Policy text consent AI tampil Bahasa Inggris di UI ID**
   (policy recording sudah diterjemahkan, AI belum).
   Fix: `phraseAiPolicy` di katalog EN (persis teks server) + ID.
3. **Copy `languageCoverage` EN salah label** (mendeskripsikan
   antarmuka Inggris padahal untuk baris Bahasa Indonesia).
4. **Kartu home "Pelafalan ketik / Susun kata" basi** sesudah wiring
   rekam+skor. Fix label "Latihan pelafalan / Dengarkan, rekam,
   dapat skor" (ID/EN).
5. **Sublabel ring skor terpotong** ("Skor pelafalan" tidak muat di
   ring 96px, tumpang tindih). Fix sublabel "/ 100".

## Suite

- Mobile: `npm run typecheck` hijau; `npm test` hijau semua
  (32 suite, termasuk regresi `lessonListenText`/honesty di
  audit46).
- Go: `go vet ./...` bersih; `go test ./...` hijau dengan
  PostgreSQL lokal (`TEST_DATABASE_URL`), termasuk
  `speech_providers_test.go`.

## Batas jujur

- Provider masih fake setia protokol — belum smoke test key
  Azure/Cartesia asli (region, voice id, model di akun nyata).
- Fake mic Chromium, bukan perangkat fisik; Android native
  playback-only + iOS belum terbukti di perangkat (sama seperti
  doc 58).
- Policy text AI-processing masih teks bersama tutor teks
  ("conversation text and writing… transcript stored") — kini
  diterjemahkan, tapi isinya belum spesifik speech; mengubahnya
  berarti versi policy baru di server, di luar scope QA ini.
- Rekaman terlalu pendek (<0,1 dtk) tidak terpicu di Chromium
  (stop tercepat tetap >0,1 dtk audio); jalur itu tercakup unit
  test speech, bukan bukti browser.
