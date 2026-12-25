# 50 — Audit Kualitas Kode, Tes, dan Deploy Artifact

Tanggal: 26 Des 2026. HEAD diaudit: `a58d9d2`. Read-only terhadap kode:
tidak ada kode diubah, tidak commit. Satu-satunya file yang ditulis audit
ini adalah laporan ini. Suite dijalankan di VM; PostgreSQL 17 portable
sementara (user `nobody`, port 55433, di luar repo) untuk tes integrasi Go,
sudah dimatikan dan dibersihkan sesudahnya. Docker tidak tersedia di VM
(`docker: command not found`), jadi image/compose **tidak** terbukti jalan
di audit ini — hanya dibaca dan di-`bash -n`.

## Ringkasan temuan

| Severity | Jumlah |
|---|---|
| Critical | 0 |
| High | 3 |
| Medium | 9 |
| Low | 6 |
| **Total** | **18** |

Ukuran: 483 file tracked; Go 62 file / 21.733 baris (28 file tes),
mobile `src`+`App.tsx` 16.919 baris, admin `src` 3.839 baris.
TODO/FIXME/XXX/HACK di source tracked: **0**. `any` eksplisit di
mobile+admin: **0**. Itu fondasi yang bersih; masalahnya ada di
gerbang (CI/tes) dan konsentrasi file, bukan di penanda utang.

## Hasil suite persis (VM, 26 Des 2026)

| Suite | Perintah | Hasil |
|---|---|---|
| gofmt | `gofmt -l .` (Go 1.27.5 lokal) | kosong, exit 0 |
| go vet | `go vet ./...` | bersih, exit 0 |
| go test tanpa DB | `go test ./... -count=1 -cover` | exit 0, tapi httpapi coverage **3,2%** (integrasi skip diam-diam), curriculum 43,3%, platform 62,6%, voiceprovider 75,2%, cmd/*+store+fakegemini 0,0% |
| go test dengan DB | `TEST_DATABASE_URL=postgres://lerivo@127.0.0.1:55433/postgres?sslmode=disable go test ./... -count=1 -v` | **exit 1: 98 PASS, 1 FAIL, 0 SKIP** (top-level; httpapi 107,8 dtk di VM yang sedang memikul audit paralel). Gagal: `TestWave2RecoveryWithFakeMail` — lihat H-1 |
| go test gagal diulang | `-run TestWave2RecoveryWithFakeMail -count=1` ×3 | **FAIL 3/3**, pesan sama `waves_test.go:425` |
| mobile typecheck | `npm run typecheck` | exit 0 |
| mobile unit | `npm test` (27 file tes) | **158 pass, 0 fail, 0 skipped**, exit 0 |
| admin typecheck | `npm run typecheck` | exit 0 |
| admin unit | `npm test` (2 file tes) | **11 pass, 0 fail**, exit 0 |
| admin build | `npm run build` | exit 0; JS 280,67 kB (gzip 87,18 kB), CSS 19,68 kB |
| learner web build | `CI=1 EXPO_PUBLIC_API_URL=/v1 npx expo export --platform web` | exit 0; bundle JS 1,18 MB, `dist-web` 5,8 MB |
| deploy shell | `bash -n deploy/{deploy,backup,restore,rollback,_common}.sh` | ok |
| docker/compose | — | **tidak dijalankan**: docker tidak ada di VM |
| npm audit | `npm audit --omit=dev` (admin) | tidak bisa: registry menolak endpoint audit (403 policy), bukan temuan kode |

Catatan insiden lingkungan, bukan temuan kode: percobaan pertama
`go test` dengan DB di `/tmp` gagal 33 tes karena tmpfs `/tmp` 512 MB
penuh (`PANIC: could not write to file "pg_wal/...": No space left on
device`). Diulang dengan data dir di disk workspace: hasil 98/1 di atas.
Angka yang berlaku adalah ulangan itu.

## High

### H-1. Suite Go merah di HEAD: race di tes outbox (atau payload memang belum terhapus saat dicek)

`TestWave2RecoveryWithFakeMail` gagal deterministik di VM ini (full
suite + 3× rerun tunggal): `services/api/internal/httpapi/waves_test.go:425`
"payload outbox harus dihapus sesudah terkirim". Kode produksinya ada:
`auth_recovery.go:551-554` meng-`UPDATE ... payload_ciphertext=NULL`
sesudah `sendMail` sukses. Tesnya yang rapuh: `waitMail(1)`
(`waves_test.go:417`) kembali begitu fake sender dipanggil, lalu tes
langsung query payload (`waves_test.go:420-426`) **tanpa polling/deadline**,
padahal UPDATE penghapus berjalan sesudah sender kembali di goroutine
outbox. Di mesin sibuk urutan itu kalah terus. Ini persis kelas flaky
yang membuat CI tidak dipercaya — dan CI backend (satu-satunya CI)
menjalankan perintah yang sama. Perbaikan arah: polling payload-null
dengan deadline seperti `waitMail`, bukan sleep tetap. Sampai itu
beres, klaim "gerbang kualitas bersih" (`README.md:11`) tidak berlaku
untuk HEAD ini.

### H-2. CI hanya menjaga backend; mobile, admin, deploy, konten tanpa gerbang apa pun

Satu-satunya workflow `.github/workflows/api.yml` terpicu hanya oleh
`services/api/**` dan file workflow itu sendiri (`api.yml:8-15`).
Push yang hanya menyentuh `apps/mobile/**`, `apps/admin/**`,
`deploy/**`, atau `content/**` tidak menjalankan tes/typecheck/build
apa pun di GitHub. Di dalam image pun asimetris: stage admin menjalankan
`npx tsc --noEmit && npx vite build` (`deploy/Dockerfile.web:12`),
stage learner langsung `npx expo export` tanpa typecheck
(`deploy/Dockerfile.web:23`) — error tipe mobile bisa lolos sampai
bundle produksi. Backend CI sendiri bagus (Postgres service +
`TEST_DATABASE_URL`, gofmt, vet, `go test -count=1`), tapi versi
Postgres CI 16 (`api.yml:20`) beda dari deploy `postgres:17-alpine`
(`deploy/docker-compose.yml`), dan tidak ada `-race`, coverage gate,
lint, atau vuln scan di mana pun.

### H-3. Kontrak BE–FE tidak terikat mesin: OpenAPI tanpa schema, satu method hilang, tipe FE salinan tangan

`services/api/openapi/openapi.yaml` (216 baris) hanya berisi path +
summary + kode respons; satu-satunya `components` adalah
`securitySchemes` (`openapi.yaml:214-216`) — tidak ada
`requestBody`/`parameters`/`schemas`/`$ref` sama sekali. Tes kontrak
`TestOpenAPIContractCoversRoutes` (`api_test.go:598-635`) hanya
memeriksa paritas **path**, bukan method apalagi bentuk payload.
Bukti lubangnya nyata: 103 route terdaftar vs 102 operasi
terdokumentasi — `DELETE /v1/auth/sessions`
(`server.go:121`, dipakai mobile `apps/mobile/src/data/api.ts:254`)
tidak ada di OpenAPI (path-nya ada untuk GET, `openapi.yaml:208`,
jadi tes lolos). Tipe kontrak di FE adalah salinan tangan terpisah
(`apps/mobile/src/domain/types.ts` 393 baris,
`apps/admin/src/domain/types.ts` 268 baris) tanpa codegen; drift
field hanya ketahuan runtime/tes integrasi, bukan `tsc`.

## Medium

### M-1. Backend: `httpapi` adalah god-package; SQL hidup di handler

`services/api/internal/httpapi/` = 22 file non-tes / 12.501 baris
dari total Go 21.733, dengan ±426 string SQL dan 20 file mengakses
`s.pool` langsung. Lapisan lain sehat (`platform`, `store`,
`curriculum`, `voiceprovider` terpisah, `fakegemini` harness berlabel
tidak masuk binary API), tapi di dalam httpapi tidak ada batas
domain/service/repository: handler = validasi + otorisasi + SQL +
pemetaan respons. ADR mengakuinya (`services/api/README.md:98-100`,
sqlc "pekerjaan mekanis berikutnya"). File terbesar:
`text_tutor.go` 1.322, `assessment_independent.go` 1.086,
`bootstrap.go` 1.065, `voice.go` 972 baris. Risiko: perubahan skema
menyentuh banyak handler; tes integrasi per-reset skema
(`api_test.go:53-85`) yang menahan ini, bukan struktur.

### M-2. Mobile: god-file layar/state/ui dan mode demo teranyam ke produksi

`src/components/ui.tsx` 2.087, `src/screens/tutor.tsx` 1.972,
`src/screens/homeLearn.tsx` 1.742, `src/screens/progressProfile.tsx`
1.196, `src/state/AppContext.tsx` 1.136, `src/domain/format.ts` 986,
`App.tsx` 735 baris. Admin sebagai pembanding jauh lebih rapi:
file terbesar `styles.css` 404 baris, fitur per folder
(`features/*` hook+page, `domain/` murni, `infrastructure/api/`).
Mode demo mobile bukan stub yang menyamar — gerbangnya eksplisit
(`src/data/config.ts:11-12`, hanya `EXPO_PUBLIC_DEMO_MODE=1|true`,
tanpa fallback seed diam-diam) — tapi 237 referensi `DEMO_MODE` di
12 file produksi plus `mockRepository.ts` (138) + `seed.ts` (304)
ikut terbundle ke web produksi (1,18 MB), termasuk akun demo
berpassword di `src/screens/auth.tsx:25`. Setiap perubahan fitur
harus memelihara dua perilaku; permukaan audit keamanan ikut membesar.

### M-3. Kualitas tes FE: banyak asersi string-source, nol tes render/e2e

Mobile 158 tes hijau, tapi 18 dari 27 file tes memakai
`readFileSync` (41 panggilan) untuk mengasersi isi source sebagai
string — rapuh terhadap refactor sah dan tidak membuktikan perilaku
runtime. Tidak ada tes komponen/render (React Native Testing Library
tidak ada di `apps/mobile/package.json`), tidak ada e2e web/native
di repo. Admin hanya 11 tes dari 2 file (`apiBase`, `curriculumModel`);
client HTTP, hooks, dan halaman admin tanpa tes. Harness mobile juga
mahal: `npm test` mengompilasi 27 file satu-satu lewat rantai script
`test:*` (`apps/mobile/package.json:18`) dan menulis ke
`../../.test-out/` di root repo.

### M-4. "Hijau" tanpa DB menyesatkan; paket kritis tanpa file tes

Tanpa `TEST_DATABASE_URL`, `go test ./...` exit 0 dengan httpapi
coverage 3,2% karena `reset()` men-skip
(`api_test.go:56-58`); peringatan hanya satu baris cetakan
(`api_test.go:35`). CI menutup ini untuk backend, tapi siapa pun
menjalankan suite lokal/agen tanpa DB mendapat hijau palsu.
`internal/store` (migrasi+seed), `cmd/api|seed|adminctl`, dan
`migrations` tidak punya file tes sendiri — hanya ter-cover tidak
langsung lewat reset httpapi dan `TestOpenAPIContractCoversRoutes`.

### M-5. Deploy: image mutable, rollback hanya lokal, systemd tanpa migrasi/health-wait

Semua base image tag bergerak, tanpa digest:
`golang:1.24-alpine` (`Dockerfile.api:3`), `alpine:3.21`
(`Dockerfile.api:11`), `node:24-alpine` + `nginx:1.27-alpine`
(`Dockerfile.web:6,25`), `postgres:17-alpine` (compose). Build yang
sama besok bisa menghasilkan image beda. Rollback bergantung image
tag lama masih ada di mesin yang sama (`deploy/rollback.sh` menolak
bila tidak ada) — tidak ada push ke registry. Unit systemd hanya
`compose up -d` (`deploy/systemd/lerivo.service`) tanpa
migrate/seed/curriculum-import dan tanpa menunggu health; jalur
boot sesudah restore/reboot tidak setara `deploy.sh`. Sisi baiknya
nyata: postgres+api tidak publish port, web bind `127.0.0.1` default,
container api/web `read_only` + `no-new-privileges`, healthcheck di
kedua image, tag SHA + penanda `-dirty`, backup pra-deploy,
checksum+retensi backup, restore menolak target berisi dan menimpa
produksi butuh dua pengaman. Catatan: penanda dirty mengabaikan file
untracked (`deploy/deploy.sh:24`, `--untracked-files=no`) padahal
file source untracked ikut masuk build context — tag bisa mengaku
persis commit padahal isinya tidak.

### M-6. Backup masih satu mesin, tanpa salinan off-site dan alert

Diakui jujur di runbook (`deploy/README.md`, bagian backup/keamanan):
backup di mesin yang sama bukan backup bencana, salinan off-site
otomatis dan alert kegagalan backup belum ada (antrean Tahap 1).
Timer harian 02:30 + `Persistent=true` sudah ada; yang belum adalah
bukti kegagalan terlihat manusia dan salinan keluar mesin. Drill
restore tercatat terverifikasi 26 Des 2026 di runbook — audit ini
tidak mengulang drill (docker tidak ada; mode host tidak dijalankan
agar tidak menyentuh data apa pun).

### M-7. Tidak ada lint/static analysis; 26 `eslint-disable` tanpa eslint

Tidak ada konfigurasi eslint/prettier/biome/golangci-lint/staticcheck
di repo, dan `tsconfig` mobile+admin tidak mengaktifkan
`noUnusedLocals`/`noUnusedParameters`. Akibatnya 26 komentar
`eslint-disable-next-line react-hooks/exhaustive-deps` tersebar tanpa
linter yang menegakkannya — penanda risiko hook basi yang tidak
pernah diverifikasi mesin. `go vet` bersih, tapi dead code
package-level Go dan ekspor TS tak terpakai lolos (lihat L-1).

### M-8. Dokumentasi basi di titik yang dibaca orang pertama

- `README.md:11` "isi kurikulum masih starter A1" — sudah A1–C1
  terimpor (doc 43–45); `README.md:24` "terbaru doc 40" — sudah doc 45
  sebelum audit-audit ini.
- `services/api/README.md:35-36` mencantumkan "admin web UI" dan
  "konten kurikulum final (seed starter A1)" sebagai belum ada —
  keduanya sudah ada; `services/api/README.md:121` seed "6 lesson"
  vs tes mengharapkan 7 (`api_test.go:80`).
- `apps/mobile/README.md:81-89` "Voice transport: typed turns only"
  dan "support messaging has no endpoint yet" — voice live dan
  support sudah terhubung; `apps/mobile/README.md:100` APK terakhir
  v4, padahal v5 sudah diserahkan.
- `apps/admin/README.md` paling mutakhir dan akurat strukturnya.

### M-9. Dependensi: lockfile ada dan dipakai, tapi versi tertinggal dan tak terpantau

Kedua `package-lock.json` lockfileVersion 3, tracked, dan Dockerfile
memakai `npm ci` (`Dockerfile.web:9,17`); `go.sum` tracked. Tidak ada
binary tracked (0 APK/exe/bin). Tapi tidak ada dependabot/renovate
dan audit kerentanan tidak bisa dijalankan dari VM ini. Mobile di
Expo SDK 52 / RN 0.76.5 / React 18.3.1 / TS ~5.3.3 sedangkan admin
React ^19.1 / TS ^5.8.3 / Vite ^6.3.5 (`apps/mobile/package.json`,
`apps/admin/package.json`) — dua generasi toolchain dalam satu repo,
upgrade mobile adalah pekerjaan tersendiri yang belum terjadwal di
artefak mana pun yang diaudit.

## Low

### L-1. Dead code kecil tapi nyata

Ekspor TS tanpa satu pun pemakai (termasuk tes):
`ProgressRing` (`apps/mobile/src/components/ui.tsx:1187`),
`TutorAvatar` (`ui.tsx:1247`), `BottomSheet` (`ui.tsx:1772`),
`legalDocs` (`apps/mobile/src/data/seed.ts:301`).
`SCREEN_CATALOG` (`apps/mobile/src/navigation/routes.ts:114`) hanya
disebut di komentar. Go: `fmtErr` (`server.go:649`) tidak pernah
dipanggil. Di luar itu tidak ada file source yang tidak terimpor
selain `*.d.ts`.

### L-2. Tidak ada `.gitignore` root; 880 MB screenshot untracked mengotori status

Root repo tanpa `.gitignore`; `.test-out/` (hasil `npm test` mobile)
dan `apps/mobile/docs/screenshots/**` untracked tidak ter-ignore
(`git check-ignore` kosong untuk keduanya), sementara
`deploy/.env` dan `deploy/backups/` ter-ignore dengan benar.
Saat audit: 28 entri untracked, folder screenshot mobile ±880 MB —
risiko `git add .` tidak sengaja dan status yang tidak terbaca.
`.dockerignore` sudah benar mengecualikan screenshots/node_modules/
dist/.env dari build context.

### L-3. Screenshot tracked membebani repo

107 PNG tracked, ±40 MB working tree tracked, `.git` 63 MB.
Bukti visual memang kebiasaan proyek ini, tapi screenshot QA lama
(`docs/bmad/screenshots-fe-22/`, `screenshots-qa-23/`,
`apps/mobile/docs/screenshots/qa29-*` dst.) tidak pernah diprune;
clone dan push bundle ikut membayar.

### L-4. `tsconfig` admin tidak mencakup tes

`apps/admin/tsconfig.json:1` `"include":["src","vite.config.ts"]` —
`npm run typecheck` dan build tidak memeriksa `tests/`. Tes admin
jalan lewat type-stripping Node 24 (`node --test tests/*.ts`),
yang tidak melakukan typecheck.

### L-5. Stub/mock tersisa: hanya yang berlabel, plus harness fake

Tidak ditemukan stub/ComingSoon/"Segera" yang menyamar jadi fitur.
Yang ada: mock demo mobile tergerbang eksplisit (M-2),
`internal/fakegemini` + `cmd/fakegemini` harness tes berlabel dan
tidak diimpor binary API, label jujur "Adapter belum dibangun" untuk
provider tanpa adapter di admin. Ini sesuai standar proyek; dicatat
agar tidak disalahbaca sebagai temuan.

### L-6. Kebersihan kecil

Satu `console.error` sah di error boundary (`apps/mobile/App.tsx:634`).
`apps/mobile/package.json` versi 2.0.0 vs admin 0.1.0 tanpa skema
versi rilis bersama. Nama file tes mengikuti nomor audit
(`qa29*`, `pf01*`–`pf15*`) — mudah ditelusur ke doc-nya, tapi
makna tes tidak terbaca dari nama bagi orang baru.

## Yang sudah kuat (jangan dirusak saat memperbaiki)

- Backend CI dengan Postgres nyata dan penolakan skip diam-diam di CI.
- Deploy: secret tidak dicetak skrip, `require_var` menolak
  placeholder, password Postgres divalidasi charset URL-safe,
  backup `chmod 600` + sha256 + verifikasi `pg_restore --list`,
  restore dua pengaman, rollback jujur soal migrasi forward-only.
- Admin: clean architecture per fitur yang benar-benar diikuti,
  file kecil, domain murni, produksi same-origin dipaksa dan dites.
- Mobile: `strict` TS, nol `any`, nol TODO, data layer terpusat
  (fetch hanya di `src/data/httpClient.ts`), demo tidak pernah
  fallback diam-diam.
- OpenAPI path-parity dites; tinggal naik kelas ke method+schema.

## Urutan perbaikan yang disarankan

1. H-1: polling deadline di tes outbox; buktikan `go test` hijau
   dengan DB 3× berturut-turut.
2. H-2: workflow CI untuk mobile+admin (typecheck+test+build) dan
   deploy/content (bash -n, compose config, curriculum validate);
   tambah `tsc --noEmit` ke stage learner Dockerfile.web.
3. H-3: lengkapi OpenAPI method yang hilang, naikkan tes kontrak ke
   paritas method; putuskan codegen tipe FE atau schema bersama.
4. L-2/M-5: `.gitignore` root (`.test-out/`, screenshot QA) dan
   penanda dirty yang menghitung untracked source.
5. M-7/L-1: lint minimal (eslint + react-hooks, staticcheck) dan
   `noUnusedLocals`; hapus dead code L-1.
6. M-8: segarkan tiga README; M-3: ganti asersi string-source
   bertahap ke tes perilaku; M-5/M-6: pin digest image, registry,
   backup off-site + alert sebelum rilis publik.
