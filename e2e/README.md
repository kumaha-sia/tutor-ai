# Suite e2e terpadu LERIVO

Satu perintah menjalankan seluruh stack lokal dan mengujinya ujung ke
ujung — tanpa provider sungguhan, tanpa secret asli, tanpa menyentuh
data produksi:

```bash
bash e2e/run.sh
```

Yang terjadi, berurutan (`e2e/run.sh`):

1. **PostgreSQL portable** di folder kerja `/var/tmp/lerivo-e2e.*`
   (`initdb`/`pg_ctl` dari `E2E_PG_BIN`, PATH, `/usr/lib/postgresql/*/bin`,
   atau `/var/tmp/lerivo-*/pg/bin` di VM; sebagai root dijalankan via
   `nobody` karena Postgres menolak root). Di CI diganti service
   Postgres lewat `E2E_DATABASE_URL`.
2. **Build backend** `api` + `adminctl` + `fakegemini` (Go).
3. **Migrate + seed + impor kurikulum A1–C1 + create admin**
   (`admin@e2e.lerivo.test`, password dummy khusus e2e di `run.sh`).
4. **Fake provider lokal** (`scripts/fake-providers.mjs`) lewat env
   base-url dev/test yang memang disediakan API (diabaikan di
   production): `MIDTRANS_BASE_URL` (Snap create/refund + halaman
   checkout palsu), `EXPO_PUSH_BASE_URL` (push send/receipts),
   `GEMINI_TEXT_BASE_URL` (`generateContent` tutor/writing).
   Voice Live memakai harness bawaan repo `cmd/fakegemini`
   (`GEMINI_LIVE_WS_URL`). Konfigurasi gateway/provider dilakukan lewat
   API admin sungguhan (`scripts/configure.mjs`), bukan SQL langsung.
5. **Build frontend**: `expo export --platform web`
   (`EXPO_PUBLIC_API_URL=/v1`) + `vite build --base=/admin/`, hasil di
   folder kerja — repo tidak dikotori.
6. **Gateway same-origin** (`scripts/gateway.mjs`) meniru
   `deploy/nginx.conf`: learner di `/`, landing statis di
   `/landing/` (langsung dari `apps/landing`, tanpa build), admin di
   `/admin/`, `/v1`
   di-proxy ke API (termasuk upgrade WebSocket voice). Ini wajib karena
   admin build produksi selalu same-origin (`?api=` hanya dev).
7. **Playwright** (Chromium) menjalankan `tests/*.spec.mjs` serial,
   lalu **teardown**: semua proses dimatikan, PG dihentikan, folder
   kerja dihapus (dipertahankan bila gagal atau `E2E_KEEP=1`, log di
   `<work>/logs/`).

Port semuanya dipilih bebas saat jalan; tidak ada port tetap yang
direbut dari proses lain.

## Label tes: jujur soal jalur yang diuji

Klik UI penuh untuk semua fitur rapuh (React Native Web, animasi,
canvas), jadi suite ini kombinasi yang dilabeli eksplisit per tes:

- `[UI]` — browser Chromium sungguhan: klik, isi form, teks tampil.
- `[API]` — HTTP sungguhan ke API lewat gateway yang sama dengan UI.
- `[UI+API]` — keduanya dalam satu tes.

Cakupan per file (urutan nomor = urutan alur, akun learner utama
dibangun bertahap):

| File | Isi |
| --- | --- |
| `00-smoke` | health API, learner web termuat, admin web termuat |
| `01-auth-onboarding` | age-gate 16+ ditolak, register, login salah 401, onboarding, login UI sampai home |
| `02-learn-lesson-assessment` | katalog 5 kursus A1–C1, lesson start→jawab→complete dinilai server (kunci tidak bocor), assessment attempt→submit→hasil+review, tab Belajar UI |
| `03-tutor-voice-writing-vocab` | consent, tutor teks (balasan fake Gemini + bukti panggilan), writing feedback fake, voice availability+sesi+WebSocket tersambung, vocabulary save+adaptive+review SRS, pronunciation/TTS **503 jujur** (Azure/Cartesia belum dikonfigurasi), layar Tutor UI |
| `04-progress-subscription-profile` | progress/history/milestones/skill/quota, tema **light default** (API + luminansi UI), i18n ID/EN, push device+status (token tidak bocor), checkout fake Midtrans→webhook signature salah ditolak→settlement→Premium, inbox notifikasi + push terkirim ke fake Expo, cancel/uncancel, profil UI |
| `05-admin` | support learner→admin, overview, users, providers (key tidak bocor), payments+gateway termasker, curriculum status+validate, analytics, audit log, learner ditolak 403 dari admin, login admin UI + jelajah 9 halaman (termasuk Keamanan) |
| `06-aktivasi-trial-freeze-mfa` | aktivasi 27 Des 2026 (doc 77): Welcome copy trial + speaking tanpa akun tertahan Welcome/401, register langsung trial Premium 7 hari (banner Home, SubscriptionManage tanpa cancel, cancel API 422), trial berakhir (DB `ends_at` digeser) → Free 20 menit sekali tanpa reset/refill di Usage, streak freeze otomatis (DB `daily_activity` kemarin kosong), legal 0.3-draft banner draf, admin MFA on/off penuh lewat UI (secret + TOTP `node:crypto`, recovery codes, layar kode, kode salah/benar, disable, login tanpa kode). Screenshot bukti ditulis ke `docs/bmad/screenshots-77/`; manipulasi DB lewat `helpers/db.mjs` (klien wire Postgres minimal, tanpa psql/dependensi baru) |
| `07-landing-utm` | landing publik `/landing/` (doc 84): hero koreksi Leri + skor 83 + harga Rp49.000/bulan di hero + tanpa testimoni, UTM first-touch tersimpan di localStorage dan tidak ditimpa kunjungan berikutnya, semua CTA meneruskan UTM ke learner `/`, mobile 390px tanpa overflow horizontal, register dengan `attribution` tersimpan di `users.utm_*` + agregat admin analytics per source/campaign (source kosong = langsung), attribution kotor dibuang tanpa menggagalkan register |

Yang **tidak** diklaim suite ini: audio voice dua arah penuh (protokol
PCM/barge-in diuji integrasi Go `voice_test.go`; di sini sesi dibuat dan
WebSocket stream terbukti tersambung lewat gateway), pembayaran/push/
Gemini sungguhan (semua fake lokal), dan klik UI untuk setiap kontrol
(fitur dalam diuji lewat API-nya, UI diuji smoke per area).

## Playwright & browser

Versi dipin persis di `package.json`: `@playwright/test` +
`playwright-core` **1.66.0**. Revisi Chromium bawaan playwright-core
1.66.0 adalah **1259** (`browsers.json`), sama dengan browser VM di
`~/.cache/ms-playwright/chromium-1259` — `playwright.config.mjs`
memakai `executablePath` itu bila ada, jadi di VM tidak ada unduhan
browser besar. Di CI workflow menjalankan
`npx playwright install --with-deps chromium` untuk versi pin yang
sama. Override manual: `E2E_CHROMIUM_PATH=/path/ke/chrome`.

## Env opsional

| Env | Guna |
| --- | --- |
| `E2E_DATABASE_URL` | Postgres yang sudah jalan (CI service); lewati PG portable. DB harus kosong/boleh dikotori. |
| `E2E_PG_BIN` | Folder bin Postgres portable (`initdb`/`pg_ctl`). |
| `E2E_WORK` | Folder kerja (default `mktemp` di `/var/tmp`). |
| `E2E_KEEP=1` | Jangan hapus folder kerja sesudah selesai. |
| `E2E_REUSE_BUILD=1` | Pakai ulang build FE di `E2E_WORK` (iterasi lokal saja; PG data tetap harus segar — hapus `<work>/pgdata` antar-run). |
| `E2E_CHROMIUM_PATH` | Executable Chromium eksplisit. |

Argumen diteruskan ke Playwright, mis.
`bash e2e/run.sh tests/05-admin.spec.mjs` — hati-hati: file selain
`00`/`01` bergantung akun/data dari file sebelumnya, jadi menjalankan
satu file tengah sendirian memang akan gagal login learner.

## CI

Job `e2e` di `.github/workflows/api.yml`: service `postgres:17-alpine`,
setup Go+Node 24, `npm ci` e2e + install Chromium, lalu
`bash e2e/run.sh` yang sama persis dengan lokal
(`E2E_DATABASE_URL` menunjuk service). Artefak kegagalan
(`test-results/`, `playwright-report/`) diunggah bila job gagal.

## Catatan VM

`/var/tmp` di VM adalah tmpfs kecil (2G) dan bisa penuh oleh sisa QA
lain; `run.sh` mengarahkan temp build Go/Metro (`GOTMPDIR`/`TMPDIR`)
ke `~/.cache/lerivo-e2e/` agar link tidak gagal "no space left".
Folder kerja e2e sendiri ±100MB (bin Go + pgdata + build FE) dan
dihapus saat sukses.

Cache Metro di `~/.cache/lerivo-e2e/tmp` persisten antar-run dan
cache key-nya tidak mencakup `EXPO_PUBLIC_*`; karena itu export
learner di `run.sh` selalu `--clear` dan diikuti assertion bahwa
`EXPO_PUBLIC_API_URL` ter-bake di bundle persis `/v1`. Tanpa itu,
transform dari build lain yang berbagi `TMPDIR` (mis. build deploy)
bisa membake URL API asing dan semua tes UI learner gagal "server
tidak dapat dicapai" padahal API sehat (doc 79).
