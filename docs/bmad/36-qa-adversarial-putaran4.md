# 36 — QA adversarial putaran 4 LERIVO (24 Des 2026, malam WIB)

Peran: BMad QA adversarial independen, putaran penentu bersih.
Acuan: doc 29 (47 temuan), 30/31 (batch A/B), 32 (12 temuan
putaran 2), 33 (perbaikan putaran 2), 34 (4 temuan putaran 3),
35 (perbaikan putaran 3, commit `cb36a4e`). **Tidak mengubah kode
aplikasi, tidak deploy InstaBox, tidak push.** Keluaran hanya
laporan ini + screenshot `apps/mobile/docs/screenshots/qa36/`
(260 capture layar + 28 contact sheet + 252 capture alur,
±156 MB biner lokal untracked seperti qa29/qa32/qa34; skrip +
log di `~/workspace/tools/qa29-run/qa36/`).

## Hasil: BERSIH

Semua klaim doc 35 **terbukti** di stack segar ini (rincian di
bawah), dan satu putaran penuh adversarial ini tidak menemukan
temuan baru di atas rendah kosmetik yang tidak menyesatkan.
Dua catatan rendah kosmetik ditemukan (Q36-R1, Q36-R2) — keduanya
tidak menyesatkan soal state/data/uang dan tidak memblokir alur,
jadi menurut definisi bersih yang ditetapkan putaran 4 **bersih**.
Tidak ada kritis/tinggi/sedang; tidak ada regresi dari 63 temuan
putaran 1–3 yang kambuh.

| Kategori | Kritis | Tinggi | Sedang | Rendah kosmetik | Total |
|---|---|---|---|---|---|
| Temuan putaran 4 | 0 | 0 | 0 | 2 | 2 |

## Metode & batas jujur

- Stack VM segar persis doc 29 §Stack, data
  `~/workspace/tools/qa29-run` (bukan /tmp), **DB segar**
  (pgdata lama diarsipkan): PostgreSQL 55450, API Go build HEAD
  `cb36a4e` port 18190 (migrate+seed+admin bootstrap), export web
  API-mode 18191, demo-mode 18192. Insiden lingkungan: layanan
  VM sempat restart di tengah probe API (stack mati, dibangun lagi
  dari DB yang sama, probe 7 diulang); rate-limit auth IP
  (30/menit) sempat memblokir register probe/alur beberapa kali
  dan pesan 429-nya jujur. Keduanya bukan temuan produk.
- 65 rute katalog (64 A1–G13 + LegalDoc) × {390×844, 1440×900} ×
  {light, dark} = **260 capture demo + metrik DOM: nol overflow
  horizontal, nol console/page error, nol layar kosong** di
  keempat kombinasi. Contact sheet 390-light A–G dan 390-dark C
  dilihat sungguhan; teks penuh 65 layar demo dipindai untuk
  klaim menyesatkan (unlimited/all courses/tax/inv-/pausing
  stops/reply by email/dll) — bersih; angka persona demo
  (Alex, 6/10 menit, 1.240 XP) konsisten sebagai data preview.
- Alur API-mode Chromium/Playwright (fake mic, Asia/Jakarta,
  id-ID), user UI segar + user API: deep-link tanpa login 12 hash
  + bogus, onboarding Advanced/C1 (Continue tanpa pilihan,
  double-click, back/forward, refresh plan), register
  (kosong/script/email rusak/password pendek/mismatch, draft
  refresh, marketing opt-in ON, double-click), home, consent
  Privacy (toggle semua, reload, matikan satu, toggle cepat
  beruntun), lesson terkunci semua pintu (course/overview/
  player/writing/grammar/listening/reading + mismatch kind +
  lesson/course bogus), lesson 5 soal (refresh, back/forward,
  finish, restore→finish 100% +20 XP), katalog search kosong/
  XSS/300 char/emoji 100×/food + filter, tutor setup/text
  (kosong, consent→503, pesan kedua double-Enter, 3000 kata,
  XSS, report dialog + resize 320), voice ready→agree→start
  (503 jujur, kuota tidak terpotong), pronunciation salah/
  kosong, assessment placement + skill-check (matching 0/3→3/3,
  refresh, pause, abandon dialog + restart langsung, expired
  layar soal + layar pause, submit dialog 6/6 → hasil 30/100 +
  answer review), plans/compare/checkout id demo+nyata/usage/
  subscription/cancellation Free, edit profile nama 300/script/
  emoji+RTL ekstrem, appearance dark + resize 1440/320,
  notifikasi mark-all double-click + settings, privacy export
  dialog (password salah/benar double-click, resize 1440/320,
  Escape), help search kosong + support kirim double-click +
  pesan 20.000 char, progress/history/milestones/path/profile/
  prefs/language ID, desktop rail 5 tab + klik rail + 768/1024,
  offline reload login + navigasi offline + kembali online,
  token refresh dirusak + storage JSON korup + offline
  sesudahnya, login salah/unknown/uppercase double-click,
  sign-out dialog + resize 320, register email duplikat,
  forgot/verify/reset/social, direct route vocabulary/roleplay/
  payment/result/review/voice-active/voice-results/voice-
  processing/tutor-error, fake LessonComplete 9999 XP saat
  login, demo writing ketik/feedback/submit, delete-account
  dialog + form password salah double-click + resize 320.
- Khusus putaran 4 (konteks browser benar-benar baru, tanpa
  draft lokal, login ulang): resume assessment parsial 2/6
  (center/instruksi/soal/deep-link soal), resume placement
  ber-deadline + refresh, abandon dari konteks baru lalu konteks
  baru lain tanpa banner basi, resume lesson step 3 + 2 jawaban
  terpilih, jawaban lesson diubah offline (banner koneksi jujur,
  draft server tidak tertimpa diam-diam), deep-link bogus
  typeId/lesson/course/plan + fake result/review/complete +
  route bogus + parameter kosong, klik ganda resume/save/
  support/delete, resize modal export 1440→320→1440.
- Probe API adversarial ±370 request (7 putaran + 3 skrip
  ekstra): register duplikat/case/script/emoji/5000/weak, login
  SQLi/JSON rusak/trailing/unknown, onboarding C1 + junk,
  plans/subscription, lesson terkunci start/complete/bookmark/
  draft, farming complete paralel 10× (indeks jawaban), prefs
  junk nested + privacy consent (kunci benar/salah, versi basi,
  kind bogus), PATCH profil/locale/nama emoji, support/report
  dedupe + pesan kegedean, change-password salah ×7, consent
  semua kind, conversation (sebelum consent, 15.000 char, end
  2×, sesudah end, IDOR), assessment (jawaban indeks tersimpan,
  abandon sesudah menjawab, restart, submit paralel 5×,
  cooldown submit, IDOR attempt, type bogus), draft lesson
  doc 35 (soal asing/indeks 99/-1/teks/50.000 char → 422,
  lesson terkunci 403, lesson bogus 404, PUT paralel 10×,
  IDOR draft user lain kosong, DELETE membersihkan, complete
  membersihkan, ekspor memuat `draft_answers`), ekspor paralel/
  download 2× (410)/token salah, pagination limit negatif/abc/
  0/99999, refresh reuse, forgot/verify kode salah berulang,
  admin sebagai user, cancel/uncancel Free, voice session
  idempotency + kuota, brute login, hapus akun nyata + register
  ulang.
- Console/pageerror/network dicatat: **nol pageerror** di semua
  alur; console error hanya log network bawaan browser untuk
  non-2xx yang disengaja (403 lesson terkunci, 404 bogus, 503
  provider, 401 login salah, offline).
- FAIL mentah skrip alur/probe (5+1+1+1+4+4+1+1) semuanya
  ditelusuri satu per satu dan terbukti artefak skrip lama
  (regex/field/bentuk payload berubah: `aria-checked` vs properti
  `checked` native switch, `analyticsConsent` vs `analytics`,
  jawaban opsi teks vs indeks, klik opsi meleset, submit saat
  2/6) — perilaku produknya diverifikasi manual/API dan benar;
  tidak ada yang disembunyikan sebagai temuan. Dua yang nyata
  adalah Q36-R1/R2 di bawah.
- Tidak terbukti tuntas (jujur): quota voice habis di UI
  (provider 503 duluan; kuota API terbukti tidak terpotong),
  token kedaluwarsa alami 15 menit (yang terbukti: refresh
  dirusak/reuse → notice "Session ended"), menunggu deadline
  assessment 12 menit nyata (deadline draft dimundurkan lokal,
  sama seperti doc 30/32/34; `activeAttempt` kedaluwarsa
  disaring server), animasi hidup, perangkat fisik/iOS, email/
  pembayaran/Azure/push/social (batas jujur lama, bukan temuan
  kecuali UI menyesatkan — tidak ditemukan).

## Suite

- `go test ./...` (TEST_DATABASE_URL stack VM): **hijau**
  (httpapi 21,1 dtk, platform, voiceprovider).
- `npx tsc --noEmit` strict: **hijau**.
- `npm test`: **hijau, 79 tes** (termasuk qa34Fix 8).

## Verifikasi klaim doc 35 (4 temuan putaran 3)

Terbukti di stack segar ini (bukan mengutip doc perbaikan):

- **Q34-S1**: API `GET /assessments/types` membawa
  `activeAttempt` parsial (skill-check 2/6, placement 1/10 +
  deadline); konteks browser baru: center banner in-progress +
  badge `Resume · 2/6` + deadline placement "pausing does not
  stop it", instruksi "Resume assessment (2 answered)", resume
  membuka soal incomplete pertama (Question 3, "2 of 6
  answered"), deep-link soal langsung pulih 2/6, refresh
  placement pulih "Assessment restored … from the server" dengan
  sisa waktu server. Abandon dari konteks baru menghapus
  `activeAttempt` dan konteks baru berikutnya tidak menampilkan
  banner basi. Lesson: overview "Resume lesson · step 3 · 2
  answered", player step 3 + jawaban terpilih dari server,
  autosave draft tervalidasi (422/403/404 di atas), DELETE +
  complete membersihkan draft, ekspor memuat draft, draft user
  lain tidak bocor. **Lulus.**
- **Q34-R1**: demo instruksi "Pausing does not stop the timer",
  demo pause "11:57 left — pausing does not stop the deadline"
  + "in the real app they autosave to the server", pause tanpa
  sesi "No assessment in progress" (bukan "untimed" palsu);
  API-mode pause skill-check jujur untimed + autosave server.
  **Lulus.**
- **Q34-R2**: cakram chevron 38px di x=338/390 tepi kanan,
  label CTA tengah fold ("Start Mission", "Shadowing",
  "Continue") terbaca penuh di contact sheet + alur; hilang di
  dasar scroll. **Lulus.**
- **Q34-R3**: delete password salah (double-click) → error
  inline "Account not deleted: …" terlihat di viewport y=476/
  844, akun tetap hidup, form 320 tanpa overflow; support API +
  demo tanpa janji balas email ("cannot promise a reply by
  email" / "no email reply will follow"). **Lulus.**

Regresi yang dicari khusus dan tidak ditemukan: crash lesson
terkunci, copy karangan API, level provisional bocor, label
Not sent hilang, farming XP/menit (paralel 10× tetap ter-cap,
menit 5), ekspor sekali unduh (kedua 410), refresh-reuse
mencabut family, brute login 429, consent/offline kambuh,
resume basi sesudah abandon, draft lesson bocor antar-user.

## Temuan putaran 4 (rendah kosmetik, tidak menyesatkan)

### Q36-R1. RENDAH kosmetik — Nama emoji di batas 100 unit terpotong jadi �

- Reproduksi: Edit profile, nama diawali 1 huruf + emoji
  beruntun sampai melewati batas input 100 (unit UTF-16), simpan.
- Aktual: `maxLength` memotong di tengah pasangan surrogate;
  nama tersimpan berakhir karakter pengganti � di profil/API.
  Server sendiri menerima 60 emoji utuh (120 unit) via API,
  jadi batas UI dan API tidak konsisten untuk emoji.
- Dampak: hanya nama ekstrem >100 unit yang berakhir persis di
  tengah emoji; tidak ada data lain rusak, alur tidak terblokir.
  Bukti: `qa36/flows/x-13-extreme-name.png`, log extra3.

### Q36-R2. RENDAH kosmetik — Wording error support kegedean

- Reproduksi: Help & support, pesan >4.000 karakter, Send
  (double-click sekalian).
- Aktual: banner "Message is required, max 4000 characters"
  padahal pesan terisi — kata "required" keliru untuk kasus
  kegedean; bagian "max 4000" tetap memberi tahu perbaikan,
  pesan tidak hilang, tidak terkirim diam-diam.
- Bukti: `qa36/flows/x-15-support-huge.png`.

Keduanya layak diperbaiki kapan saja (potong nama per code
point + samakan batas API; pisahkan pesan error kosong vs
kegedean), tetapi tidak mengubah vonis bersih putaran ini.

## Batas jujur lama (bukan temuan)

Key Gemini belum masuk (text/voice/writing consent → 503 jujur,
kuota tidak terpotong — terbukti UI + API), email produksi belum
ada (forgot/verify/resend 503 jujur jalur operator, tanpa
enumerasi akun), pembayaran/IAP belum ada (checkout jujur tidak
tersedia, planId demo/bogus = "That plan does not exist"),
Azure/Cartesia/push/social/LiveKit/OpenAI fallback belum
terhubung, konten 1 kursus A1 6 lesson, legal draft, iOS audio
native belum ada, CI GitHub belum terbukti. UI menyesatkan di
sekitarnya tidak ditemukan putaran ini.

## Stack

Dijalankan dari `~/workspace/tools/qa29-run` (perintah doc 29
§Stack, DB segar), **dibersihkan** sesudah audit: API 18190,
web 18191, demo 18192, PostgreSQL 55450 berhenti, port bersih
terverifikasi. Skrip + log di `~/workspace/tools/qa29-run/qa36/`
(di luar repo). Screenshot biner lokal untracked di
`apps/mobile/docs/screenshots/qa36/`. Commit laporan saja,
tidak push, tidak deploy.
