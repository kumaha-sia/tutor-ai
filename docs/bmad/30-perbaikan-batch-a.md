# 30 — Perbaikan batch A QA29 (kritis + tinggi)

24 Des 2026. Batch A = Q29-K1, T1–T6, dan design tinggi DT1–DT3 dari
doc 29. Tidak deploy InstaBox. Bukti browser/API di stack VM
(Postgres 55450, API 18190, web API-mode 18191), screenshot di
`apps/mobile/docs/screenshots/qa29-fix-a/` (20 capture +
`verify-results.json`, skrip `~/workspace/tools/qa29-run/verify-fix-a.mjs`,
hasil akhir **20/20 PASS**, nol pageerror).

Tes regresi ditambah **sebelum** perbaikan dan terbukti gagal dulu
(JS: helper belum ada; Go: `levelSource`/`selfLevel` salah), lalu lulus:

- `apps/mobile/tests/qa29FixA.test.ts` — 12 tes unit helper murni
  (`npm run test:qa29a`, masuk `npm test`).
- `services/api/internal/httpapi/qa29_fix_a_test.go` — 3 tes API
  (welcome copy + levelSource, payload lesson terkunci, draft writing).

Suite hijau: `go test ./...` (dengan `TEST_DATABASE_URL` stack VM),
`npm test` (11+5+9+4+9+12), `tsc --noEmit` strict.

## Per temuan

### Q29-K1 — Start lesson terkunci menjatuhkan app
- Akar: server sudah benar mengirim `locked:true, blocks:[]`, tetapi
  tipe `Lesson` klien membuang field `locked`; overview menawarkan
  Start, player mengasumsikan `blocks` non-kosong →
  `block.vocabularyId` crash; error boundary menampilkan pesan JS
  mentah dan tidak reset saat navigasi.
- Perbaikan: `locked/prerequisiteLessonId` masuk tipe; helper
  `lessonLockView` (flag server + turunan urutan kursus); Course
  Detail menampilkan ikon/badge "Locked — finish … first"; overview
  terkunci tanpa Start (footer "Go to previous lesson", banner kunci,
  seksi blok kosong disembunyikan); player deep-link terkunci/blocks
  kosong menampilkan layar terkunci, tidak crash; error boundary
  tanpa pesan mentah, reset pada hashchange/popstate.
- Tes: unit K1, Go `TestQA29LockedLessonPayload`, Playwright
  course/overview/player (`06/07/08-*.png`).

### Q29-T1 — Copy karangan onboarding & notifikasi
- Akar: kartu notifikasi onboarding hardcoded "6 of 10 minutes
  done"; notifikasi welcome server mengklaim onboarding belum
  selesai; Home menampilkan 4 milestone pertama (500/1.000 XP dst)
  sebagai deretan badge untuk user baru.
- Perbaikan: copy dari target terpilih (`onboardingReminderCopy`,
  "Your daily goal: 20 minutes a day"); welcome server netral
  ("Take your first lesson whenever you are ready"); Achievements
  menampilkan yang earned dulu, belum-earned hanya sebagai "Next:
  … x/y", nol earned = teks jujur.
- Tes: unit T1 ×2, Go welcome, Playwright `02/04/05-*.png`.

### Q29-T2 — Level klaim sendiri C1, misi/tutor A1
- Akar: `estimatedLevel` diisi dari self-estimate tanpa sumbernya;
  tidak ada label provisional; difficulty tutor dari pref default A1;
  misi/word-of-day mengambil lesson/kata pertama; `selfLevel` C2
  tertimpa mapping experience jadi C1.
- Perbaikan: API `levelSource` (`self-estimate|assessment|none`) +
  `selfLevel` di `userJSON`; label "C1 (provisional self-estimate)"
  di Home, Path, Assessment, Progress, Profile, share; plan preview
  provisional; difficulty tutor mengikuti level sampai user memilih
  eksplisit (`difficultyChosen`, whitelist prefs server); misi =
  lesson terdekat level + copy jujur "foundations first; placement
  confirms your level" (katalog API memang baru A1); word-of-day dan
  frasa pronunciation terdekat level; selfLevel eksplisit menang atas
  mapping experience.
- Tes: unit T2 ×3, Go levelSource/selfLevel C2, Playwright
  `01/04/11-*.png` (setup tutor C1 terbukti).

### Q29-T3 — Attempt kedaluwarsa hilang diam-diam; matching buntu
- Akar: draft kedaluwarsa dibuang tanpa notice; kelengkapan matching
  hanya cek string non-kosong (`"x||"` lolos / tanpa petunjuk).
- Perbaikan: restore memeriksa deadline draft → banner "Attempt
  expired … closed without a score … check cooldown", draft
  dibersihkan; submit yang kena deadline → notice yang sama;
  `answerCompleteness` menghitung pasangan matching; Next disabled
  dengan alasan terlihat di footer + petunjuk di kartu
  ("Match all 3 pairs to continue (0/3 matched)").
- Tes: unit T3 ×2, Playwright matching + expired (deadline draft
  dimundurkan lokal lalu reload) `16/17/18-*.png`.

### Q29-T4 — Nama 300 karakter menghancurkan Edit Profile
- Akar: tanpa maxLength/validasi klien; nama header membungkus
  ±25 baris; semua error server ditempel ke field Email.
- Perbaikan: `maxLength=100` + hitungan karakter, validasi
  `profileNameError` (aturan server yang sama) saat mengetik dan
  submit, header nama `numberOfLines=1` ellipsis, error server
  dipetakan per-field via `fieldErrors` + `profileFieldErrors`.
- Tes: unit T4, Playwright isi 300 X → tersimpan 100 (`10-*.png`).

### Q29-T5 — Label "Not sent" hilang lagi
- Akar: satu state global `failedId/failedText/sendError` dibersihkan
  setiap kirim baru; error validasi menimpa error provider; Report
  sekali tap.
- Perbaikan: status/error per pesan (`markMessageFailed/Status`),
  bubble gagal persisten dengan label + alasan + retry per bubble;
  pesan >2000 karakter divalidasi klien (draft dipertahankan, tidak
  jadi bubble, bubble lain tidak tersentuh) + hitungan `x/2000`;
  consent retry memakai pesan gagal pertama; regenerate ditolak
  selama ada pesan gagal; Report membuka dialog konfirmasi + pilihan
  alasan sebelum terkirim.
- Tes: unit T5, Playwright consent-gagal lalu pesan 3000 kata →
  label tetap + error validasi terpisah (`13/14-*.png`).

### Q29-T6 — WritingLesson untuk lesson non-writing
- Akar: rute writing menerima lesson apa pun, prompt jatuh ke
  objective, draft dimuat tanpa cek jenis lesson; server menerima
  draft untuk lesson speaking.
- Perbaikan: `isWritingLesson` (kind/prompt/blok writing); layar
  non-writing = empty state jujur + tombol ke overview, draft tidak
  dimuat; draft kosong (404) = teks kosong, bukan banner error;
  server menolak PUT draft lesson non-writing 422 (tes lama
  bootstrap/waves disesuaikan: lesson di-flip `kind='writing'` dulu).
- Tes: unit T6, Go `TestQA29WritingDraftNonWritingLesson`,
  Playwright `09-*.png`.

### Q29-DT1 — Footer/nav memotong konten
- Akar: padding bawah scroll 30px + overlay fade 34px yang
  melarutkan kartu di tengah fold.
- Perbaikan: `pageBottomPadding(footer, nav)` (≥160 dengan
  footer+nav) di `Page`, overlay fade dihapus; kartu terakhir bisa
  scroll penuh di atas footer/nav.
- Tes: unit DT1, Playwright scroll-ke-bawah Home `19-*.png`.
- Catatan jujur: konten yang terpotong di fold awal adalah sifat
  scroll; yang diperbaiki adalah akhir scroll + fade pemotong.

### Q29-DT2 — Desktop 1440 bukan layout desktop
- Akar: panel marketing yang sama di semua layar + kolom 560px.
- Perbaikan: fase main desktop = rail navigasi kiri (Home/Learn/
  Speak/Progress/Profile + Leri) + kolom konten maks 860px, tanpa
  bottom nav mungil; panel marketing hanya fase auth.
- Bukti: Playwright 1440 `20-desktop-1440-rail.png` (tidak ada
  "Speak English with confidence" di layar main).

### Q29-DT3 — Momen voice tanpa Leri; D3 kosong/chip terpotong
- Akar: `VoiceOrb` abstrak hollow di D4/D6/D9/A9; chip saran D3
  horizontal scroll terpotong kanan.
- Perbaikan: komponen `LeriVoiceHero` (maskot 3D di dalam halo +
  badge mic) menggantikan orb di voice ready/active/processing/
  results, pronunciation, onboarding microphone; chip saran D3
  wrap penuh.
- Bukti: `03/12/14-*.png`.

## Sisa jujur batch ini

- Katalog API tetap 1 kursus A1: misi user C1 tetap lesson A1,
  sekarang dilabeli jujur; konten level tinggi bukan batch ini.
- Word of Day user C1 = kata B1 terdekat yang ada di katalog API.
- Provider AI belum terkonfigurasi di stack VM (consent/503 jujur);
  jalur T5 terbukti lewat consent-gate + validasi, bukan balasan AI.
- Attempt kedaluwarsa dibuktikan dengan deadline draft dimundurkan
  lokal + reload (bukan menunggu 12 menit); jalur submit-deadline
  server sudah ada dan kini menampilkan notice yang sama.
- Screenshot biner lokal di `qa29-fix-a/` ikut commit batch ini;
  screenshot QA lama tetap untracked seperti sebelumnya.
