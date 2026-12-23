# 07 — Laporan QA Irisan Vertikal Pertama (BMad QA)

23 Des 2026. QA mandiri atas backend irisan pertama (`services/api`,
bukti `06-backend-proof.md`) + mobile tersambung API (commit `a4645cd`),
dibaca terhadap PRD `01`, epics `02`, kontrak `04`, peta mobile `05`.

**Putusan ringkas:** rantai inti yang dijanjikan irisan ini **terbukti
jalan ujung ke ujung di UI web asli** — onboarding → register → home
data server → lesson dinilai server → XP/streak/progress → katalog →
plan/quota dari server — **setelah 3 bug diperbaiki** yang ditemukan QA
ini (CORS, login mobile, crash Progress; §4). Di luar subset itu,
endpoint kontrak 04 yang belum ada tampil sebagai error jujur di UI,
bukan data contoh. Yang belum layak disebut selesai ada di §6–§7.

## 1. Lingkungan & metode

Semua jalan bersamaan di VM ini, database segar khusus QA (bukan DB dev
sebelumnya):

- PostgreSQL 17.12 portable `~/workspace/tools/postgres` (sudah jalan
  sebagai user `nobody`, `127.0.0.1:55432`); database baru `lerivo_qa`
  (aplikasi) dan `lerivo_qa_test` (tes Go).
- Backend: `go build ./cmd/api`, migrasi dari kosong, `cmd/seed` dua
  kali (idempoten: bootstrap admin `created=true` lalu `false`, seed
  tidak menggandakan), server di `:18080`, `APP_ENV=dev`.
- Mobile web: `EXPO_PUBLIC_API_URL=http://127.0.0.1:18080/v1 npx expo
  export --platform web`, disajikan statis di `127.0.0.1:18081`
  (origin berbeda dari API — persis kondisi browser nyata), digerakkan
  Playwright/Chromium viewport 390×844. Tanpa `EXPO_PUBLIC_DEMO_MODE`.
- Uji API: skrip QA 53 cek (register→onboarding→katalog→attempt→
  progress→quota/reservasi→admin/pagar biaya→refresh/logout→probe
  endpoint di luar subset→CORS), dijalankan sebelum dan sesudah fix.
- Screenshot: `apps/mobile/docs/screenshots/qa-backend/` (§5).

## 2. Hasil otomatis

| Pemeriksaan | Hasil |
|---|---|
| `gofmt -l .` / `go vet ./...` | bersih |
| `go test ./...` (`TEST_DATABASE_URL=…/lerivo_qa_test`) | **16 PASS** (11 lama + 4 CORS/envelope + 1 regresi login mobile), 0 gagal |
| `npx tsc --noEmit` (mobile) | bersih |
| Skrip QA API 53 cek | awal 49 PASS / 4 FAIL (2 CORS bug asli; 2 ekspektasi QA salah — penolakan validasi memang 422) → **akhir 53/53 PASS** |
| Migrasi + seed ×2 dari DB kosong | OK, idempoten |

Tes Go yang sudah ada tetap hijau: e2e flow, rotasi/reuse refresh,
konkurensi quota (20 paralel → 1×201), pagar biaya admin, webhook +
heartbeat expiry, streak timezone, cakupan OpenAPI, Argon2id, expiry
token, enkripsi secret, guard config production.

## 3. Yang lulus (dengan bukti)

### API

- **Auth:** register 201 + sesi; email duplikat beda kapital → 409
  `CONFLICT`; password lemah → 422; login salah vs email tak terdaftar
  identik 401 `INVALID_CREDENTIALS` (tidak membocorkan keberadaan);
  refresh berotasi; reuse refresh lama → 401 `TOKEN_REUSE_DETECTED`
  dan refresh terbaru ikut mati (family dicabut); logout 204 lalu
  refresh ditolak; tanpa token → 401 envelope `{error:{code,message,
  requestId}}`; rate limit login per email: 10×401 lalu **429**.
- **Onboarding:** parsial → `sedang`; selesai → `selesai` +10 XP;
  diulang tidak dobel XP; timezone invalid → 422.
- **Katalog:** 1 course, lessons cursor pagination (`limit=2` +
  `nextCursor` halaman kedua beda), detail lesson 5 exercises **tanpa
  `correctIndex`/answer key**, lesson tak ada → 404 `NOT_FOUND`.
- **Assessment (attempt lesson):** start 201, submit 5/5 → skor 100,
  `passed`, +20 XP; submit ulang Idempotency-Key sama tidak dobel XP;
  submit attempt milik user lain → 404; progress sesudahnya XP 30,
  streak 1, lessonsCompleted 1.
- **Entitlement/quota:** plans publik free 600 dtk / premium 18.000
  dtk; subscription free `availableSeconds:600`; reservasi 600 →
  `gemini_live`; reservasi kedua aktif → 409 `SESSION_ALREADY_ACTIVE`;
  heartbeat 200; settle 420 → release 180, sisa 180; ledger berisi
  grant/reserve/settle/release; quota habis → 403 `QUOTA_EXHAUSTED`.
- **Admin:** learner ke 4 endpoint admin → 403 `FORBIDDEN`; admin
  melihat provider per kemampuan (realtime: gemini_live +
  openai_realtime_mini; pronunciation: azure; tts: cartesia); PUT
  api-key → ter-mask `••••9876`, secret tidak muncul di respons/audit;
  **pagar biaya:** budget gemini 1 micro-USD → reservasi jatuh ke
  `openai_realtime_mini`; keduanya 1 → 503
  `PROVIDER_BUDGET_EXHAUSTED`; budget dipulihkan → reservasi jalan
  lagi ke gemini; grant premium → quota 18.000; revoke → kembali free;
  audit log mencatat grant/revoke/rotate/update tanpa secret.
- **Webhook:** tanda tangan salah → 401.

### UI web (API asli, bukan demo)

- **Onboarding 7 langkah → Create account → Home:** register 201,
  draft onboarding terkirim (PUT bentuk kontrak 400 → retry bentuk
  subset 200), bootstrap memuat profil/onboarding/progress/subscription
  asli. Home menampilkan nama user QA, **10 XP** (onboarding), misi
  lesson seed “Saying hello”, skill 0/100, Word of the Day “—”
  (vocabulary belum ada, kosong jujur). Tidak ada angka seed Alex.
- **Sign-in pengguna lama** (setelah fix §4.2) + **reload halaman**:
  sesi pulih lewat refresh token, kembali ke Home data sama.
- **Lesson penuh:** overview → 5 soal → jawaban tercatat dengan catatan
  “scoring happens on the server” → Finish → **+20 XP, total 30,
  streak 1**; attempt/submit lewat fallback subset
  (`POST /lessons/{slug}/attempts` → `POST /attempts/{id}/submit`)
  setelah `complete` kontrak-04 404.
- **Progress** (setelah fix §4.3): 30 XP, 1-day streak, 1 lesson done,
  speaking 0h0m + empty state grafik jujur, skill semua 0.
- **Learn/katalog:** course “English A1 Foundations”, 6 lesson seed,
  lesson selesai bertanda Done, sisanya Available.
- **Profile/Subscription/Plans:** profil + email + Free plan + streak/
  XP asli; usage 0/10 tutor minutes; plans dari server (Free $0/10
  menit, Premium $4.99/300 menit) dengan catatan jujur checkout belum
  tersedia.
- **Error jujur endpoint belum ada:** Assessment center dan Tutor
  menampilkan “Something went wrong — endpoint tidak ditemukan” +
  Try again (bukan tipe/mode karangan); bootstrap endpoint sekunder
  yang 404 (preferences, saved-vocabulary, history, notifications,
  conversations, sessions, assessment results) terdegradasi ke kosong
  + toast peringatan, data inti tetap tampil.
- **API dimatikan:** sign-in menampilkan “Cannot reach the LERIVO
  server…”, tidak ada fallback data contoh.
- Sesudah 6/6 lesson selesai (XP 135), Home menampilkan “All lessons
  completed” + pintu Open assessments.

## 4. Bug ditemukan & diperbaiki (commit terpisah)

### 4.1 Backend tanpa CORS — mobile web mati total · `7f7172a`

Preflight `OPTIONS /v1/auth/login` dari origin web → 405 tanpa
`Access-Control-Allow-Origin`; di browser sign-in diblokir CORS dan UI
menampilkan error offline walau server sehat. Native tidak kena, web
selalu kena. Fix: middleware CORS allowlist persis via env
`CORS_ALLOWED_ORIGINS`; di luar production origin localhost/127.0.0.1
diizinkan untuk dev Expo web; tanpa Allow-Credentials (auth Bearer).
Sekalian: rute tak dikenal/metode salah dari ServeMux kini envelope
error kontrak 04 §1.1 (404 `NOT_FOUND` / 405 `METHOD_NOT_ALLOWED`,
status dipertahankan), bukan plain text `404 page not found`.
+4 tes (`cors_test.go`), README env diperbarui.

### 4.2 Sign-in mobile selalu 400 `unknown field "platform"` · `d0a9350`

Klien mengirim body kontrak 04 §3 `{email,password,deviceName,
platform}`; backend `DisallowUnknownFields` menolak `platform`,
sehingga **pengguna lama tidak bisa masuk sama sekali dari aplikasi**
(register jalan karena tanpa field itu; QA API awal lolos karena hanya
mengirim email+password — pelajaran: uji bentuk body klien persis).
Fix: terima `platform`, lipat ke label device tersimpan
(`LERIVO mobile (mobile)`); respons sesi register/login/refresh kini
membawa `onboardingCompleted` tingkat atas sesuai kontrak.
+1 tes regresi `TestLoginAcceptsMobileContractBody`.

### 4.3 Tab Progress crash blank untuk akun asli · `f258850`

`AreaChart` membaca `pts[0].x` dari seri kosong
(`weeklySpeakingMinutes` tidak dikirim subset) → TypeError, layar
putih total. Fix: empty state jujur “No data yet — your first sessions
will appear here.”, tanpa mengarang titik data. Diverifikasi ulang di
UI + `tsc` bersih.

Tidak ada bug besar lain yang dibiarkan tanpa laporan; sisanya gap
scope/mismatch di §6–§7, bukan crash.

## 5. Screenshot

`apps/mobile/docs/screenshots/qa-backend/` (390×844, API asli):

- `01-auth-create-account.png`, `01-auth-sign-in.png`
- `02-home.png` (10 XP, misi Saying hello)
- `03-lesson-overview.png`, `03-lesson-player.png`,
  `04-lesson-complete.png` (+20 XP, total 30, streak 1)
- `05-progress.png`, `06-catalog.png`, `07-profile.png`
- `08-assessment.png` (error jujur), `09-subscription.png`,
  `09-plans.png`, `10-tutor.png` (error jujur), `11-api-down.png`

## 6. Gap jujur — mismatch kontrak 04 vs subset backend

Adapter mobile menoleransi sebagian, tapi ini utang kontrak nyata:

1. **Auth:** tidak ada social, verify-email (+resend), forgot/reset
   password, daftar/revoke sesi, change-password (semua 404 envelope).
   Respons sesi tanpa `emailVerified` — klien menganggap absen =
   terverifikasi; itu asumsi klien, bukan fakta server. `user` tanpa
   `avatarInitials/locale/estimatedLevel` (klien menormalisasi:
   level selalu tampil **Pre-A1** walau onboarding memilih A1 —
   `selfLevel` tidak pernah menjadi `estimatedLevel`).
2. **Onboarding/preferences:** bentuk subset
   `profile{goal,selfLevel,dailyTargetMinutes,timezone,uiLanguage}`
   vs kontrak `goals[]/experience/interests/…`; interests, pilihan
   notifikasi/mikrofon, dan marketing consent **tidak tersimpan di
   server** (`PATCH /me/preferences` 404; UI menampilkan toast
   “Preferences not saved”). Onboarding bentuk kontrak-04 murni
   ditolak 400, klien yang menyelamatkan lewat retry bentuk subset.
3. **Katalog:** course hanya `{id,title,description,level,version}`,
   lesson `{exercises[]}` tanpa `kind/skill/durationMinutes/xpReward/
   vocabularyIds/blocks`. Angka tampil “5 min · 20 XP · Grammar” adalah
   default klien, kebetulan cocok seed — bukan data server. Tidak ada
   vocabulary, tutor modes/scenarios, FAQs, milestones (404; Word of
   the Day kosong, Achievements masih badge hardcode + “Coming Soon”).
4. **Belajar:** `me/lessons/{id}/start|step|complete`, bookmarks,
   saved-vocabulary, writing-drafts, reports semua 404. Completion
   jalan lewat fallback attempt; step tidak persisten antar-device;
   bookmark/saved tidak tersimpan.
5. **Assessment:** `assessments/types|attempts|results|review` 404 —
   yang ada hanya attempt per-lesson. Placement/skill-check belum
   bisa dikerjakan dari UI; pintu Assessment pun hanya muncul setelah
   semua lesson selesai, padahal placement seharusnya di awal.
6. **Progress:** subset hanya `{xp,streakDays,lessons[],lessonsCompleted,
   activeToday,dailyTargetMinutes,timezone}`. Akibatnya `xpGoal=0`
   (ring selalu 0%), gems 0, menit hari ini/mingguan/bulanan selalu 0
   (daily goal tidak pernah bergerak walau lesson selesai), skill
   semua 0, speaking 0. Jujur sebagai nol, tapi belum mengukur apa pun
   selain XP/streak/lesson.
7. **Subscription/plans:** quota detik vs `usage` menit kontrak;
   plan `premium` vs `pro-monthly/pro-annual`; tanpa
   benefits/limits/tagline (klien mensintesis label); tidak ada
   verify/restore/cancel (restore menampilkan toast jujur, checkout
   dinyatakan belum tersedia di UI).
8. **Voice:** `voice/reservations` bukan `voice/sessions` kontrak —
   tidak ada transport/token ephemera, opening line, hasil/transkrip.
   Mesin quota+pagar biaya terbukti; sesi live belum ada (sesuai PRD
   §6). Layar Tutor masih memakai badge “● Live” padahal modes 404 —
   label itu menyesatkan dan sebaiknya diturunkan sampai tutor
   tersambung.
9. **Admin:** bentuk providers dekat kontrak tapi `apiKeyMasked` vs
   `apiKeyLast4`; tidak ada dashboard, users lookup, content CRUD,
   costs, reports, provider test, MFA admin, admin web UI.
10. **Konvensi:** validasi 422 `UNPROCESSABLE` tanpa `details.fields`
    (pesan tampil, tapi tidak menempel per-field); `Accept-Language`
    diabaikan (pesan server selalu Indonesia, UI Inggris);
    ETag/304 konten tidak ada; Idempotency-Key dihormati di
    submit/reservasi, diabaikan di register/onboarding.

## 7. Di luar QA ini / belum teruji

- Perangkat native (iOS/Android), secure storage asli, izin
  mikrofon/notifikasi OS — QA ini web saja.
- Beban/kinerja (p95), deploy TLS/domain, CI GitHub (belum menjalankan
  repo ini), backup/restore DB.
- Sesi voice live ke provider, pembayaran/store receipt, verifikasi
  email/reset/sosial/MFA — di luar irisan (PRD §6), belum ada yang
  disajikan sebagai fitur.
- Konten seed 30 soal membuktikan pipa, bukan kurikulum.

## 8. Rekomendasi urutan berikutnya

1. Samakan bentuk onboarding + `estimatedLevel` + preferences di
   server (menghapus retry klien dan level Pre-A1 permanen).
2. Endpoint assessment kontrak-04 (types/attempts/results) + pintu
   masuk placement dari Home sejak awal.
3. Progress penuh (menit, xpGoal, seri mingguan, skill evidence) agar
   daily goal dan grafik bergerak dari data asli.
4. Vocabulary + tutor modes/scenarios (menghidupkan Word of the Day
   dan Tutor tanpa badge Live palsu), lalu voice session live di atas
   mesin quota yang sudah terbukti.
5. Verifikasi email + reset password sebelum pengguna nyata mana pun
   (gerbang PRD §4.1).

## 9. Commit QA ini (lokal, tidak di-push)

- `7f7172a` fix(api): CORS untuk Expo web + envelope error rute tak dikenal
- `d0a9350` fix(api): login menerima deviceName+platform kontrak 04
- `f258850` fix(mobile): AreaChart data kosong tidak crash layar Progress
- commit laporan ini + screenshot `qa-backend/`
