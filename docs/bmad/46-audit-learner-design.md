# 46 — Audit BMad learner + design (read-only)

Tanggal: 26 Des 2026. HEAD `a58d9d2` (kurikulum A1–C1 baru, doc 43–45).
Area: layar learner `apps/mobile` (Welcome → semua fitur), integrasi
kurikulum baru di katalog/lesson/vocab/assessment/pronunciation, dan
design vs standar Juragan. **Audit read-only: tidak ada kode diubah,
tidak ada deploy, tidak ada commit.** Laporan ini satu-satunya file
yang ditulis.

## Metode & bukti jalan

- Baca kode semua layar: `App.tsx`, `src/screens/{onboarding,auth,
  homeLearn,tutor,assessment,subscription,progressProfile}.tsx`,
  `src/components/{ui,BottomNav}.tsx`, `src/state/AppContext.tsx`,
  `src/data/{api,httpClient,httpRepository,config}.ts`,
  `src/domain/format.ts`, `src/navigation/*`, `src/theme/*`.
- Silang endpoint klien vs rute server
  (`services/api/internal/httpapi/server.go`): **semua endpoint yang
  dipanggil klien ada di server**; tidak ditemukan endpoint learner
  yang tak terhubung. `apiList` mengikuti `nextCursor` (limit 100 ×
  maks 20 halaman) sehingga 300 vocab / 100 pronunciation / 60 lesson
  tidak terpotong pagination.
- Silang payload kurikulum: `content/curriculum/{a1..c1}.json` +
  importer `services/api/internal/curriculum/import.go` vs yang
  dirender layar.
- `npx tsc --noEmit` hijau. `npm test` (semua suite pf01–pf15, qa*,
  theme, curr) hijau.
- Export web demo lokal (`EXPO_PUBLIC_DEMO_MODE=1`, output ke `/tmp`,
  bukan repo) + screenshot headless 390×844 light/dark untuk Welcome,
  Home, LearningPath, CourseCatalog, LessonContent, AssessmentCenter,
  Pronunciation. Catatan jujur: screenshot demo memakai seed demo,
  **bukan** kurikulum A1–C1 hasil impor; temuan kurikulum di bawah
  dari telusur kode + importer, bukan dari screenshot.

## Ringkasan jumlah temuan

| Severity | Jumlah |
|---|---|
| Critical | 0 |
| High | 6 |
| Medium | 16 |
| Low | 10 |
| **Total** | **32** |

Tidak ada temuan critical: tidak ada crash/jalan buntu total di alur
utama, tidak ada data palsu yang disajikan sebagai data server di mode
API, dan gerbang kejujuran lama (checkout, voice, consent, XP server)
masih utuh. Masalah terbesar justru **integrasi kurikulum baru yang
belum menyatu dengan pengalaman learner**: kontennya ada dan
terjangkau, tapi path, label level, praktik per skill, dan copy
katalog masih berperilaku seperti era seed satu course.

## Standar Juragan — yang sudah sesuai (terverifikasi)

- **Playful premium violet–coral**: token `src/theme/tokens.ts`
  (ivory `#FFF8F0`, violet `#7C3AED`, coral, peach, lavender, radius
  besar, shadow berlapis), gradien hero indigo→violet→coral.
  Screenshot Welcome/Home mengonfirmasi: tidak flat, tidak sempit.
- **3D Leri asli**: cutout WebP bundel (`assets/illustrations/leri-*
  -cutout.webp`) dipakai konsisten di Welcome, Home, path, voice,
  vocab; bukan vektor flat.
- **Light default**: `DEFAULT_THEME_MODE = 'light'`
  (`src/theme/tokens.ts:10`), pilihan manual dark/system dihormati
  dan tersimpan ke server.
- **Bottom nav orb tanpa label Speak**: `src/components/BottomNav.tsx`
  — orb mic terangkat di tengah, tanpa teks di bawahnya; label hanya
  untuk aksesibilitas. Badge streak/notifikasi berikon, tidak ambigu.
- **No label "Current" di Learning Path**: node aktif ditandai ukuran/
  halo/bounce + accessibility "you are here", tanpa teks Current.
- Path bisa scroll dan node bernapas (canvas mengikuti jumlah node),
  animasi menghormati reduced-motion, target sentuh Chip/ChoiceRow
  ≥44dp, textScale diterapkan global.

---

## High

### H1. Learning Path hanya course pertama, 8 dari 12 lesson, buta level

Journey animasi mengambil `(courses.data ?? [])[0]` lalu
`.slice(0, 8)` (`apps/mobile/src/screens/homeLearn.tsx:318-321`).
Dengan kurikulum baru itu berarti selalu A1 lesson 1–8, untuk learner
level berapa pun; lesson 9–12 tidak pernah muncul di journey, dan
pill di ujung trail bertuliskan "Finish line — Complete every lesson
in this course" (`homeLearn.tsx:572-573`) padahal 4 lesson lagi belum
ditampilkan. "Up Next" dan `currentLesson` adalah lesson belum
selesai pertama secara global (`homeLearn.tsx:289-290`), jadi learner
B2 yang belum menyentuh A1 diarahkan balik ke A1 lesson 1. Di bawah
journey, seksi "All lessons" mendaftar seluruh 60 lesson sekaligus
(duplikasi journey + scroll sangat panjang). Ini regresi pengalaman
paling terasa dari kurikulum 5 course: path tidak lagi mewakili
perjalanan A1→C1 learner.

Rekomendasi: journey mengikuti course sesuai estimated level (atau
course dari `inProgressLessonId`), tampilkan 12 lesson course itu
(atau jendela di sekitar posisi learner dengan penanda modul), pill
akhir menyebut level berikutnya yang nyata, dan "All lessons"
diciutkan per course/modul (accordion) atau dihapus karena katalog
sudah ada.

### H2. Hasil assessment `level-*` menampilkan estimasi level yang salah

Server menghitung `estimated := levelForScore(scorePercent)` untuk
semua tipe (`services/api/internal/httpapi/assessment_independent.go:839`,
pemetaan generik di `:633`), termasuk bank `level-a1..c1`. Skor 100%
di **A1 Final Assessment menghasilkan `estimatedLevel: "C1"`**, dan
layar hasil menampilkannya sebagai hero "Level C1 · 100/100"
(`apps/mobile/src/screens/assessment.tsx:801`), Past results
"Estimated level C1" (`assessment.tsx:222`), dan Answer review
"estimated C1" (`assessment.tsx:898`) — sementara teks di bawahnya
sendiri bilang practice check tidak mengubah estimated level
(`assessment.tsx:826`). Sebaliknya 50% di assessment C1 terbaca
"Level A2". Ditambah `scoringNote` selalu "Open answers are
rubric-scored…" (`assessment_independent.go:866`) padahal bank level
100% MCQ, tidak ada open answer.

Rekomendasi: untuk tipe `level-*`, hasil dinyatakan sebagai
lulus/belum per level itu (mis. "A1 assessment: 92/100 — A1
tercapai"), bukan estimasi CEFR generik; `estimatedLevel` hanya untuk
placement/periodic-review. `scoringNote` hanya bila ada soal terbuka.

### H3. Lesson impor per kind tidak memberi praktik sesuai skill-nya

Importer membuat setiap lesson menjadi tepat 1 blok `explanation`
(atau `writing`) + 5 blok soal MCQ, `vocabulary_ids='[]'`, tanpa
transcript/article/audio (`services/api/internal/curriculum/import.go:262-271,249`).
Akibatnya di learner:

- **Listening** (9 lesson): tidak ada audio dan tidak ada transcript,
  jadi `SamplePlayer` tidak pernah render; learner membaca teks lalu
  menjawab MCQ — dilabeli Listening di badge, skill, dan progress.
- **Speaking** (15 lesson): tidak ada blok speaking; tidak ada
  praktik bicara/ketik sama sekali di dalam lesson speaking.
- **Vocabulary** (7 lesson): tidak ada blok vocab dan
  `vocabularyIds` kosong, jadi Vocabulary preview di overview tidak
  pernah muncul untuk lesson impor.
- **Reading**: tidak ada `article`, jadi pemutar reading hanya
  menampilkan blok penjelasan biasa (tanpa A−/A+ dan chip kata).
- **Writing**: 5 soal MCQ lesson ada di DB dan terdaftar di overview
  ("Check your understanding"), tapi layar Writing tidak pernah
  menampilkannya dan penyelesaian tidak memerlukannya — soal yatim.

Label skill di katalog/path/progress dengan demikian menjanjikan
praktik yang tidak terjadi, dan skor skill listening/speaking dari
lesson ini sebenarnya skor membaca+MCQ.

Rekomendasi: importer/authoring menambah blok sesuai kind (dialogue/
transcript untuk listening — minimal jujur "transcript practice"
sampai audio/TTS ada; speaking block yang terhubung tutor/voice;
vocabulary block dari vocab level; article untuk reading), atau
turunkan label kind menjadi jujur. Writing: tampilkan soal sebagai
cek pemahaman sebelum/sesudah editor, atau jangan buat soalnya.

### H4. Dark mode: opsi jawaban lesson & passage assessment tidak terbaca

`QuestionBlock` memakai latar terang hardcoded untuk semua opsi
(`#FFF8F0`/`#EDE9FE`/`#DFF7EC`/`#FFE4DE`,
`apps/mobile/src/screens/homeLearn.tsx:968`) sedangkan teksnya
`AppText` default = `textPrimary` tema, yang di dark mode nyaris
putih (`#F7F3FF`). Hasilnya teks putih di atas krem — praktis tidak
terbaca di setiap soal lesson mode gelap. Pola sama di passage
assessment: latar `#F1EBFF` hardcoded
(`apps/mobile/src/screens/assessment.tsx:599`) dengan teks tema.
Screenshot dark demo mengonfirmasi tema gelap dipakai luas; dua
permukaan ini tertinggal.

Rekomendasi: pakai token tema (`surfaceSubtle`, `successSoft`,
`dangerSoft`, `primarySoft`) yang sudah ada versi dark-nya, atau
tetapkan warna teks eksplisit gelap di permukaan terang itu. Tambah
tes/screenshot dark untuk layar soal.

### H5. Copy katalog course hasil impor: duplikat, prasyarat palsu, filter mati

Importer mengisi `outcome=''`, `topics='[]'`, `icon='book-outline'`,
`prerequisites=''` untuk semua course
(`services/api/internal/curriculum/import.go:222-230`). Klien
menambalnya dengan `outcome = description`
(`apps/mobile/src/domain/format.ts:973`), sehingga kartu katalog
menampilkan deskripsi yang sama dua kali (caption outcome + body
description, `homeLearn.tsx:777-784`) dan detail course mengulanginya
lagi (subtitle header + subtitle hero, `homeLearn.tsx:786-789`).
Prasyarat menjadi "No prerequisites — start at the first lesson"
(`format.ts:976`) untuk **semua** level termasuk C1. Topics kosong
membuat chip filter topik hilang total di katalog kurikulum baru,
ikon semua course identik, dan filter skill tidak menyaring apa pun
karena kelima course memuat 6 skill yang sama. Katalog terlihat
seperti 5 kartu kembar berdiferensiasi hanya judul/level.

Rekomendasi: authoring/importer mengisi outcome singkat, topics,
icon per level, dan prasyarat nyata ("Selesaikan B1 atau placement
setara"); klien tidak menampilkan outcome bila sama dengan
description. Filter skill/topik disembunyikan bila tidak membedakan.

### H6. Detail vocab: arti Indonesia ditampilkan, lalu disuruh menebak arti itu

Vocab impor tidak punya definisi Inggris; klien menampilkan
`translationId` sebagai definisi utama
(`apps/mobile/src/data/httpRepository.ts:48`,
`format.ts:982-986`). Di layar yang sama, kartu "Bahasa Indonesia"
berkata "Try to guess the meaning first, then check"
(`homeLearn.tsx:1455`) dan menyembunyikan arti yang **sudah terbaca
di kartu atas**. Alur tebak→ungkap rusak untuk seluruh 300 kata baru.
Selain itu `related=[]` untuk semua vocab impor, sehingga seksi
"Related words" (`homeLearn.tsx:1460`) selalu tampil kosong (header
+ wadah chip kosong).

Rekomendasi: bila definisi = terjemahan, tampilkan satu kali dengan
label jujur "Arti (Bahasa Indonesia)" dan hapus kartu tebak; atau
authoring menambah definisi Inggris sederhana. Sembunyikan seksi
Related bila kosong (atau isi dari kata selevel).

---

## Medium

### M1. Pronunciation dari course tidak terikat level; skor ketik dilabeli "clarity"

Tombol "Pronunciation practice" di detail course menavigasi tanpa
parameter level (`homeLearn.tsx:796-798`); layar pronunciation
mengurutkan **seluruh** frasa (100 impor + sisa seed) berdasarkan
jarak level estimasi lalu "Phrase 1 of 100+" yang harus dilewati
semua untuk Finish (`apps/mobile/src/screens/tutor.tsx:1833-1885`).
Learner B2 yang membuka dari course B2 tetap mendapat campuran
level. Latihannya mengetik ulang frasa yang terlihat, lalu hasilnya
dilabeli skor "clarity"/"Intelligibility" dengan CircularProgress
(`tutor.tsx:1905-1915`), bertentangan dengan banner jujurnya sendiri
bahwa ini bukan skor pronunciation. Urutan kata juga tidak dinilai
(hanya kehadiran kata).

Rekomendasi: teruskan level course sebagai filter/set 20 frasa;
label hasil "Word match", bukan clarity/intelligibility.

### M2. Kontrol kosmetik: topik, subtitles, audio speed, sebagian notifikasi

- Preferred topics (onboarding + Learning preferences, subtitle
  "Applied to your path and tutor immediately",
  `progressProfile.tsx:541`) tidak pernah dibaca path/tutor/katalog.
- Switch "Subtitles" (`progressProfile.tsx:681`) dan pilihan
  "Audio playback speed" (`progressProfile.tsx:690-696`) tidak
  dikonsumsi komponen mana pun (tidak ada pemutar audio lesson;
  captions yang nyata adalah switch terpisah).
- Toggle notifikasi "Lesson recommendations" dan "Subscription
  notices" tersimpan tapi server hanya memeriksa `reminders` saat
  membuat notifikasi inbox.

Rekomendasi: sambungkan atau hapus/labeli jujur "tersimpan, belum
berpengaruh". Standar Juragan: tidak ada kontrol kosmetik.

### M3. VerifyEmail setelah refresh = jalan buntu

Sesi menunggu verifikasi disimpan di variabel modul `pendingSession`
(`apps/mobile/src/screens/auth.tsx:20,292-297`). Refresh di layar
VerifyEmail menghilangkannya; verifikasi kode yang benar pun berakhir
"Your session is no longer available". Lebih buruk, access token
hanya di memori dan `apiRequest` tidak me-refresh untuk path
`/auth/*`, jadi verify/resend setelah refresh gagal 401 meski refresh
token tersimpan.

Rekomendasi: pulihkan sesi via `authApi.restore()` di layar ini, atau
izinkan refresh-retry untuk verify/resend.

### M4. Forgot password selalu mengaku email belum disetup

Banner "Email delivery is not set up yet" dirender tanpa syarat di
mode API (`auth.tsx:418,437`), sebelum request apa pun. Begitu SMTP
dikonfigurasi, copy ini menjadi palsu dan bertentangan dengan banner
"Check your inbox" sesudah submit.

Rekomendasi: tampilkan hanya setelah server menjawab
`EMAIL_NOT_CONFIGURED` (jalur itu sudah ada).

### M5. Kegagalan consent ditelan; retry AI berjalan tanpa consent

`setAiProcessingConsent` menangkap error sendiri dan tidak pernah
throw (`apps/mobile/src/state/AppContext.tsx:906-924`). Pemanggil
"agree and retry" di writing (`homeLearn.tsx:1561`) dan text tutor
(`tutor.tsx:396`) mengira consent tersimpan, mematikan banner, lalu
mengulang request yang gagal consent lagi — error pertama hilang,
learner melihat kegagalan kedua tanpa konteks.

Rekomendasi: kembalikan boolean/throw agar retry hanya jalan bila
consent benar-benar tersimpan.

### M6. Session & security: toast sukses palsu dan "unlock" kosmetik

Revoke device: `revokeDevice` menelan error dan toast error, lalu
pemanggil tetap menampilkan "Device session revoked"
(`auth.tsx:665`) — dua toast bertentangan. "Confirm identity"
membuang reauth token dan hanya menampilkan "Sensitive actions are
unlocked for this session" (`auth.tsx:676`) padahal tidak ada yang
terbuka; teksnya juga menjanjikan "Changing email" yang tidak ada
fiturnya (`auth.tsx:675`).

Rekomendasi: propagasikan hasil revoke; hapus klaim unlock/change
email atau sambungkan reauth ke aksi sensitif nyata.

### M7. Copy plan basi terhadap kurikulum; tombol Choose menuju checkout mati

Seed plan menyebut Free = "Core A1 lessons"/"Core courses" dan
Premium = "All courses" (`services/api/migrations/0009_privacy_subscription.sql:14-21`),
padahal kelima course A1–C1 `pro_only=false` — Free sudah mendapat
semua course, dan tidak ada gating course yang membedakan Premium.
Tombol "Choose Premium…" tetap mengantar ke layar checkout yang
jujur bilang belum tersedia; alurnya benar secara kejujuran tapi
copy benefit-nya menjanjikan perbedaan yang tidak ditegakkan.

Rekomendasi: selaraskan benefit dengan yang ditegakkan (voice/text/
writing limits + tutor modes), atau tegakkan gating course sesuai
keputusan produk.

### M8. Menit belajar dikreditkan sebesar estimasi, bukan waktu nyata

Penyelesaian lesson mengirim `durationSeconds = durationMinutes × 60`
(`AppContext.tsx:710`), apa pun waktu sebenarnya. Lesson "12 menit"
yang selesai 2 menit tetap mengisi daily goal/streak 12 menit, dan
angka progress mingguan mewarisi inflasi ini.

Rekomendasi: ukur waktu aktif di player (dengan cap wajar), atau
labeli metriknya "estimated minutes" di semua permukaan progress.

### M9. "Next lesson" melompat ke lesson belum selesai pertama secara global

Sesudah menyelesaikan lesson B2, kartu/button Next di LessonComplete
menunjuk lesson belum selesai pertama dari seluruh katalog (biasanya
A1) (`homeLearn.tsx:1665`), bukan lesson berikutnya di course yang
sama. Pola sama di Up Next path (H1) dan Continue learning hasil
assessment yang hanya tahu `inProgressLessonId` atau tab Learn
(`assessment.tsx:790`).

Rekomendasi: satu helper "next lesson" sadar course+level dipakai
Home, Path, Complete, dan hasil assessment.

### M10. Filter katalog: sebagian mati, sebagian menyesatkan

Chip topik hanya 4 pertama (`homeLearn.tsx:706`) sehingga topik lain
tidak bisa difilter (di kurikulum baru topik kosong sama sekali, H5).
Sort "Recommended" adalah urutan server A1→C1 tanpa kaitan level
learner (`homeLearn.tsx:675-677`). Bila `listLessons` gagal, error
tidak ditampilkan dan semua course berbadge "0 min"
(`homeLearn.tsx:668-669,735`).

Rekomendasi: recommended = jarak level; tampilkan error lessons;
chip topik lengkap atau tidak sama sekali.

### M11. Detail course: modul tak terlihat, dinding 60 chip, hitungan kata A1 tercemar

Struktur 4 modul per course tidak pernah ditampilkan — 12 lesson
datar tanpa pengelompokan modul (`homeLearn.tsx:800-823`). Di
bawahnya 60 chip kata sekaligus tanpa pencarian/pengelompokan
(`homeLearn.tsx:824-836`), dan untuk A1 hitungannya bisa >60 karena
vocab seed lama selevel ikut terhitung sebagai "Words in this
course" padahal bukan bagian course (diakui doc 44 sebagai batas
jujur admin, tapi di learner terbaca sebagai isi course).

Rekomendasi: kelompokkan lesson per modul dengan judul modul; vocab
per modul/lesson atau daftar yang bisa dicari; label "Words at this
level" bila memang per level.

### M12. Home: misi dan rekomendasi duplikat, label Quick Practice meleset

Hero "Today's Mission" dan kartu "Recommended next" menampilkan
lesson yang sama persis (`homeLearn.tsx:133-145,196-208`). Quick
Practice "AI Chat — Speak freely" membuka tab tutor (voice), dan
"Shadowing — Listen & repeat" membuka pronunciation ketik tanpa audio
model — label menjanjikan aktivitas yang tidak terjadi. "Skills to
grow" untuk user baru menampilkan 3 skill skor 0 urutan tetap
seolah-olah terdiagnosis (`homeLearn.tsx:44,213-216`).

Rekomendasi: rekomendasi = aktivitas berbeda (assessment/vocab/voice);
label sesuai tujuan; keadaan nol skill dinyatakan sebagai belum ada
data.

### M13. Pilihan onboarding yang tidak berpengaruh

Goals/interests diklaim "practice can match your interests"
(`onboarding.tsx:196`) tapi tidak dipakai rekomendasi/tutor (M2).
Pilihan "Use text-only learning" di langkah mikrofon hanya tersimpan;
voice tetap bisa dimulai tanpa pengingat pilihan itu
(`onboarding.tsx:341-372`, tidak ada pembaca `microphoneChoice` di
layar voice). Plan preview menjanjikan "Start with your first lesson,
then a short Free Talk" tanpa tindak lanjut terprogram sesudah akun
dibuat.

Rekomendasi: pakai pilihan itu (rekomendasi topik, gerbang voice
dengan opsi ubah) atau lunakkan copy-nya.

### M14. Copy assessment generik yang salah untuk tipe tertentu

- "Lesson quiz — Review questions from your recent lessons" padahal
  soal statis seed, bukan dari lesson learner
  (`services/api/migrations/0008_assessments.sql:76`).
- "Skill check — a short check of one skill area" padahal grammar +
  vocabulary.
- Aturan instruksi selalu menyebut listening transcript dan
  spoken/written rubric (`assessment.tsx:339`) termasuk untuk bank
  level yang murni MCQ; subtitle "Read this before the timer starts"
  tampil juga untuk tipe untimed (`assessment.tsx:322`).
- Banner cooldown meng-hardcode "14-day" (`assessment.tsx:344`)
  padahal periodic-review 30 hari dan tipe level tanpa cooldown.

Rekomendasi: copy per tipe dari data server (timed, cooldown,
komposisi soal), bukan teks generik.

### M15. Speaking block & writing lesson: konteks asal-asalan

SpeakingBlock (lesson seed) mengambil skenario pertama dari daftar
apa pun itu (`homeLearn.tsx:995-1001`) sehingga feedback tutor
berkonteks skenario acak dan mengonsumsi kuota text tutor tanpa
disebut. Writing lesson memakai seluruh body ±600 karakter sebagai
"prompt" (`homeLearn.tsx:1550`), dan submit lulus dengan 10 kata apa
pun termasuk gibberish, tanpa kaitan ke soal lesson (H3).

Rekomendasi: skenario/prompt khusus lesson dari authoring; sebut
kuota; gerbang kualitas minimal writing yang jujur.

### M16. Toast sukses sebelum server mengonfirmasi (report & bookmark)

Report lesson/tutor langsung menampilkan "Thanks for reporting"/
"Response reported" sementara request-nya fire-and-forget yang bisa
gagal (`homeLearn.tsx:1178`, `tutor.tsx:580-590`; pesan pembuka tutor
bahkan dilaporkan dengan id lokal yang tidak ada di server).
Bookmark di overview toast "Lesson bookmarked" sebelum konfirmasi,
lalu bisa dibatalkan diam-diam oleh rollback + toast error
(`homeLearn.tsx:887`, `AppContext.tsx:807-822`). Pola benar sudah ada
di save vocab (toast sesudah konfirmasi) — samakan.

---

## Low

- **L1. Desktop web**: rail kiri berlabel "Speak" (aturan tanpa label
  hanya untuk orb mobile, tapi inkonsisten) dan rail tetap tampil di
  rute immersive (VoiceActive/AssessmentQuestion) yang di mobile
  menyembunyikan tab bar (`App.tsx:501-545`).
- **L2. Kepadatan**: katalog menumpuk hero + search + 2 baris chip +
  segmented sebelum course pertama; Progress mengulang streak/
  milestones/sessions dan radar + skill bars untuk data sama;
  path "All lessons" 60 node (H1). Playful tapi mulai sempit secara
  informasi.
- **L3. Emoji sebagai UI** di beberapa permukaan (👋 Home, 🎉
  LessonComplete/Premium, ❤️ path) di tengah sistem ikon Ionicons.
- **L4. Opsi jam reminder tidak konsisten**: onboarding menawarkan
  21:00 (`onboarding.tsx:315`), settings 20:30
  (`progressProfile.tsx:749`) — pilihan 21:00 tampil tanpa chip
  terpilih di settings.
- **L5. Setup tutor**: pilihan voice Warm/Calm/Energetic hanya
  persona prompt, suara TTS sama; durasi sesi tidak berpengaruh di
  text chat. Labeli sebagai persona.
- **L6. Recent conversations**: kartu voice tanpa scenarioId tidak
  bisa diketuk (onPress undefined, `tutor.tsx:107-118`); membuka
  percakapan ended menampilkan banner summary yang bisa kosong dan
  XP 0 seolah hasil akhir.
- **L7. Perayaan tanpa syarat**: Confetti + "Well done!" di hasil
  assessment berapa pun skornya, termasuk 0%; label tipe mentah
  "Level a1" di Past results/hero.
- **L8. LessonComplete** menampilkan XP klaim dari route selama
  lesson masih loading sebelum verifikasi trusted selesai; step
  tersimpan di luar jumlah blok (sesudah re-impor kurikulum) membuat
  "Step N of M" bisa N>M.
- **L9. Bahasa**: UI Indonesia hanya tab/greeting (diakui di
  settings), tapi header `Accept-Language` selalu `id`
  (`httpClient.ts:117`) apa pun pilihan bahasa aplikasi.
- **L10. Demo vs kurikulum nyata**: seed demo (course Everyday/Work/
  Travel, path B1→B2) tidak lagi mencerminkan katalog A1–C1, sehingga
  screenshot/design review demo bisa menyembunyikan masalah H1/H5;
  komentar basi "provider starts at system" (`App.tsx:266`) dan
  sejenisnya. Daftar device kosong juga tetap menawarkan "Sign out
  all other devices" (`auth.tsx:669-672`), dan badge posisi vocab
  "x / 300" + "New word" tidak bermakna belajar.

## Urutan perbaikan yang disarankan

1. H2 + H4 (copy/level salah dan dark tak terbaca — murah, dampak
   kepercayaan besar).
2. H1 + M9 (path & next-lesson sadar course/level — inti integrasi
   kurikulum).
3. H5 + H6 + M11 (copy katalog/vocab dari authoring, bukan tambalan
   klien).
4. H3 (blok praktik per kind; minimal label jujur dulu).
5. M1–M3, M5, M6, M16 (kontrol kosmetik & toast palsu — standar
   "tidak ada stub/kosmetik" Juragan).
6. Sisanya medium/low sebagai batch polish.

## Batas audit

- Tidak menjalankan backend + DB kurikulum impor untuk klik-through
  API mode; alur API ditelusur dari kode klien + importer + rute
  server. Screenshot hanya demo seed lokal.
- Voice live, audio native Android, dan pembayaran tidak diuji
  perangkat; yang diaudit copy/gerbang layarnya.
- Admin dashboard di luar area audit ini.
