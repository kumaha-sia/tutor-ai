# 34 — QA adversarial putaran 3 LERIVO (24 Des 2026, petang–malam WIB)

Peran: BMad QA adversarial independen, putaran penentu bersih.
Acuan: doc 29 (47 temuan), 30/31 (batch A/B), 32 (12 temuan
putaran 2), 33 (perbaikan putaran 2, commit `5722474`).
**Tidak mengubah kode aplikasi, tidak deploy InstaBox.**
Keluaran hanya laporan ini + screenshot
`apps/mobile/docs/screenshots/qa34/` (260 capture layar + 28
contact sheet + 181 capture alur, ±146 MB biner lokal untracked
seperti qa29/qa32; skrip + log di `~/workspace/tools/qa29-run/qa34/`).

## Hasil: TIDAK BERSIH

Semua klaim doc 33 **terbukti** di stack segar ini (rincian di
bawah). Tetapi putaran penuh ini menemukan **1 sedang + 3 rendah**
yang masih hidup, jadi menurut definisi bersih yang ditetapkan
(nol temuan di atas rendah kosmetik yang benar-benar tidak
menyesatkan) putaran 3 **belum bersih**. Tidak ada kritis/tinggi;
yang sedang adalah jawaban assessment yang tersimpan di server
tetapi tidak terlihat lagi saat masuk kembali dari konteks baru.

| Kategori | Kritis | Tinggi | Sedang | Rendah | Total |
|---|---|---|---|---|---|
| Temuan putaran 3 | 0 | 0 | 1 | 3 | 4 |

## Metode & batas jujur

- Stack VM segar persis doc 29 §Stack, data
  `~/workspace/tools/qa29-run` (bukan /tmp), **DB segar**
  (pgdata lama diarsipkan): PostgreSQL 55450, API Go build HEAD
  `5722474` port 18190 (migrate+seed+admin bootstrap), export web
  API-mode 18191, demo-mode 18192. Insiden lingkungan: stack
  sempat mati di tengah capture layar (103/260) dan dibangun lagi
  dari DB yang sama; capture diulang per potongan viewport/tema.
  Bukan temuan produk.
- 65 rute katalog (64 A1–G13 + LegalDoc) × {390×844, 1440×900} ×
  {light, dark} = **260 capture demo + metrik DOM: nol overflow
  horizontal, nol console/page error, nol layar kosong**. Semua
  contact sheet 390-light A–G dilihat sungguhan; 390-dark C/G dan
  1440-light C dilihat; teks penuh 65 layar demo dipindai untuk
  klaim menyesatkan (unlimited/all courses/tax/inv-/6 of 10/dll).
- Alur API-mode Chromium/Playwright (fake mic, Asia/Jakarta,
  id-ID), user UI segar + user API: deep-link tanpa login 12 hash
  + bogus, onboarding Advanced/C1 (Continue tanpa pilihan,
  double-click, back/forward, refresh plan), register
  (kosong/script/email rusak/password pendek/mismatch, draft
  refresh, marketing opt-in ON, double-click), home, consent
  Privacy (toggle semua, reload, matikan satu), lesson terkunci
  semua pintu (course/overview/player/writing/grammar/listening/
  reading + mismatch kind + lesson/course bogus), lesson 5 soal
  (refresh step 2, back/forward, finish, restore→finish 100%
  +20 XP), katalog search kosong/XSS/300 char/food + filter,
  tutor setup/text (kosong, consent→503, pesan kedua double-Enter,
  3000 kata, XSS, report dialog + resize 320), voice ready→agree→
  start (503 jujur, kuota tidak terpotong), pronunciation
  salah/kosong, assessment placement + skill-check (matching
  0/3→3/3, refresh, pause, abandon dialog + restart langsung,
  expired layar soal + layar pause, submit dialog 5/6), plans/
  compare/checkout id demo+nyata/usage/subscription/cancellation
  Free, edit profile nama 300/script, appearance dark + resize
  1440/320, notifikasi mark-all double-click + settings, privacy
  export dialog (password salah/benar double-click, resize
  1440/320, Escape), help search kosong + support kirim
  double-click, progress/history/milestones/path/profile/prefs/
  language ID, desktop rail 5 tab + klik rail + 768/1024,
  offline reload login + navigasi offline + kembali online,
  token refresh dirusak + offline sesudahnya, login salah/
  unknown/uppercase double-click, sign-out dialog + resize 320,
  register email duplikat, forgot/verify/reset/social, direct
  route vocabulary/roleplay/payment/result/review/voice-active/
  voice-results/voice-processing/tutor-error, fake LessonComplete
  9999 XP saat login, demo writing ketik/feedback/submit,
  delete-account dialog password salah.
- Probe API adversarial ±250 request (7 putaran): register
  duplikat/case/script/emoji/5000/weak, login SQLi/JSON rusak/
  trailing/unknown, onboarding C2 + junk, plans/subscription,
  lesson terkunci start/complete/bookmark/draft, farming complete
  paralel 10× (indeks jawaban), prefs junk nested + privacy
  consent, PATCH profil/locale, support/report dedupe,
  change-password salah ×7, consent semua kind/versi basi/bogus,
  conversation (sebelum consent, 15.000 char, end 2×, sesudah
  end, IDOR), assessment (jawaban indeks tersimpan, abandon
  sesudah menjawab, restart, submit paralel 5×, cooldown submit,
  IDOR attempt, type bogus), ekspor paralel/download 2×/token
  salah, pagination limit negatif/abc/0/99999, refresh reuse,
  forgot/verify kode salah berulang, admin sebagai user, cancel/
  uncancel Free, voice session idempotency + kuota, brute login
  14×, hapus akun nyata + register ulang.
- Console/pageerror/network dicatat: **nol pageerror** di semua
  alur; console error hanya log network bawaan browser untuk
  non-2xx yang disengaja (403 lesson terkunci, 404 bogus, 503
  provider, 401 login salah, offline) — bukan temuan, sesuai
  batas doc 33 R9.
- Tidak terbukti tuntas (jujur): quota voice habis di UI (provider
  503 duluan; kuota API terbukti tidak terpotong), token
  kedaluwarsa alami 15 menit (yang terbukti: refresh dirusak/
  reuse → notice "Session ended"), menunggu deadline assessment
  12 menit nyata (deadline draft dimundurkan lokal, sama seperti
  doc 30/32), animasi hidup, perangkat fisik/iOS, email/
  pembayaran/Azure/push/social (batas jujur lama, bukan temuan
  kecuali UI menyesatkan — lihat Q34-R3).
- Catatan metode: `go test` dijalankan dengan
  `TEST_DATABASE_URL` menunjuk DB stack (pola putaran sebelumnya)
  dan mengosongkan data user alur; alur sesudahnya memakai akun
  yang didaftarkan ulang. Rate-limit auth IP (30/menit) sempat
  memblokir register/login alur saat probe API berjalan paralel;
  alur diulang sesudah jendela lewat dan pesan 429-nya jujur
  ("Too many attempts. Wait a moment and try again."). Keduanya
  insiden pengujian, bukan temuan produk.

## Suite

- `go test ./...` (TEST_DATABASE_URL stack VM): **hijau**
  (httpapi 19,5 dtk, platform, voiceprovider).
- `npx tsc --noEmit` strict: **hijau**.
- `npm test`: **hijau, 71 tes** (termasuk qa32Fix 7).

## Temuan putaran 3

### Q34-S1. SEDANG — Jawaban assessment tersimpan di server, tapi masuk kembali dari konteks baru menampilkan 0 terjawab

- Reproduksi: jawab skill-check sampai matching 3/3 (6/6
  terjawab, autosave server terbukti: `POST /assessments/attempts`
  mengembalikan attempt yang sama dengan
  `answers:{aq1,aq2,aq3,aq4,aq7,aq8}`), tinggalkan tanpa submit,
  masuk lagi dari konteks browser baru (perangkat lain / storage
  bersih) → Assessment center tidak menunjukkan attempt berjalan,
  tombol instruksi tetap "I understand — start", dan layar soal
  membuka **Question 1, "0 of 6 answered. Answers autosave to the
  server as you go"**, Next terblokir sampai menjawab ulang semua
  (`qa34/flows/801-center.png`, `803-resumed-q1.png`). Pola sama
  di lesson: masuk kembali dari konteks baru membuka step 2
  dengan jawaban step 1 tidak terpilih, Finish memblokir
  "Answer every question first" dan melompat ke soal itu.
- Refresh di konteks yang sama **beres** (draft lokal memulihkan,
  terbukti placement + lesson). Yang rusak adalah janji
  "autosave to the server" / "your answers are saved" lintas
  konteks: server memang menyimpan, klien mengabaikan `answers`
  dari respons start. Untuk placement, deadline server terus
  berjalan sementara user mengulang dari nol.
- Seharusnya: respons start yang mengembalikan attempt berjalan
  dipakai untuk memulihkan jawaban + posisi (atau center/
  instruksi menyatakan attempt berjalan dan tombolnya "Resume"),
  sama seperti jalur refresh.

### Q34-R1. RENDAH — Copy demo assessment masih bilang pause menghentikan timer

- Demo `AssessmentInstructions`: *"Timed — remaining time is
  always visible. **Pausing stops the timer.**"* Padahal API-mode
  sudah benar ("the server deadline applies", pause: "pausing
  does not stop the server deadline"). Demo `AssessmentPause`
  juga bilang "This assessment is untimed" + "answers stay on
  this device", berlawanan dengan autosave server. Sisa seed demo
  sekelas Q32-R3 yang belum ikut diperbaiki doc 33; menyesatkan
  untuk design review dan siapa pun yang membuka demo.

### Q34-R2. RENDAH (design) — Pill "Scroll for more" menutupi label CTA/konten di fold

- Pill DT1 terbukti muncul selama konten tersembunyi dan hilang
  di dasar scroll, dan akhir-scroll bersih. Tetapi pill-nya
  sendiri melayang di tengah fold dan menutupi sebagian label
  yang sedang terlihat: "Continue lesson" di Home desktop
  (`094-desktop-home.png`), tombol "Now say it" C7, opsi
  onboarding A3/A4 ("Build…", "Not s…"), "Start speaking" voice
  ready, input DELETE, kartu "Export ready". Semuanya pulih
  sesudah scroll, jadi rendah — tetapi di banyak layar 390 pill
  terbaca sebagai elemen rusak yang menimpa tombol, persis kesan
  yang DT1 mau hilangkan.

### Q34-R3. RENDAH — Feedback gagal hapus akun + janji balas email support tidak terlihat/jujur

- Delete account dengan password salah (DELETE + password salah,
  klik "Permanently delete"): akun benar tidak terhapus (API
  401), tetapi di viewport tidak ada error yang terlihat sesudah
  klik — form tetap seperti semula, toast (kalau ada) di luar
  area pandang (`607-delete-wrong5.png`,
  `703-delete-wrong-immediate.png`). Bandingkan ekspor password
  salah yang error-nya menempel di dialog. User tidak tahu
  kenapa tidak terjadi apa-apa.
- Sesudah support terkirim: *"Your message is stored for the
  support team, **who reply by email**"* (`305-support-sent3.png`)
  padahal email produksi belum terkonfigurasi (forgot/verify
  503 jujur). Janji balasan email melebihi kemampuan saat ini.

## Verifikasi klaim doc 33 (12 temuan putaran 2)

Terbukti di stack segar ini (bukan mengutip doc perbaikan):

- **Q32-T1**: API jawab tersimpan → abandon membalas
  `cooldownApplied:false, canRetakeImmediately:true`,
  `availableAt:null`, restart 201; dialog UI menyatakan eksplisit
  tidak ada cooldown sebelum submit; submit paralel 5× → 1×200 +
  4×409, sesudah submit cooldown 14 hari + restart 409
  `RETAKE_NOT_ALLOWED`; abandon sesudah submit tidak menghapus
  cooldown. **Lulus.**
- **Q32-S1**: register marketing opt-in ON → Privacy marketing ON
  (`014-privacy.png`); toggle analytics/AI menyala dan persisten
  sesudah reload (visual + API `analytics-v1`/`marketing-v1`
  tercatat ber versi, preferences mencerminkan on/off, versi basi
  `1` → 422, kind bogus → 422). **Lulus.**
- **Q32-S2**: expired di layar Pause = judul "Attempt expired",
  banner tanpa skor + tanpa cooldown, Resume/Abandon hilang,
  hanya jalan ke center. **Lulus.**
- **Q32-S3**: offline reload sebagai user login = Home asli +
  banner "You are still signed in. Showing your last loaded data
  from <waktu>"; navigasi hash offline bekerja; kembali online
  pulih; token dirusak → "Session ended" dan offline sesudahnya
  tidak menghidupkan snapshot. **Lulus.**
- **Q32-R1**: Grammar/Listening/Reading/Writing untuk lesson
  speaking/locked = empty state jujur "no … player/editor",
  tanpa crash, semua pintu lesson terkunci 403/422 di API.
  **Lulus.**
- **Q32-R2**: search katalog tanpa hasil, "No courses match" di
  y=217 viewport 844. **Lulus.**
- **Q32-R3**: notifikasi demo tanpa "6 of 10", checkout demo
  total $39.99 tanpa pajak karangan, invoice berlabel Preview.
  **Lulus** (sisa demo lain: Q34-R1).
- **DT1/DS2/DS3/DS4/DT3/R4/R9**: pill scroll + akhir-scroll
  bersih (overlap pill: Q34-R2); editor Writing demo y=292
  h=260 terlihat penuh, Submit dominan berlabel hitungan kata;
  pilihan belum terpilih = dashed + ikon plus; toast di atas
  tidak menimpa nav; Text Conversation segar ada kartu
  "Try saying…" + Leri; badge Profile = bell + angka, streak =
  flame + `1d`; nol pageerror, console hanya log network
  bawaan. **Lulus** dengan catatan Q34-R2.

Regresi yang dicari khusus dan tidak ditemukan: crash lesson
terkunci, copy karangan API, level provisional bocor, label
Not sent hilang, farming XP/menit (paralel 10× tetap ter-cap,
menit 5), ekspor sekali unduh (kedua 410), refresh-reuse
mencabut family, brute login 429 mulai percobaan ke-9,
consent/offline kambuh. Satu-satunya perilaku baru yang
menyesatkan adalah Q34-S1 di atas.

## Batas jujur lama (bukan temuan)

Key Gemini belum masuk (text/voice/writing consent → 503 jujur,
kuota tidak terpotong — terbukti UI + API), email produksi belum
ada (forgot/verify/resend 503 jujur jalur operator, tanpa
enumerasi akun), pembayaran/IAP belum ada (checkout jujur tidak
tersedia, planId demo = "That plan does not exist"), Azure/
Cartesia/push/social/LiveKit/OpenAI fallback belum terhubung,
konten 1 kursus A1 6 lesson, legal draft, iOS audio native
belum ada, CI GitHub belum terbukti. UI menyesatkan di
sekitarnya sudah dihitung sebagai temuan di atas.

## Prioritas perbaikan putaran 4

1. **Q34-S1**: pulihkan jawaban attempt berjalan dari respons
   start (assessment + lesson) lintas konteks, atau nyatakan
   attempt berjalan + "Resume" di center/instruksi.
2. **Q34-R1**: samakan copy demo assessment dengan API (deadline
   server, autosave server).
3. **Q34-R2/R3**: pill jangan menutupi label CTA (offset/
   transparansi/posisi), error hapus akun menempel di form,
   copy support tanpa janji balas email.

## Stack

Dijalankan dari `~/workspace/tools/qa29-run` (perintah doc 29
§Stack, DB segar), **dibersihkan** sesudah audit: API 18190,
web 18191, demo 18192, PostgreSQL 55450 berhenti, port bersih
terverifikasi. Skrip + log di `~/workspace/tools/qa29-run/qa34/`
(di luar repo). Screenshot biner lokal untracked di
`apps/mobile/docs/screenshots/qa34/`. Commit laporan saja,
tidak push, tidak deploy.
