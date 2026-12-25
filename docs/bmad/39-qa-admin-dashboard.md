# 39 — QA adversarial admin dashboard LERIVO (25 Des 2026, malam WIB)

QA independen terhadap implementasi dari `38-admin-dashboard-dark-premium.md`.
Tidak ada kode aplikasi yang diubah; artefak QA hanya dokumen ini,
screenshot di `apps/mobile/docs/screenshots/admin-dashboard/`, dan
script sementara di `/tmp`. Tidak commit/push/deploy.

## Cakupan yang benar-benar diuji

Stack nyata di VM, segar dari nol:

- PostgreSQL 17 portable (`~/workspace/tools/postgres`), DB baru,
  migrasi + seed Go API (`services/api`), API di `127.0.0.1:18210`.
- Akun: 1 admin bootstrap (`admin@qa.local`), 6 learner dibuat via
  `POST /v1/auth/register`; `learner1` di-grant Premium via API admin;
  1 pesan support dari `learner2` via API pengguna.
- `apps/admin`: `npm run build` (tsc strict + vite build) bersih,
  `dist/` di-serve `vite preview` di `127.0.0.1:18211`, dibuka dengan
  `?api=http://127.0.0.1:18210`.
- Chromium headless (playwright-core) 1440×900 dan 390×844:
  **94 probe otomatis, 84 lulus, 10 gagal** (9 di antaranya satu akar
  temuan F1; 1 artefak urutan script yang lulus pada retest terisolasi,
  lihat §Token rusak), ditambah probe ekstra XSS + backend mati.
- Screenshot: `login.png`, `dashboard.png`, `providers.png`,
  `users.png`, `audit.png`, `support.png`, `mobile.png` di
  `apps/mobile/docs/screenshots/admin-dashboard/` (biner lokal,
  tidak dicommit).

Yang **tidak** diuji: pagination >25 pengguna (hanya 7 akun),
peringatan budget ≥80% (spend 0), token kedaluwarsa alami 15 menit
(diganti token rusak), deploy InstaBox, perangkat fisik.

## Hasil lulus (bukti)

- **Auth/sesi**: tanpa login → Login tanpa data dashboard; password
  salah → error "Email or password is incorrect", tetap di Login;
  login learner → ditolak eksplisit ("bukan admin (role: learner)"),
  token dibersihkan; admin masuk; logout → Login, token
  sessionStorage terhapus, Back tidak menampilkan dashboard, token
  tidak pernah di URL; refresh di `#/users` tetap di halaman itu.
- **Kontrak API**: overview/users tanpa token 401, token learner 403;
  `days=7/14/30` → `daily` tepat 7/14/30 entri; totals cocok seed
  (`premiumUsers=1`, `totalUsers=7`); tidak ada field
  revenue/pendapatan; `recentUsers` 7 ≤ 10; `q` case-insensitive;
  `q` berisi `' OR 1=1 --` → 200 `total=0` (aman); `plan=premium`
  hanya Premium.
- **Dashboard**: 4 KPI (Active Users, Voice Minutes, Est. API Cost,
  Premium Users "1 dari 7 total pengguna") persis dari API; tidak ada
  revenue/latency/uptime/"Live Now" di DOM; sidebar tepat 5 menu,
  menu palsu mockup (Voice Sessions/Lessons/Billing/Analytics/
  Settings/Help Center/Upgrade Plan) tidak ada; chart SVG ada,
  tombol 7D/14D/30D benar-benar mengubah request `days=` dan status
  aktif; Provider Health 5 baris termasuk Gemini Text, 3 label
  "Adapter belum dibangun"; Recent Users menampilkan learner nyata;
  backend overview di-abort → state error "Gagal memuat data" +
  tombol "Coba lagi", nol angka contoh tertinggal, retry memulihkan
  KPI; Export Report mengunduh JSON overview nyata
  (`lerivo-overview-14d-2026-12-25.json`, totals cocok) — lihat F2.
- **Users**: search topbar → terfilter; search halaman + state kosong
  jujur ("Tidak ada pengguna"); filter plan Premium hanya learner1;
  modal Grant menyebut nama+email sasaran; grant learner3 via UI →
  baris Premium, KPI API 1→2, dashboard tampil 2; revoke via UI →
  KPI 2→1, baris kembali Free.
- **Providers**: tepat 5 kartu (`gemini_live`,
  `openai_realtime_mini`, `azure_pronunciation`, `cartesia_tts`,
  `gemini_text`); label "Adapter belum dibangun" tepat 3
  (OpenAI/Azure/Cartesia), tidak ada "Operational"; edit budget
  gemini_text 5→7,5 USD dan model → persisten di API
  (`dailyBudgetMicroUsd=7500000`) dan tercatat di audit
  (`provider.update`), lalu dikembalikan; budget negatif ditolak
  dengan error terlihat dan nilai lama tetap; kill switch Cartesia
  wajib konfirmasi modal → `enabled=false` di API + status
  "Nonaktif", dinyalakan lagi → `enabled=true`.
- **API key dummy** (`DUMMYKEY-…WXYZ` ke gemini_text): tampil hanya
  `••••WXYZ`, field kosong setelah submit, key utuh **nol** di DOM,
  session/localStorage, console, respons providers, dan audit log.
- **Audit/Support**: halaman Audit menampilkan mutasi + aktor
  `admin@qa.local` tanpa secret; pesan support learner2 tampil utuh;
  pesan support berisi `<script>`/`<img onerror>` tampil sebagai teks
  literal, tidak dieksekusi (XSS aman).
- **Responsif/console**: 1440 dan 390 (dashboard/providers/users)
  tanpa overflow horizontal (`scrollWidth == innerWidth`); nol
  pageerror; satu-satunya console error adalah 401 yang disengaja
  pada probe token rusak.

### Token rusak

Probe utama menandai "token rusak tidak dibersihkan", tetapi itu
artefak urutan script (`goto` hanya mengganti hash tanpa reload,
aplikasi sudah di fase login). Retest terisolasi dengan reload:
`GET /v1/me` 401 → `POST /v1/auth/refresh` 401 → token
access+refresh terhapus dari sessionStorage, halaman Login dengan
pesan "Sesi berakhir atau token kedaluwarsa", tanpa data lama.
**Lulus.**

### Visual vs mockup

`dashboard.png` dibandingkan langsung dengan mockup pilihan Juragan
(`media-generation-alternative-admin-dashboard-ui-0-…webp`): latar
navy gelap, sidebar pill gradien violet-magenta, kartu KPI berikon
gradien + sparkline, grafik area, panel Provider Health kanan, tabel
Recent Users — karakter dark premium tercapai dan dekat dengan
mockup. Perbedaan yang disengaja sesuai §2/§5 dokumen 38: tanpa menu
palsu, tanpa delta persen/latency/uptime karangan, Premium Users
(bukan pendapatan), 5 provider termasuk Gemini Text dengan label
adapter jujur. Angka 0 pada KPI/chart adalah data seed nyata (belum
ada aktivitas voice), bukan placeholder. Mobile 390: sidebar jadi
bar atas ikon, KPI bertumpuk, tidak overflow (`mobile.png`).

## Temuan

Tidak ada temuan kritis/tinggi. Yang terbuka:

| # | Severity | Temuan | Bukti |
|---|---|---|---|
| F1 | Sedang | Parameter invalid mengembalikan **422 UNPROCESSABLE**, kontrak §6/AC1.2/AC2.3/AC2.4 mewajibkan **400**. Pesan errornya jelas dan UI tidak terdampak, tapi AC gagal harfiah. | 9 probe: `days=0/91/abc/-1`, `plan=ngawur`, `limit=0/101/abc`, `offset=-1` semua 422 dengan pesan benar. |
| F2 | Sedang | **Export Report ada di DOM** dan berfungsi (unduh JSON overview nyata), padahal §1/§9/AC8.1 dokumen 38 melarangnya di gelombang ini. Bukan kontrol kosmetik; perlu keputusan: hapus, atau amend dokumen 38 untuk mengesahkannya. | Tombol di topbar dashboard + mobile; download terverifikasi isinya. |
| F3 | Rendah | `role` pengguna biasa adalah `"learner"`, kontrak §6 menyebut `"user"`. UI menampilkan apa adanya. | Respons `GET /v1/admin/users`, pesan penolakan login. |
| F4 | Rendah | `gemini_text` ber-`adapterRegistered=false` di API tetapi UI mengecualikan `text_generation` dari label "Adapter belum dibangun" dan menampilkan badge hijau "Siap" setelah key terpasang. Adapter teks memang ada di backend, jadi yang tidak konsisten adalah field backend-nya; samakan agar status mengikuti satu sumber. | Respons providers vs badge di `dashboard.png`. |
| F5 | Rendah | Panel "API base" + tombol "Pakai API ini" tampil di halaman Login produksi — affordance dev yang memungkinkan mengarahkan login admin ke API lain. Pertimbangkan sembunyikan di build produksi. | `login.png`. |
| F6 | Rendah | "Peak day" saat semua hari 0 menunjuk hari pertama rentang (12 Des 2026) seolah ada puncak; Active Users 0 padahal 6 learner mendaftar hari itu (sumbernya `daily_activity`, bukan registrasi — jujur per sumber, labelnya saja yang bisa membingungkan). | `dashboard.png`. |

## Kesimpulan

**Lulus bersyarat.** Seluruh alur inti (login admin/non-admin,
dashboard KPI/chart/export/search, providers 5 kartu + edit +
key masked + kill switch, users grant/revoke + KPI berubah, audit,
support, logout/refresh/token rusak, 390+1440, console, overflow)
terbukti bekerja terhadap stack nyata, tanpa data karangan dan tanpa
kebocoran key. Syarat sebelum klaim selesai ke Juragan: F1 dan F2
diputuskan/diperbaiki (keduanya keputusan kontrak, bukan kerusakan
fungsi); F3–F6 dicatat sebagai utang kecil. Stack QA dibersihkan
setelah laporan ini; tidak ada commit/push/deploy.
