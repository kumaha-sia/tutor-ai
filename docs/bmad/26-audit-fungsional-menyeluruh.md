# 26 — Audit fungsional menyeluruh LERIVO web (BMad QA)

Tanggal: 24 Desember 2026, ±15:02–15:50 WIB. Arahan Juragan: masih
banyak bug/issue — audit saja, jangan ubah kode. **Tidak ada kode
diubah, tidak commit/push.** Laporan ini + screenshot bukti
(`docs/bmad/screenshots-qa-26/`, 39 PNG, biner lokal) adalah satu-
satunya keluaran.

## Metode & batas jujur

- Target: web publik
  `https://18081-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech`,
  backend `https://18080-agqxm4k3iv3m3anz3jm76ktf4u.instabox.tech/v1`.
- Chromium headless di VM tidak bisa tunnel ke URL publik
  (`ERR_TUNNEL_CONNECTION_FAILED`, sama seperti doc 24). Audit
  dijalankan dari `apps/mobile/dist-web` lokal yang **identik**
  dengan deploy: index publik dan lokal sama-sama memuat
  `AppEntry-037997081f4d172a1d1387a75cea64bc.js`. Semua panggilan
  API diteruskan apa adanya ke backend InstaBox asli (route
  interception Playwright → fetch Node), jadi data, error, dan
  state yang diaudit adalah produksi pengujian yang sebenarnya.
  Yang tidak terbukti dari metode ini: perilaku persis browser
  Juragan di URL publik (CSP/header publik dicek via curl: CSP
  ketat, `Permissions-Policy: microphone=(self)`, HSTS, noindex —
  sehat), dan WebSocket voice (sesi tidak pernah terbentuk, 503
  duluan).
- Viewport utama 390×844, timezone `Asia/Jakarta`, mikrofon palsu
  Chromium. Akun tes baru: A (onboarding terputus refresh),
  B (onboarding utuh, dipakai mayoritas alur), C (logout/hapus).
  Console error, network 4xx/5xx, dan state server (API) dicatat
  di tiap alur. Akun tes tertinggal di DB InstaBox (C sudah
  dihapus lewat alur hapus akun; A/B masih ada).
- Alur yang ditelusuri: onboarding 7 langkah, register (kosong/
  invalid/mismatch/duplikat/double-submit), login (salah/unknown/
  kosong/Enter), forgot/reset kode salah, home, learning path,
  katalog search/filter/saved, course detail, lesson terkunci,
  lesson gagal 0% + lulus 100% + refresh di tengah, vocabulary
  save/translation/listen, tutor home/pro-mode/setup, tutor teks
  consent→503→retry/report/regenerate/end, voice consent→503,
  pronunciation ketik, roleplay setup, writing deep-link
  draft/feedback/submit, assessment placement penuh (pause,
  refresh, matching, submit, hasil, cooldown), progress/history/
  milestones/skill, profil/edit/prefs/appearance dark/language,
  notifications inbox+settings, subscription/plans/checkout/
  cancel free/usage/restore, privacy consent/export 2×, session
  security, help FAQ search/support/legal, sign out, hapus akun,
  deep link invalid/palsu, back/forward, token rusak, offline
  cold+login, API lambat 4 detik, desktop 1440, probe API
  (IDOR antar-akun, validasi, JSON rusak).

## Ringkasan temuan

**29 temuan: 2 Kritis, 5 Tinggi, 12 Sedang, 10 Rendah.**
Dua yang terburuk merusak integritas progres belajar itu sendiri
(K1, K2) — bukan sekadar tampilan. Di bawahnya, tiga alur inti
produk (voice, tutor teks, writing feedback) semuanya buntu di
503 provider belum dikonfigurasi (T3, blocker yang sudah dikenal
dari doc 23/24 tapi tetap yang paling terasa oleh pengguna), dan
dua alur panjang (onboarding, assessment) kehilangan state hanya
karena refresh (T1, T2).

Yang **sudah benar** dan terbukti ulang: validasi register/login
jujur tanpa enumerasi email, duplikat ditolak 409, lesson gagal
0% tanpa XP + penjelasan per soal, lulus 100% +20 XP, consent
AI/recording diminta sebelum kirim, 503 voice/teks/writing jujur
tanpa kuota terpotong dan tanpa balasan karangan, assessment
autosave + timer server + cooldown 14 hari, IDOR antar-akun 404,
validasi API ketat (preferensi/onboarding/durasi), export
password-gated + sekali unduh, hapus akun nyata (login sesudahnya
gagal), dark mode persisten, katalog search/filter, FAQ/support
terkirim. Console bersih kecuali error network yang memang
diharapkan (401/403/409/429/503 tampil juga sebagai console
error — lihat R9).

---

## Kritis

### K1. Lesson "locked" bisa dibuka dan diselesaikan lewat course detail / deep link

Learning Path menandai lesson 2–6 `Locked — tap to see how to
unlock`, tapi Course Detail menampilkan semua lesson dengan ikon
play tanpa status kunci, dan mengetuk lesson ke-6 "Food and
drink" langsung membuka overview → Start lesson → player, server
menerima `POST /me/lessons/l-a1-food/start` 200. Deep link
`#/main/learn/LessonOverview?lessonId=…` sama. Sesudahnya state
path tidak konsisten: Food berstatus "Resume where you left off"
sementara Numbers/My family/Daily routine tetap Locked dan
Introducing yourself Available. Kunci hanya kosmetik di satu
layar; prasyarat tidak ditegakkan klien maupun server.
Bukti: `20-course-detail.png`, `21-locked-bypass.png`,
`22-locked-started.png`, `15-learn-path.png`.

### K2. Submit lesson berulang menggelembungkan menit, sesi, dan history tanpa batas

Sesudah gagal, banner "Not passed yet — 0%" muncul **di atas**
player yang masih hidup: tombol `Finish lesson` di footer tetap
aktif dan setiap ketukan mengirim `POST …/complete` baru. Tiap
submit — lulus atau gagal, berapa pun waktu nyatanya — dikreditkan
durasi penuh lesson (5 menit) + 1 sesi + 1 baris history. Hasil
terukur di akun B: 21 submit → `minutesToday: 105`,
`sessionsThisWeek: 21→22`, history 22 baris (20× "Lesson — Saying
hello 0/100"), daily goal "105/20 minutes today", average score
4. XP tidak dobel (benar), tapi menit/streak/goal — metrik utama
gamifikasi — bisa difarming dari satu tombol dan sudah tercemar
oleh pemakaian normal yang menekan Finish dua kali.
Bukti: `32-lesson-fail.png` (Finish tetap aktif di bawah banner),
`33-lesson-pass.png` ("Daily goal: 105/20"), `90-history.png`,
`53-progress.png` (22 sessions, average score 4).

## Tinggi

### T1. Refresh di tengah assessment: attempt hilang dari UI, timer server terus jalan

Di soal 4/10, refresh → layar "No assessment in progress"
(`58-assess-refresh.png`) padahal jawaban ter-autosave di server
dan deadline 12 menit terus berjalan. Tidak ada jalan resume dari
UI; satu-satunya jalan adalah mulai lagi dari instruksi, yang
memakai attempt yang sama dengan deadline lama (timer terlihat
menyusut 11:57 → 4:07 antar percobaan audit) tetapi UI menghitung
"0 of 10 answered" dan jawaban lama tidak ditampilkan. Pengguna
yang tidak sengaja refresh/kehilangan koneksi kehilangan
placement-nya secara efektif, dan cooldown 14 hari tetap mengikat
sesudah submit. Pause sendiri jujur ("pausing does not stop the
server deadline", `57-assess-pause.png`).

### T2. Refresh di tengah onboarding/register: semua jawaban hilang diam-diam

Jawaban onboarding hanya di memori sampai register selesai. Akun A
menyelesaikan 7 langkah (preview: level A2, 10 min, 2 goals,
notif/mikrofon dipilih), lalu halaman CreateAccount dimuat ulang
sebelum submit → register berhasil tetapi server mencatat
`goals: []`, `experience: ""`, `completed: false`,
`notificationsChoice/microphoneChoice: null`, level **Pre-A1**,
daily goal default. Tidak ada peringatan, tidak ada ajakan
melengkapi onboarding sesudahnya (notifikasi welcome bilang
"Finish onboarding" tapi tidak ada pintu masuknya di Home).
Alur utuh tanpa refresh bekerja benar (akun B: B1, 20 min,
tersimpan persis), jadi ini murni kerapuhan state.
Bukti: `06-onb-plan.png` vs `13-after-register.png`.

### T3. Tiga fitur AI inti buntu 503 (blocker dikenal, dampak terbesar)

Voice (`POST /voice/sessions` 503), tutor teks (503 sesudah
consent), writing feedback (503) — semuanya jujur, kuota tidak
terpotong, draft/pesan dipertahankan. Tapi bagi pengguna ini
adalah produknya: "AI English Speaking Companion" yang tidak bisa
diajak bicara sama sekali sampai key Gemini dimasukkan admin di
InstaBox. Copy di sekitarnya tetap menjanjikan sesi live (R3).
Bukti: `40-text-after-agree.png`, `45-voice-503.png`,
`52-writing-feedback.png`.

### T4. Email verifikasi & reset password tidak punya jalur pengguna

Forgot password jujur ("Email delivery is not set up yet… ask the
operator", `28-forgot-submitted.png`) dan kode salah ditolak
benar, tapi pengguna nyata yang lupa password tidak punya jalan
masuk kembali selain menghubungi operator di luar aplikasi.
Register juga tanpa verifikasi (`emailVerified: false`,
`verificationRequired: false`) — akun siap pakai, tapi tidak ada
bukti kepemilikan email untuk pemulihan. Blocker dikenal
(doc 23), tetap Tinggi karena mengunci akun secara permanen.

### T5. Konten belajar jauh di bawah janji layar

Seluruh katalog = 1 kursus A1, 6 lesson, dan **semuanya 5 soal
MCQ** — termasuk lesson berlabel Speaking. Writing lesson tidak
bisa dicapai dari UI mana pun (hanya deep link; prompt-nya cuma
objective lesson grammar, `50-writing.png`), pronunciation adalah
ketik-ulang frasa (bukan suara), vocabulary "Word of the Day"
selalu `although` (level B1) untuk semua pengguna termasuk
Pre-A1, dan pengguna B1 tetap diberi misi A1 "Saying hello"
karena tidak ada konten lain. Layar-layarnya rapi dan jujur soal
audio yang belum ada, tapi kedalaman belajarnya starter.
Bukti: `19-catalog.png`, `46-pronunciation.png`, `49-vocab.png`.

## Sedang

- **S1. Resume lesson kehilangan jawaban.** Step tersimpan di
  server, jawaban tidak: refresh di step 2 → kembali step 2
  dengan "Questions answered" reset dan Q1 harus dijawab ulang;
  overview bilang "In progress · step 5" sekaligus Q1–Q4
  "question · not answered yet". Jawaban juga terkunci permanen
  begitu dipilih (`aria-disabled`) tanpa feedback sampai akhir —
  salah ketuk = pasti salah.
- **S2. Ekspor kedua di hari sama menghapus unduhan yang siap.**
  Ekspor pertama: banner "Export ready… Download now". Minta
  ekspor lagi → server 429 `maksimal satu ekspor per hari`, dialog
  tertutup, **tidak ada pesan error terlihat**, dan banner
  Download now ikut hilang — tautan sekali-unduh yang belum
  dipakai lenyap dari UI. Password salah pada ekspor/hapus juga
  menutup dialog dengan toast generik "Email or password is
  incorrect" (email tidak relevan) dan harus mengulang dari awal.
- **S3. Tutor teks: Regenerate merusak state pesan.** Regenerate
  pada pesan pembuka → server 422 "No learner message to
  regenerate yet", UI mengganti banner 503 yang jujur dengan
  generik "That request could not be processed. Check your
  entries…" **dan** menghilangkan label "Not sent — tap to retry"
  dari bubble, sehingga pesan yang gagal terkirim terlihat
  terkirim. Report juga sekali ketuk tanpa alasan/konfirmasi.
- **S4. Deep link palsu/invalid sebagian lolos.** `LessonComplete`
  dengan `xpEarned=9999&scorePercent=100` menampilkan perayaan
  "+9999 XP" untuk lesson yang belum selesai
  (`80-forged-complete.png`). `SkillDetail?skill=tidak-ada`
  menampilkan data Grammar berlabel "Tidak-ada". Setup mode
  invalid merender layar kosong tanpa skenario dan tombol start
  disabled tanpa penjelasan. (Lesson/course/vocab/plan invalid
  ditangani benar dengan error state.)
- **S5. Sesi menumpuk dan salah label.** 47 sesi aktif di akun B,
  semuanya "LERIVO mobile (mobile)" meski dari web, tanpa
  paginasi/revoke-all; tiap login membuat sesi baru. Refresh
  token lama yang dipakai ulang mencabut **seluruh** family
  (`TOKEN_REUSE_DETECTED`) — teramati saat state lama dipakai
  lagi; dua tab yang refresh bersamaan berisiko mengeluarkan
  pengguna dari semua perangkat (multi-tab persisnya tidak
  teruji karena batas route harness).
- **S6. Grafik mingguan tidak pernah menampilkan hari ini.**
  Server mengirim Fri–Thu (7 hari berakhir hari ini), Home
  mengambil `slice(0,5)` = Fri–Tue: "THIS WEEK F S S M T 0 of 5
  days" bahkan sesudah 105 menit hari Kamis. Progress menampilkan
  7 hari dengan benar, jadi Home dan Progress tidak sepakat.
- **S7. Preferensi tidak nyambung antar-layar.** Interests
  onboarding (Career, Technology) tidak muncul di Learning
  Preferences ("0 topics"); difficulty setup tutor selalu default
  A1 mengabaikan level pengguna (B1) dan preferensi; correction
  style di prefs terlihat Detailed padahal setup Balanced.
  Consent recording yang sudah diberikan tidak punya toggle
  pencabutan di Privacy (hanya AI/analytics/marketing).
- **S8. Offline tanpa pemberitahuan.** Cold start offline dan
  navigasi offline saat login sama-sama diam: Welcome/Home tampil
  normal dari cache tanpa banner offline, health-check gagal
  senyap. Token rusak/kedaluwarsa kembali ke Welcome **tanpa**
  notice sesi berakhir. API lambat 4 detik: tidak ada indikator
  "server bangun" di Welcome.
- **S9. Tanggal/waktu/bahasa tidak konsisten.** Sapaan hardcoded
  "Good morning" pukul 15:xx WIB; tanggal format AS
  `12/24/2026, 3:05:29 PM` untuk locale id-ID; hasil assessment
  dan past results menampilkan ISO mentah `2026-12-24T08:28:37Z`
  dan tipe lowercase `placement`; cooldown campur `7 Jan 2027`
  vs `1/7/2027, 3:28:37 PM`; history "8.116666666666667 min";
  pesan error server campur ID/EN ("mode tutor ini khusus
  Premium", "maksimal satu ekspor per hari", "10–500 kata",
  "refresh token lama dipakai ulang…").
- **S10. Skor assessment mudah digelembungkan dan level jatuh
  bebas.** Placement dengan jawaban asal: 19/100 tapi +30 XP,
  Speaking/Writing 73/100 hanya dari panjang teks ketikan
  (rubric diakui di layar hasil), level pengguna turun B1 →
  Pre-A1 dalam sekali tes 10 soal. Matching juga membingungkan:
  tiap kata punya 3 chip makna yang sama persis, mudah salah
  pasang tanpa disadari.
- **S11. Auth route bisa dibuka saat sudah login.** Deep link
  `#/auth/CreateAccount` / SignIn / Welcome saat sesi aktif
  dirender normal; register duplikat dari sana ditolak benar,
  tapi login ulang diam-diam mengganti sesi. Tidak ada guard.
- **S12. Bootstrap boros dan berulang.** Login/register memicu
  ±15–30 request (register: dua putaran bootstrap penuh),
  lessons/vocabulary di-fetch ulang di banyak layar tanpa cache;
  di InstaBox yang bisa pause, ini memperpanjang waktu muat
  pertama. Nama 500 karakter diterima server; JSON rusak
  membocorkan pesan parser Go ke klien.

## Rendah

- **R1.** Copy menyesatkan kecil: "AI VOICE TUTOR · LIVE / Leri
  is ready" padahal provider mati; tombol Listen di vocabulary
  padahal "No audio yet"; pronunciation ketik dipuji "Stress and
  word order sound natural" dan disuruh "Listen and retry"
  padahal tidak ada audio; SignIn menampilkan misi demo "Order
  your favorite coffee — your streak is waiting" untuk semua
  orang; Appearance preview "B1" hardcoded dan "applies on
  restart" vs "Applied immediately"; checkout "Cancel any time"
  padahal checkout belum ada.
- **R2.** Label hitungan salah: "Inbox (2)→(1)→(0)" sebenarnya
  unread; "1 messages"; "1 goal(s) selected"; "Question 1 /
  question" di overview lesson tidak informatif; badge api di
  tab Progress (streak) mudah disangka notifikasi.
- **R3.** Onboarding: "Enable reminders" tidak meminta izin OS
  (diakui di layar, tapi tetap terasa seperti janji).
- **R4.** Lesson overview tidak menunjukkan status kunci/selesai
  per lesson di course detail; "20 XP on first completion" tetap
  ditampilkan untuk lesson yang sudah selesai (review).
- **R5.** Tutor setup menawarkan voice Warm/Calm/Energetic +
  aksen yang tidak berpengaruh apa-apa selama provider mati;
  skenario per mode hanya satu.
- **R6.** Writing: "70–100 words" tapi Submit aktif di 10 kata;
  Submit writing tidak memanggil API apa pun dan menampilkan
  "The server did not mark this lesson complete yet" — menyalahkan
  server untuk sesuatu yang tidak pernah dikirim.
- **R7.** Hapus akun selesai tanpa konfirmasi apa pun di Welcome;
  ekspor "one tap" sebenarnya password + tunggu + unduh manual.
- **R8.** Desktop 1440: kolom terpusat rapi, tanpa overflow
  (`93-desktop-welcome.png`), tapi ruang kosong besar dan tidak
  ada adaptasi layout — diterima sebagai mobile-web, dicatat saja.
- **R9.** Setiap 4xx yang diharapkan (login salah, consent, 503)
  muncul sebagai console error; tidak ada error JS/pageerror
  lain selama audit. Health-check offline retry 3× senyap.
- **R10.** History onboarding tercatat sebagai type `lesson`
  +10 XP; "sessions this week" menghitung submit gagal;
  milestones "Conversation starter" tidak bergerak oleh
  percakapan yang gagal 503 (benar secara teknis, membingungkan
  bagi pengguna yang sudah mencoba).

## Prioritas perbaikan yang disarankan (tanpa mengubah kode di audit ini)

1. K2 + K1: kunci Finish sesudah submit pertama (dan idempotency
   server untuk complete), kredit menit dari waktu nyata/
   sekali per attempt; tegakkan prasyarat lesson di server dan
   tampilkan status kunci di course detail.
2. T1 + T2: persistenkan state onboarding (localStorage) dan
   attempt assessment (resume dari server) melewati refresh.
3. T3 + T4: masukkan key Gemini di InstaBox dan sediakan jalur
   email/pemulihan — dua blocker yang membuat fitur inti dan
   pemulihan akun tidak bisa dipakai pengguna nyata.
4. S2, S3, S4: jangan hapus banner ekspor saat 429 dan tampilkan
   errornya; perbaiki state bubble tutor; validasi deep link
   LessonComplete/SkillDetail/mode.
5. Sisanya S5–S12, R1–R10 sebagai batch polish berikutnya.
