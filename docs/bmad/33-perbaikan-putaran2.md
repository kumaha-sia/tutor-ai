# 33 — Perbaikan QA adversarial putaran 2 (24 Des 2026, petang WIB)

Peran: Dev BMad. Acuan doc 32 (1 tinggi, 4 sedang, 7 rendah).
**Tidak deploy InstaBox, tidak push.** Bukti di stack VM doc 29
§Stack (data `~/workspace/tools/qa29-run`, bukan /tmp): API 18190,
web API-mode 18191, demo 18192, PostgreSQL 55450. Skrip verifikasi
`~/workspace/tools/qa29-run/qa32fix/verify.mjs`, screenshot
`apps/mobile/docs/screenshots/qa32-fix/` (16 capture + results.json,
biner lokal untracked seperti qa29/qa32).

**Hasil verifikasi: 35/35 PASS** (6 probe API + 29 alur UI/demo),
nol pageerror. Suite: `go test ./...` hijau (httpapi 19,2 dtk),
`npx tsc --noEmit` hijau, `npm test` hijau (71 tes, termasuk
qa32Fix 7 baru).

## Keputusan akar masalah

### Q32-T1 (tinggi) — abandon tidak mengunci; dialog eksplisit

Dipilih **keduanya**: abandon/expire sebelum submit **tidak**
memulai cooldown 14 hari, DAN dialog menyatakannya eksplisit.
Alasan adil untuk learner: belum ada hasil yang dilindungi,
urutan soal + urutan opsi sudah diacak per attempt, dan placement
hanya memandu jalur learner sendiri — mengunci 14 hari karena
salah pencet/koneksi putus/anak mengganggu menghukum learner
tanpa melindungi kredensial apa pun. Cooldown tetap berlaku
sesudah **submit** (hasil terskor), terbukti tes.

- Server: query cooldown (`listAssessmentTypes`,
  `startAssessmentAttempt`) hanya menghitung `status='submitted'`;
  abandon membalas `cooldownApplied:false,
  canRetakeImmediately:true`. Migrasi `0012` memperbarui teks
  `retake_policy` placement; attempt abandoned lama otomatis
  bebas karena query baru. Copy usage/progress + seed demo sama.
- Klien: dialog abandon: "…You can start again right away —
  abandoning before you submit does not start the 14-day retake
  cooldown. That cooldown only applies after a submitted result."
  Banner cooldown dibedakan: "You submitted this recently…".
  Copy expired (layar soal + pause) menyatakan tidak ada cooldown.
- Terbukti: API jawab 1 soal → abandon → `availableAt:null` →
  restart 201; UI dialog + center tanpa badge cooldown + attempt
  baru langsung mulai (`05-abandon-dialog.png`,
  `06-center-after-abandon.png`).

### Q32-S1 (sedang) — consent analytics/marketing nyata tersimpan

- Server menerima kind `analytics` (`analytics-v1`) dan
  `marketing` (`marketing-v1`) dengan teks kebijakan di
  `GET /me/consents`; constraint DB diperluas migrasi `0013`
  (temuan saat tes: constraint lama menolak kind baru — sekarang
  tercatat beneran). `GET /me/preferences` menimpa privacy dari
  consent terakhir (versi basi = tidak consent), dan PATCH
  preferences privacy mencatat consent analytics/marketing/ai.
- Klien: `recordConsent` tidak lagi mengirim `policyVersion:'1'`
  karangan (server mencap versi kini). Aksi `setConsent`:
  optimistik, **revert saat gagal** + toast; toggle Privacy dan
  product-updates notifikasi memakai jalur yang sama; AI consent
  juga revert. Opt-in marketing saat register: kegagalan
  **tidak ditelan** — toast jujur + state tetap OFF.
- Terbukti: API consent 200 tercatat ber versi, preferences
  mencerminkan; UI register marketing ON → Privacy ON
  (`["false","false","true"]`), analytics dinyalakan → reload
  tetap ON (`04-privacy-after-reload.png`).

### Q32-S2 (sedang) — expired di layar Pause

Pause menghitung `assessmentPauseExpired(deadlineAtMs)` (tick
1 dtk): judul "Attempt expired", banner jujur tanpa skor + tanpa
cooldown, footer hanya "Go to assessment center", Resume dan
Abandon hilang. Terbukti UI dengan deadline draft dimundurkan
(`07-pause-expired.png`).

### Q32-S3 (sedang) — offline reload tidak membuang ke Welcome

Akar: `refreshSession` menelan error transport → dianggap
signed-out → Welcome. Sekarang hanya 401 yang berarti sesi mati;
error transport diteruskan. Bootstrap terakhir disimpan sebagai
snapshot lokal berversi (maks 7 hari, dibersihkan saat
sign-out/sesi kedaluwarsa/hapus akun); reload offline dengan sesi
tersimpan memulihkan snapshot ke Home asli dengan banner
"You are still signed in. Showing your last loaded data from
<waktu>…". Banner saat belum login tidak lagi mengklaim data
terakhir. Kembali online memicu refresh nyata. Terbukti:
offline reload = Home + banner (`08-offline-reload-home.png`),
bukan Welcome; online lagi pulih.

Catatan jujur: snapshot web tinggal di localStorage (sama seperti
refresh token web saat ini); native memakai secure store dan
snapshot besar bisa gagal tersimpan diam-diam — di sana perilaku
jatuh ke layar error offline jujur, bukan Welcome.

### Q32-R1 — guard kind Grammar/Listening/Reading

`lessonModeMismatch`: player berbingkai kind hanya membuka
lesson kind itu, empty state jujur seperti Writing. Terbukti
ketiganya (Grammar memakai l-a1-food yang speaking; l-a1-greetings
memang grammar sehingga framing grammar di sana benar).

### Q32-R2 — empty state katalog di atas fold

Hero disembunyikan saat mencari, empty state compact langsung di
bawah search field. Terbukti: "No courses match" di y=217
viewport 844 (`10-catalog-search-empty.png`).

### Q32-R3 — sisa demo seed

Notifikasi demo tanpa klaim "6 of 10 minutes"; checkout demo
tanpa pajak karangan (total = harga terdaftar $39.99, copy
menyatakan tidak ada pajak ditambahkan di preview); invoice demo
berlabel "Preview", bukan id `inv-…`. Terbukti demo UI.

## Residual design

- **DT1 fold**: `Page` menampilkan pill "Scroll for more" selama
  konten tersembunyi di bawah fold (hilang di dasar scroll;
  helper `scrollAffordanceVisible`). Potongan tengah kartu kini
  terbaca scroll, bukan rusak — terbukti Welcome + katalog +
  Privacy + Home (`11/15-*.png`). Jujur: kartu tetap terpotong
  secara fisik di fold (sifat scroll); yang diperbaiki adalah
  keterbacaannya, sesuai instruksi "tidak terpotong secara
  menyesatkan".
- **DS2 Writing**: hero di atas editor dihapus, prompt ringkas,
  editor minHeight 260 dan **terlihat penuh** (box y=292 h=260 di
  viewport 844), Submit dominan berlabel `Submit writing (0/10
  words)` dengan gradien redup saat disabled (bukan pucat),
  "Get feedback first" tertiary (`13-demo-writing.png`).
- **DS3 ring**: pilihan belum terpilih = outline dashed + ikon
  plus ("tap to choose"), bukan ring radio kosong.
- **DS4 toast/confetti**: toast pindah ke atas (inset, kartu
  radius 24) tidak menimpa nav/konten bawah; confetti lebih
  pendek (56) dan transparan, tidak menimpa judul.
- **DT3 D3**: Text Conversation segar mendapat kartu "Try
  saying…" berisi Leri + 3 starter yang mengisi kotak pesan;
  tengah layar tidak kosong lagi (`14-demo-text-conversation.png`).
- **R4 badge**: badge Profile = ikon bell + angka, badge streak
  Progress = flame + `12d`; tidak tertukar notifikasi/streak
  (`16-demo-home-badges.png`).
- **R9 console network**: yang bisa dicegah dari aplikasi
  dicegah (warm-up health tidak ditembak saat browser offline).
  Sisa jujur: browser tetap mencatat log network bawaannya untuk
  respons non-2xx yang memang disengaja (403 lesson terkunci,
  503 provider belum terkonfigurasi, login salah) dan untuk
  request saat offline (`ERR_INTERNET_DISCONNECTED` selama tes
  offline di verifikasi ini) — itu log bawaan browser, tidak bisa
  ditekan dari aplikasi tanpa mengubah kode status yang benar,
  dan **tidak diklaim hilang**. Nol pageerror.

## Tes regresi otomatis

- Go `qa32_test.go`: abandon sesudah menjawab bebas retry +
  policy eksplisit + submit tetap cooldown 409; consent
  analytics/marketing tercatat ber versi, preferences
  mencerminkan, off via preferences, kind/versi basi 422.
  Tes lama `TestAssessmentTranscriptDeadlineCooldown` diperbarui
  ke kebijakan T1 baru.
- TS `tests/qa32Fix.test.ts` (7 tes, masuk `npm test`): copy
  dialog/policy, pause-expired, snapshot bootstrap
  round-trip/kedaluwarsa/junk, revert consent, guard kind,
  total checkout tanpa pajak, affordance scroll.

## Stack

Dijalankan dari `~/workspace/tools/qa29-run`, **dibersihkan**
sesudah verifikasi (API/web/demo/PostgreSQL berhenti, port
bersih). Commit lokal saja, tidak push, tidak deploy.
