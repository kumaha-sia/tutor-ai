# 77 — Aktivasi: trial Premium, kuota sekali, streak freeze, MFA admin (27 Des 2026)

Slice aktivasi dari sesi keputusan Juragan 27 Des 2026
(`docs/KEPUTUSAN_TERBUKA.md` bagian Terkunci), dibangun di
backend + mobile + admin, lalu di-QA independen dengan stack VM
nyata (PostgreSQL portable, API Go, learner Expo web, admin Vite,
fake provider lokal) lewat suite e2e terpadu. Belum commit, belum
push, belum deploy saat doc ini ditulis.

## Keputusan yang diimplementasikan

| Keputusan | Isi |
|---|---|
| Speaking harus daftar | Tidak ada sesi bicara/tutor sebelum akun; permukaan speaking di balik akun agar progres + kuota tersimpan |
| Trial Premium | 7 hari sejak daftar, sekali seumur akun, tanpa kartu, tanpa tagihan otomatis; berakhir sendiri kembali ke Gratis. Pengguna lama yang belum pernah trial/berbayar mendapatkannya sekali saat kembali (lazy), admin tidak |
| Kuota gratis | 20 menit voice **sekali saja** sesudah trial berakhir, tidak terisi ulang bulanan (menggantikan free ±10 menit/bulan). Pelajaran tetap tersedia sesudah menit habis |
| Streak freeze | Premium (termasuk trial) 1 per bulan kalender lokal, **otomatis** terpakai saat melewatkan sehari; tidak menumpuk, free tidak dapat |
| MFA admin | Ada dan **bisa di-on/off oleh admin sendiri** (TOTP + kode pemulihan), bukan wajib permanen. Admin yang mengaktifkan wajib kode untuk membuka panel pada sesi baru |
| Legal | Tanpa pengacara; draf yang ada dipakai apa adanya dan tetap berlabel draf (0.3-draft) |

## Implementasi

- **Migrasi `0029_aktivasi_trial_free_once_streak_freeze.sql`**:
  source entitlement `trial`, tabel `streak_freezes`
  (PK user+tanggal, UNIQUE user+bulan — cap 1/bulan ditegakkan DB),
  event analitik `trial_started`/`trial_ended`/`streak_freeze_used`,
  plan free 1200 detik + copy benefits/limits sekali-saja, benefits
  Premium trial + freeze, FAQ trial/freeze, legal 0.2 → **0.3-draft**
  (klausul trial/20 menit/freeze, tetap berlabel DRAF).
- **Migrasi `0030_admin_mfa.sql`**: `admin_mfa` (secret + pending
  terenkripsi, anti-replay `last_counter`, lockout di DB),
  `mfa_recovery_codes` (hanya hash HMAC), `auth_sessions.mfa_verified_at`
  untuk step-up per sesi.
- **Backend** (`quota.go`, `progress.go`, `streak_freeze.go`):
  entitlement trial `premium`/`trial` dengan marker
  `trial:<userID>` yang bertahan walau beli di tengah trial
  (source berubah, marker tetap — trial tidak pernah terbit ulang);
  beli saat trial memperpanjang dari akhir trial, refund penuh
  memulihkan trial; sesudah trial free-once mulai tepat di akhir
  trial sampai 9999 dengan grant 1200 detik sekali; cancel trial
  ditolak 422 jujur (tidak ada tagihan); `voiceQuotaKind`
  `trial`/`one-time`/`monthly` + `resetDate` null untuk one-time;
  freeze lazy saat streak/subscription dibaca (kemarin lokal kosong,
  hari sebelumnya ada aktivitas/freeze, entitlement non-free
  mencakup hari terlewat; gap 2 hari tidak mengonsumsi;
  `daily_activity` tidak pernah diisi hari palsu).
- **MFA admin** (`admin_mfa.go`, `platform/totp.go`): TOTP RFC 6238
  HMAC-SHA1 6 digit/30 detik, secret base32 160-bit terenkripsi
  AES-GCM, enroll pending 10 menit, konfirmasi menerbitkan 10 kode
  pemulihan sekali tampil, anti-replay counter, lockout 10 gagal →
  15 menit, sesi lain dicabut saat on/off, audit tanpa secret/kode.
  Login tetap menerbitkan sesi; endpoint admin menolak
  403 `MFA_REQUIRED` sampai sesi terverifikasi (kecuali status +
  verify). `adminctl` bisa reset MFA sebagai jalan keluar operator.
- **Mobile**: banner trial Home (varian hari pertama), copy trial
  Welcome + CreateAccount, hero SubscriptionManage trial tanpa
  baris cancel, Usage copy trial/one-time yang tidak pernah
  menjanjikan refill/reset untuk kuota sekali, kartu streak freeze
  Milestones + baris SubscriptionManage, banner draf legal
  (auth sheet + LegalDoc), i18n ID/EN untuk semua copy aktivasi.
- **Admin**: halaman **Keamanan** (switch MFA on/off, modal kata
  sandi → secret manual + tautan otpauth tanpa QR eksternal →
  kode konfirmasi → recovery codes wajib centang tersimpan;
  disable kata sandi + kode; regenerasi kode pemulihan), layar
  **Verifikasi MFA** sesudah login/boot bila MFA aktif dan sesi
  belum terverifikasi (panel tidak dirender sebelum kode diterima),
  overview memisahkan `trialUsers` dari Premium berbayar, filter
  pengguna `plan=trial`.
- **Analitik**: event trial/freeze server hanya bila consent
  analytics terkini ada; `premium_activated` tidak menyala untuk
  trial mulai, menyala untuk konversi berbayar.

## Bukti QA independen (27 Des 2026, VM ini)

Stack nyata sekali jalan dari nol: `bash e2e/run.sh`
(PostgreSQL 17.12 portable → build Go → migrate+seed+kurikulum
A1–C1+admin → fake Midtrans/Expo/Gemini → expo export web +
vite build admin → gateway same-origin → Playwright Chromium).
File baru `e2e/tests/06-aktivasi-trial-freeze-mfa.spec.mjs`
(6 tes `[UI+API]`) + helper `e2e/helpers/db.mjs` (klien wire
Postgres minimal node:crypto/net — VM tidak punya psql dan
dependensi `pg` tidak ditambah hanya untuk manipulasi waktu tes;
auth trust/cleartext/MD5/SCRAM-SHA-256).

Hasil persis run final:

```
Running 42 tests using 1 worker
  42 passed (1.7m)
[e2e] playwright exit=0
```

Yang dibuktikan file 06, berurutan:

1. **Welcome + speaking tanpa akun**: copy "Premium 7 hari, gratis
   sejak daftar … tanpa kartu, tanpa tagihan otomatis" tampil;
   deep-link `#/main/tutor/TutorHome` tanpa akun tertahan di
   Welcome (hash dinormalisasi `#/auth/Welcome`); API voice
   availability/sessions, pronunciation assess, TTS, conversations
   tanpa token semuanya **401**.
2. **Register → trial**: akun segar langsung `planId=premium`,
   `status=trial`, `isTrial=true`, `source=trial`,
   `trialDaysLeft=7`, periode tepat 7×24 jam, kuota 18.000 detik /
   300 menit, `voiceQuotaKind=trial`, `autoRenew=false`,
   `renewalDate=null`, freeze tersedia; cancel API **422**;
   banner Home tampil, ketuk banner membuka SubscriptionManage
   trial ("Sisa 7 hari … Tidak ada yang perlu dibatalkan") tanpa
   baris "Batalkan langganan".
3. **Trial berakhir → one-time**: `ends_at` entitlement trial
   digeser ke masa lalu di DB → `planId=free`, `status=free`,
   `voiceQuotaKind=one-time`, limit 20 menit, `resetDate=null`
   (usage + top-level), kuota 1.200 detik; baca ulang tetap 1.200
   dan DB tepat 2 entitlement (trial + free-once, tanpa grant
   kedua/refill); layar Usage menampilkan "Menit voice gratis
   sekali saja — tanpa isi ulang bulanan" + "20 menit suara
   tersisa", tanpa janji reset/refill.
4. **Streak freeze otomatis**: akun trial dibackdate 3 hari
   (trial mencakup hari terlewat), `daily_activity` hanya
   hari-sebelum-kemarin (Asia/Jakarta), kemarin kosong →
   `streakDays=2` (tanpa freeze akan 0), `usedOn`=kemarin,
   `available=false`, tepat 1 baris `streak_freezes`, dan
   `daily_activity` kemarin tetap kosong (tidak ada hari palsu);
   kartu Milestones "Terpakai pada … / Freeze berikutnya mulai …".
5. **Legal 0.3-draft**: `GET /v1/legal/terms|privacy` versi
   `0.3-draft`, body berlabel DRAF + klausul trial/20 menit;
   banner "Dokumen draf" + versi tampil di sheet legal
   CreateAccount.
6. **Admin MFA on/off penuh lewat UI**: Keamanan Nonaktif →
   switch → kata sandi → secret base32 32 karakter sekali tampil →
   kode TOTP dihitung tes dari secret dengan `node:crypto`
   (confirm periode −1, verify 0, disable +1 agar counter
   anti-replay selalu naik di jendela ±1) → 10 recovery codes
   format `XXXX-XXXX-XXXX-XXXX` + centang tersimpan → Aktif
   "10 dari 10 belum terpakai"; sesi API baru `mfaRequired=true`,
   overview **403 MFA_REQUIRED**, status MFA terbaca; logout →
   login → layar Verifikasi MFA (panel/Ringkasan tidak dirender)
   → kode salah ditolak ("Kode salah atau sudah kedaluwarsa",
   tetap di layar kode) → kode benar masuk Ringkasan; disable
   kata sandi + kode → Nonaktif; logout → login langsung
   Ringkasan tanpa layar kode; API `mfaEnabled=false`,
   overview 200.

Screenshot bukti di `docs/bmad/screenshots-77/` (gitignored,
seperti folder screenshot QA sebelumnya; ditulis ulang tiap run
e2e file 06):

- `77-welcome-copy-trial.png`
- `77-home-banner-trial.png`
- `77-subscription-manage-trial.png`
- `77-usage-one-time.png`
- `77-milestones-streak-freeze.png`
- `77-admin-keamanan-mfa-on.png`
- `77-admin-verifikasi-mfa.png`

Suite relevan lain, semua hijau pada run yang sama:

- `go test ./... -count=1` dengan PostgreSQL nyata
  (`TEST_DATABASE_URL`, tanpa skip integrasi): semua paket ok
  (`httpapi` 48,4 dtk, `curriculum`, `platform`, `voiceprovider`).
  `go vet ./...` bersih, `gofmt -l .` kosong.
- Mobile `npm test`: **251/251** (termasuk `test:activation` 10/10);
  `npm run typecheck` bersih.
- Admin `npm test`: **42/42** (termasuk `mfaModel`); typecheck bersih.

## Bug ditemukan QA dan diperbaiki (kecil, dalam cakupan)

Baseline sebelum perbaikan: **27 passed, 9 failed** dari 36 tes
lama, plus `run.sh` gagal total tanpa override di VM ini.

1. **`e2e/run.sh` memilih PG yang tidak bisa dijalankan**:
   `~/workspace/tools/postgres/bin` ada, tetapi `$HOME` VM tidak
   traversable oleh `nobody` (user yang menjalankan Postgres
   sebagai root) → `initdb: Permission denied`. Kandidat sekarang
   diuji sebagai `nobody` (`pg_usable`), bukan hanya `test -x`
   sebagai root; run final tanpa override memilih
   `/var/tmp/lerivo-act-pg/pg/bin` sendiri.
2. **Helper login learner mengklik tombol sosial**: regex longgar
   `/masuk/` cocok lebih dulu ke "Masuk dengan Google / Apple"
   daripada submit "Masuk" (bahasa default ID) → 4 tes UI lama
   mendarat di layar Masuk sosial. Submit sekarang nama persis
   `/^(sign in|masuk)$/i`, helper menerima kredensial akun segar,
   dan bisa pulih dari layar Masuk sosial.
3. **Tes 04 mengasumsikan rezim lama**: sebelum checkout learner
   dianggap bukan Premium; sekarang trial Premium. Tes diperbarui:
   sebelum = trial, sesudah settlement = `active`/`midtrans`/
   bukan trial, periode berakhir > akhir trial + 27 hari
   (perpanjangan dari akhir trial). Kegagalan notifikasi
   pembayaran, cancel, dan admin payments adalah turunan
   kegagalan ini.
4. **Tes 05 mencari label admin Inggris** ("Dashboard",
   "Analytics", …) padahal label admin sudah Bahasa Indonesia;
   diperbarui ke Ringkasan/Analitik/Pengguna/Penyedia AI/
   Pembayaran/Kurikulum/Log Audit/**Keamanan**/Dukungan
   (9 halaman).
5. **Klik legal sheet flaky tanpa scroll/settle**: klik langsung
   sesudah `goto` kadang tidak membuka sheet (2 run gagal, lalu
   lulus konsisten sesudah `networkidle` + `scrollIntoViewIfNeeded`
   sebelum klik; probe keyboard + DOM membuktikan sheet dan banner
   draf sendiri bekerja). Tes memakai urutan yang stabil itu.
6. **Switch MFA admin tidak bisa diklik pada input-nya**:
   `span.track` menutupi input switch (yang diklik pengguna nyata
   adalah label/track-nya) → tes mengklik `label.switch`.
   Screenshot juga ditutup toast sambutannya dulu agar judul
   banner/kartu tidak tertutup bukti.

Tidak ditemukan bug produk pada alur trial/one-time/freeze/MFA/
legal itu sendiri selama QA ini; yang rusak adalah harness e2e
dan asumsi tes lama terhadap rezim aktivasi baru.

## Koreksi dokumen

- `docs/bmad/03-architecture.md`: tiga baris "MFA TOTP wajib untuk
  admin" / "Admin wajib MFA" / "admin tanpa MFA ditolak" dikoreksi
  menjadi MFA bisa di-on/off oleh admin sendiri (keputusan
  27 Des 2026); yang mengaktifkan wajib verifikasi kode per sesi.
- `e2e/README.md`: baris cakupan `06-aktivasi-trial-freeze-mfa`
  + helper DB + screenshot 77; jelajah admin 9 halaman.

## Batas jujur

- Bukti e2e memakai **fake provider lokal** (Midtrans/Expo/Gemini)
  dan akun dummy e2e; tidak ada pembayaran, push, voice, atau
  authenticator app sungguhan yang diuji di sini. TOTP dihitung
  tes dari secret yang ditampilkan UI (persis yang dilakukan
  aplikasi autentikator), bukan dari perangkat fisik.
- Waktu trial/freeze **dimanipulasi di DB** (`ends_at`,
  `starts_at`, `daily_activity`) karena tes tidak bisa menunggu
  7 hari; mekanismenya sendiri (lazy ensure/freeze) adalah kode
  produk yang sama dengan yang jalan di produksi.
- Screenshot adalah web (learner 390×844, admin 1280×900), bukan
  perangkat fisik Android/iOS; native audio, push perangkat, dan
  store IAP tetap di luar bukti slice ini.
- Legal tetap **draf** 0.3-draft apa adanya sesuai keputusan
  Juragan; retensi audio/transkrip dan consent final (item #10)
  tidak tertutup oleh slice ini.
- Migrasi 0029/0030 belum jalan di InstaBox/produksi; pengguna lama
  di sana baru mendapat trial lazy sesudah deploy. Belum commit,
  belum push, belum deploy.
