# 32 — QA adversarial putaran 2 LERIVO (24 Des 2026, petang WIB)

Peran: BMad QA adversarial independen dari agent perbaikan. Acuan:
doc 29 (47 temuan putaran 1), doc 30 batch A (`4c47e31`), doc 31
batch B (`4e75d21`). **Tidak mengubah kode aplikasi, tidak deploy
InstaBox.** Keluaran hanya laporan ini + screenshot
`apps/mobile/docs/screenshots/qa32/` (260 capture layar + 28 contact
sheet + 105 capture alur, ±135 MB biner lokal untracked seperti
qa29; skrip di `~/workspace/tools/qa29-run/qa32/`).

## Hasil: TIDAK BERSIH

Perbaikan putaran 1 sebagian besar **terbukti nyata** (K1 crash
hilang, copy karangan API hilang, level provisional konsisten,
label Not sent persisten, writing guard, desktop rail, SW shell).
Tetapi putaran ini menemukan **1 tinggi + 3 sedang + 5 rendah
baru/residual**, termasuk satu jebakan lockout placement 14 hari
yang tidak diperingatkan dialog, dan toggle consent privasi yang
selalu gagal tapi tampil ON. Jadi belum boleh disebut bersih.

| Kategori | Kritis | Tinggi | Sedang | Rendah | Total |
|---|---|---|---|---|---|
| Temuan baru | 0 | 1 | 2 | 3 | 6 |
| Residual/kambuh sebagian dari 47 lama | 0 | 0 | 2 | 4 | 6 |
| **Total putaran 2** | **0** | **1** | **4** | **7** | **12** |

## Metode & batas jujur

- Stack VM segar persis doc 29 §Stack, data
  `~/workspace/tools/qa29-run` (bukan /tmp), **DB segar** (pgdata
  lama diarsipkan `pgdata-qa29-old-*`): PostgreSQL 55450, API Go
  build HEAD `4e75d21` port 18190 (migrate+seed+admin bootstrap),
  export web API-mode 18191, demo-mode 18192.
- 65 rute katalog (64 A1–G13 + LegalDoc) × {390×844, 1440×900} ×
  {light, dark} = **260 capture demo + metrik DOM: nol overflow
  horizontal, nol console/page error, nol layar kosong**. Semua
  contact sheet 390-light A–G dilihat; 390-dark C dan 1440-light C
  dilihat; sisanya metrik + sampel.
- Alur API-mode Chromium/Playwright (fake mic, Asia/Jakarta,
  id-ID), 3 user UI segar + user API: deep-link tanpa login 9 hash
  + bogus, onboarding Advanced/C1 (refresh plan, double-click
  Continue, Continue tanpa pilihan), register (nama script,
  mismatch, refresh draft, double-click), home, lesson terkunci
  (course/overview/player), writing/grammar/listening/reading
  deep-link lesson MCQ, lesson 5 soal (refresh step 2, back/forward,
  Finish double-click → fail-state jujur 60% < 70%), katalog search
  kosong/XSS/300 char, tutor setup/text (consent → 503 → pesan
  3000 kata → report dialog), voice ready, pronunciation ketik
  salah, assessment placement + skill-check (matching, pause,
  abandon dialog, refresh, deadline dimundurkan di layar soal dan
  di layar pause), plans/compare/checkout planId demo/usage/
  subscription Free, edit profile nama 300, appearance dark +
  resize 1440/320, notifikasi mark-all, privacy consent toggles +
  export dialog + resize, help search, progress/history/milestones/
  path, desktop rail 5 tab + klik rail + 768/1024, offline reload +
  offline nav (SW), sesi, token refresh dirusak, login salah +
  Enter, sign-out screen.
- Probe API adversarial ±200 request (4 putaran): register
  duplikat/case-variant/script/emoji/5000/weak, login SQLi/JSON
  rusak/trailing, onboarding C2 + junk, plans/subscription, lesson
  terkunci start/complete/bookmark/draft/step, farming complete
  paralel 10×, complete jawaban kosong/duplikat/format salah,
  prefs junk nested, PATCH profil/locale, support/report dedupe,
  change-password salah 8×, sesi + revoke-all, consent semua kind/
  versi, conversation (pesan sebelum consent, 15.000 char, end 2×,
  pesan sesudah end), assessment (jawaban bogus, submit paralel
  5×, abandon sebelum/sesudah menjawab, cooldown, skill-check),
  ekspor paralel/download 2×/token salah, pagination, refresh
  reuse, forgot/reset/verify kode salah berulang, admin sebagai
  user, IDOR conversation, cancel Free, voice session tanpa
  idempotency, brute login 15×, hapus akun nyata + register ulang.
- Tidak terbukti tuntas (jujur): quota voice habis di UI (provider
  503 duluan; quota API terbukti tidak terpotong), token kedaluwarsa
  alami 15 menit (yang terbukti: refresh dirusak/reuse → notice
  "Session ended"), menunggu deadline assessment 12 menit nyata
  (deadline draft dimundurkan lokal, sama seperti doc 30), animasi
  hidup, perangkat fisik/iOS, email/pembayaran/Azure/push/social
  (batas jujur lama, bukan temuan kecuali UI menyesatkan).

## Suite

- `go test ./...` (TEST_DATABASE_URL stack VM): **hijau**
  (httpapi 18,6 dtk, platform, voiceprovider).
- `npx tsc --noEmit` strict: **hijau**.
- `npm test`: **hijau** (termasuk qa29FixA 12 + qa29FixB 14).

## Temuan baru

### Q32-T1. TINGGI — Abandon placement sesudah menjawab = lockout 14 hari tanpa peringatan

- Reproduksi API: user segar → `POST /assessments/attempts`
  placement → simpan 1 jawaban → `POST .../abandon` 200 →
  `GET /assessments/types` placement `availableAt` = +14 hari →
  start lagi **409 RETAKE_NOT_ALLOWED**. Abandon **tanpa** jawaban
  tidak kena cooldown (terbukti terpisah), jadi pemicunya jawaban
  tersimpan, bukan start.
- UI: dialog abandon hanya bilang *"Answers will be discarded and
  no result is recorded."* (`qa32/flows/100-abandon-dialog-real.png`)
  — tidak ada kata cooldown/14 hari/retake. Instruksi hanya
  "You can retake after 14 days" yang terbaca sebagai sesudah
  mengambil tes, bukan sesudah membatalkan. Sesudahnya banner
  cooldown bilang "You took this recently" padahal tidak ada hasil.
- Dampak: user yang menjawab 1 soal lalu membatalkan (salah pencet,
  koneksi, anak mengganggu) kehilangan placement 2 minggu tanpa
  pernah diperingatkan. Kalau ini anti-gaming yang disengaja
  (intip soal lalu ulang), dialog wajib menyatakannya sebelum
  konfirmasi.
- Bukti: probe API putaran 4 (`api-probe4.log` di qa29-run/qa32),
  screenshot dialog di atas.

### Q32-S1. SEDANG — Toggle consent Analytics/Marketing selalu gagal, tapi tampil ON

- Reproduksi UI: Privacy and data → nyalakan Analytics + Marketing
  → toast merah *"Marketing consent not saved: That request could
  not be processed…"* tetapi kedua toggle **tetap ON** di layar
  (`qa32/flows/50-privacy-toggles.png`). Reload mengembalikan ke
  OFF (server tidak pernah menyimpan), jadi state layar berbohong
  selama sesi.
- Akar (API): `POST /me/consents {kind:"marketing"|"analytics"}`
  → **422 "Unknown consent kind"**; server hanya menerima
  `recording` dan `ai_processing`. Klien tetap mengirim dua kind
  itu dari Privacy (`progressProfile.tsx`) dan dari checkbox
  "Product updates by email" saat register (`auth.tsx`, di sana
  errornya ditelan diam-diam — opt-in marketing pendaftar hilang
  tanpa jejak). Default `policyVersion='1'` klien juga tidak cocok
  versi server mana pun.
- Ini consent privasi: UI menawarkan kontrol granular yang tidak
  pernah tercatat. Perbaiki server menerima kind-nya (dengan versi
  kebijakan) atau cabut toggle; toggle wajib revert saat gagal.

### Q32-S2. SEDANG — Attempt kedaluwarsa di layar Pause: 0:00, Resume tetap ditawarkan, tanpa notice (residual T3)

- Reproduksi: mulai placement → jawab 1 → Pause → deadline lewat
  (draft `deadlineAtMs` dimundurkan) → reload. Hasil: layar Pause
  "0:00 left — pausing does not stop the server deadline" +
  tombol **Resume assessment** aktif, tanpa notice expired
  (`qa32/flows/101-assess-expired-real.png`).
- Di layar soal, perbaikan T3 terbukti: banner "Attempt expired …
  closed without a score … check the assessment center"
  (`103-expired-question-screen.png`). Jadi notice hanya ada di
  satu pintu; user yang mem-pause lalu kembali sesudah deadline
  menabrak layar buntu yang menyuruh resume attempt mati.

### Q32-S3. SEDANG — Offline reload membuang user login ke Welcome + klaim "data shown is the last loaded" palsu (residual S7)

- SW terbukti aktif dan shell termuat offline (bukan error page
  browser — kemajuan nyata dari putaran 1). Tetapi reload offline
  sebagai user login menampilkan **Welcome marketing** ("Get
  started / I already have an account") di bawah banner
  *"Connection problem — Data shown is the last loaded; drafts
  stay on screen"* (`qa32/flows/65-offline-reload.png`). Data yang
  ditampilkan bukan data terakhir; sesi seolah hilang sampai
  online lagi (sesudah online + reload, Home kembali normal).
- Navigasi hash offline juga tetap di Welcome. Klaim doc 31
  "satu state offline jujur di Home" tidak terbukti untuk reload;
  yang jujur hanya banner-nya, isinya menyesatkan.

### Q32-R1. RENDAH — Deep-link Grammar/Listening/Reading untuk lesson MCQ tidak diguard seperti Writing

- `#/main/learn/GrammarLesson|ListeningLesson|ReadingLesson?lessonId=l-a1-greetings`
  merender player generik berbingkai kind tersebut (Listening
  tanpa sample audio/transkrip) — tidak crash, tapi framing-nya
  salah jenis, tidak konsisten dengan guard Writing T6 yang
  jujur. Bukti `qa32/flows/15/16/17-*.png`.

### Q32-R2. RENDAH — Search katalog tanpa hasil: empty state di bawah fold, terpotong nav

- Cari "zzzz-nothing" di katalog 390: viewport hanya menampilkan
  chip filter + kartu kosong terpotong bottom nav, tanpa teks
  "no results" terlihat (`qa32/flows/23-catalog-search-empty.png`).
  XSS di search inert (terbukti), search 300 char tidak merusak
  layout.

### Q32-R3. RENDAH — Sisa demo seed menyesatkan untuk design review

- Notifikasi demo masih *"6 of 10 minutes done"* (copy yang di API
  mode sudah dicabut di T1), invoice demo `inv-my1g1a1t`, checkout
  demo total $43.99 termasuk pajak $4.00 (harga terkunci $39.99;
  dilabeli preview, jadi rendah). Bukti contact sheet F/G 390-light.

## Residual design dari 47 lama (belum tuntas, bukan regresi baru)

- **DT1 sebagian**: padding akhir-scroll terbukti bekerja (katalog
  scroll-ke-bawah: kartu terakhir + "Review saved words" utuh di
  atas nav, `79-bottom-catalog.png`), tetapi potongan tengah kartu
  di fold awal masih di mana-mana: A2 "A smarter way…", A7 "First
  steps", C3 kursus pertama mengintip, D2 "Free-flow", G7
  "Correction style" (contact 390-light A/C/D/G). Doc 30 memang
  menyatakan ini sifat scroll; secara visual tetap terbaca rusak
  sesuai standar Juragan. Sedang (design).
- **DS2 sebagian**: editor Writing demo masih pendek (±2 baris),
  Submit pucat di atas "Get feedback first" (C11 contact sheet) —
  klaim "editor besar, Submit full-width dominan" belum terbukti
  visual. Rendah (design).
- **DS3/DS4**: ring kosong D10 masih terbaca radio; toast D7
  "Session saved +30 XP" menimpa "Useful vocabulary" + nav,
  confetti menimpa judul E5/D7. Rendah (design).
- **DT3 sebagian**: Leri hadir di voice (terbukti), tetapi D3 Text
  Conversation separuh tengah masih kosong melompong (chip saran
  sekarang wrap — bagian itu beres). Rendah (design).
- **R4 sebagian**: badge Profile "2" dan badge streak Progress
  masih mudah disangka notifikasi di Home API
  (`09-home.png`). Rendah.
- **R9 sebagian**: nol pageerror, tetapi 11 console error network
  ("Failed to load resource 403/…") selama alur — persis sisa yang
  doc 31 akui jujur. Rendah.

## Verifikasi klaim doc 30 + 31 (47 temuan)

Terbukti di stack segar ini (bukan mengutip doc perbaikan):

- **K1/S1**: course badge "Locked — finish …", overview terkunci
  tanpa Start + vocab preview disembunyikan, player deep-link
  layar terkunci tanpa crash/stack; API start/complete/bookmark/
  step lesson terkunci 403, payload `locked+prerequisiteLessonId,
  blocks:[]`. **Lulus.**
- **T1**: onboarding "Your daily goal: 20 minutes a day" (target
  terpilih), welcome notif tanpa "Finish onboarding", Achievements
  user baru jujur ("No badges earned yet/Next:"). **Lulus**
  (demo seed: lihat Q32-R3).
- **T2**: `levelSource=self-estimate`, `selfLevel=C2` tidak
  tertimpa experience; label "C1 (provisional self-estimate)" di
  plan/Home/Path/Progress/Profile; difficulty tutor mengikuti C1;
  misi A1 dilabeli "foundations first; placement confirms your
  level"; Word of Day B1 "although" (katalog memang belum punya
  kata C1 — batas konten jujur doc 30). **Lulus.**
- **T3**: matching hint "(0/3 matched)" + Next terblokir dengan
  alasan; expired di layar soal = notice jujur. **Lulus sebagian**
  (pause-expired: Q32-S2).
- **T4**: nama 300 → tersimpan 100, header ellipsis, error
  per-field; API nama script/300 ditolak 400 dengan field error.
  **Lulus.**
- **T5**: bubble "Not sent — tap to retry" + alasan persisten
  sesudah pesan 3000 kata; error validasi terpisah; report membuka
  dialog konfirmasi. **Lulus.**
- **T6**: WritingLesson lesson speaking = empty state jujur tanpa
  banner 404; API PUT draft non-writing 422. **Lulus**
  (kind lain: Q32-R1).
- **DT1/DT2/DT3**: DT2 rail desktop nyata (5 tab, klik rail
  bekerja, tanpa panel marketing di main, kolom ±860px) **lulus**;
  DT3 Leri di voice ready **lulus sebagian** (D3 kosong); DT1
  **sebagian** (di atas).
- **S2/S3**: plans API+UI tanpa "All courses/Unlimited", harga
  $4.99/$39.99, assessments cooldown 14 hari, checkout planId demo
  = banner jujur + "Back to plans", Free subscription tanpa
  Restore/Change trap. **Lulus.**
- **S4**: Appearance tanpa "applies on restart", preview dari
  state nyata, dark + resize 1440/320 tanpa overflow. **Lulus.**
- **S5**: banner "Answers restored" tampil di step restore;
  timeout/dismiss tidak ditunggu penuh (unit test doc 31).
  **Lulus sebagian (bukti UI + unit).**
- **S6**: draft register nama/email pulih sesudah refresh,
  password tidak pernah di localStorage. **Lulus.**
- **S7**: SW aktif, offline reload bukan error browser.
  **Sebagian** (Q32-S3).
- **S8**: hash bogus dinormalkan ke `#/auth/Welcome`; 9 deep-link
  tanpa login → Welcome, LessonComplete palsu 9999 XP tidak
  tampil. **Lulus.**
- **S9/S10**: bookmark/draft lesson terkunci 403/422; nama
  `<script>`/`<img onerror>`, locale `xx-YY`, inisial `<S`
  ditolak; locale allowlist terbukti. **Lulus.**
- **S11**: support dedupe id sama 3×, report dedupe dengan/tanpa
  key, change-password salah → 429 mulai percobaan ke-6.
  **Lulus.**
- **S12**: sesi "Chrome on Linux (web)"/"Safari on iOS (web)" dari
  UA, revoke-all mencabut sesi lain (tokennya 401 sesudahnya).
  **Lulus.**
- **S13**: Free `periodStart/End=null`. **Lulus** (resetDate quota
  voice 1 Jan 2027 tampil apa adanya).
- **S14**: status API EN (`in_progress`, `completed`), experience
  utuh, `plannedDurationMinutes=5` + `durationMinutes` nyata.
  **Lulus.**
- **R1–R8**: privacy tanpa "one tap"; pronunciation ketik tanpa
  klaim suara; history mencatat onboarding 10 XP + streak 1 di
  hari pertama; "Inbox · 2 unread"; pluralisasi + grafik 7 hari;
  checkout bogus jujur; demo verify/reset "Preview only + Fill
  demo code"; ekspor manifest contents + sizeBytes, download
  kedua 410, token salah 404. **Lulus** (R4 badge: residual di
  atas).
- **R9**: **sebagian** (console network, di atas).
- **DS1/DS5/DS6/DS7/DS8**: Path API node lesson nyata + status
  kunci; compare tanpa patah tengah kata; usage badge sekali
  tanpa ∞; Skill Detail skor sekali; SocialSignIn dilengkapi.
  **Lulus.** DS2/DS3/DS4 sebagian (di atas).
- **DR1–DR6**: splash penuh Leri; judul Notifications satu baris;
  Restart/Exit seimbang; pose bervariasi; harga demo terkunci.
  **Lulus** kecuali sisa demo Q32-R3 dan tombol Previous/disabled
  masih pucat (terbaca, rendah).

Regresi dari perbaikan yang dicari khusus: layout rail desktop
(tidak ada regresi; 768 tablet memakai bottom nav, 1024 rail),
padding bawah (akhir-scroll beres), copy baru (provisional
konsisten, tidak ditemukan copy karangan API baru selain consent/
offline di atas), level provisional (tidak bocor jadi klaim),
service worker (Q32-S3 adalah regresi perilakunya), farming
(complete paralel 10× tidak menggandakan XP/menit; fail 60%
mengkreditkan 5 menit durasi tapi ter-cap per lesson — menit
tidak bisa di-farming berulang, terbukti paralel tetap 5),
anti-farming/ekspor/refresh-reuse/brute-force doc 28 tetap
tertutup.

## Batas jujur lama (bukan temuan)

Key Gemini belum masuk (text/voice/writing consent → 503 jujur,
kuota tidak terpotong — terbukti), email produksi belum ada
(forgot/verify/resend 503 jujur jalur operator, tanpa enumerasi
akun), pembayaran/IAP belum ada (checkout jujur tidak tersedia),
Azure/Cartesia/push/social/LiveKit/OpenAI fallback belum
terhubung, konten 1 kursus A1 6 lesson, legal draft, iOS audio
native belum ada, CI GitHub belum terbukti. UI menyesatkan di
sekitarnya sudah dihitung sebagai temuan di atas.

## Prioritas perbaikan putaran 3

1. **Q32-T1**: peringatkan cooldown 14 hari di dialog abandon
   (dan bedakan copy cooldown sesudah abandon vs sesudah submit),
   atau jangan cooldown untuk abandon.
2. **Q32-S1**: consent analytics/marketing diterima server +
   toggle revert saat gagal + opt-in register tercatat.
3. **Q32-S2 + S3**: notice expired juga di Pause (Resume
   dinonaktifkan), offline reload mempertahankan sesi/state
   terakhir atau copy banner yang jujur.
4. Residual design DT1 fold/DS2/DS3/DS4/D3 dan Q32-R1–R3.

## Stack

Dijalankan dari `~/workspace/tools/qa29-run` (perintah doc 29
§Stack, DB segar), **sudah dibersihkan** sesudah audit: API 18190,
web 18191, demo 18192, PostgreSQL 55450 berhenti, port bersih
terverifikasi. Skrip + log probe di `~/workspace/tools/qa29-run/qa32/`
(di luar repo). Screenshot biner lokal untracked di
`apps/mobile/docs/screenshots/qa32/`.
