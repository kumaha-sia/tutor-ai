# 38 — Admin Dashboard LERIVO: dark premium (25 Des 2026, malam WIB)

Peran: Analyst/Architect BMad. Dokumen ini adalah keputusan desain +
arsitektur + stories untuk membangun admin dashboard LERIVO. Dokumen
ini **bukan** bukti implementasi: belum ada kode yang ditulis dari
dokumen ini, belum deploy, dan belum ada klaim selesai.

> **Amendemen 25 Des 2026 (malam, setelah QA doc 39 temuan F1–F6):**
> kontrak diselaraskan dengan perilaku nyata yang terbukti, bukan
> sebaliknya — parameter invalid **422 `UNPROCESSABLE`** (konvensi API
> repo, F1), **Export Report adalah kontrol nyata** pengunduh JSON
> overview (F2), role pengguna biasa **`learner`** (F3), badge
> `gemini_text` **"Siap (teks)"** (F4), panel login berlabel
> **"API server (untuk pengembangan/deploy terpisah)"** (F5), dan
> semantik "Peak day" nol / Active Users dari `daily_activity` (F6).
> Rincian di §1/§2/§5/§6/§7/§9 di bawah.

Sumber yang dicek sebelum menulis:

- Mockup pilihan Juragan:
  `~/workspace/imagine_media/media-generation-alternative-admin-dashboard-ui-0-9fe44f5c-38de-4d6d-9f75-8e2cd6ff864e.webp`
  (dilihat langsung, bukan dari deskripsi teks).
- Audit kesiapan backend:
  `~/workspace/proactivity/lerivo-admin-readiness-2026-12-25/kesiapan-admin-dashboard.md`
  (dicek dari kode lokal `90caa79`, remote `c4ccef5`).
- Rute admin yang sudah terdaftar di
  `services/api/internal/httpapi/server.go` dan field request di
  `services/api/internal/httpapi/admin.go`.

## 1. Keputusan Juragan

Juragan memilih **design dark premium** dari mockup di atas sebagai
arah visual admin dashboard, menggantikan dua mockup sebelumnya
(overview terang + halaman provider) sebagai referensi utama.

Karakter visual yang diambil dari mockup (fidelity spec, bukan mood):

- Latar navy sangat gelap (mendekati `#05071a`–`#0a0d2a`), kartu
  sedikit lebih terang dengan border violet tipis dan glow halus.
- Aksen gradien violet → magenta → coral (konsisten dengan identitas
  LERIVO violet-coral), dipakai untuk menu aktif, grafik, badge
  Premium, dan tombol primer.
- Sidebar kiri gelap dengan logo LERIVO, menu aktif berupa pill
  gradien violet, profil admin di bawah.
- Kartu KPI besar dengan ikon dalam kotak gradien, angka besar,
  sparkline kecil.
- Grafik area gradien violet-coral dengan grid halus.
- Tabel pengguna dengan avatar inisial berwarna, badge plan, status.
- Panel samping kanan untuk status provider.
- Tipografi sans bersih, angka KPI tebal besar, label kecil
  uppercase untuk header tabel.

Yang **tidak** diambil dari mockup (lihat §3 dan §5): angka contoh
(12,847 pengguna, $4,382, latency 142 ms, uptime 99.98%, "Live Now
1,248 learners", dsb.), menu tanpa backend,
pencarian global ⌘K, pemilih tanggal, lonceng notifikasi, kartu
"Voice AI Credits / Upgrade Plan", dan panel "Top Learning Goals".
Semua itu dekorasi mockup; menampilkan versi palsunya dilarang oleh
standar Juragan (tanpa stub/mock/kosmetik disajikan sebagai fitur).

Satu pengecualian yang disahkan amendemen F2: tombol **Export
Report** di topbar Dashboard adalah **kontrol nyata**, bukan dekorasi
— klik mengunduh JSON respons `GET /v1/admin/overview` untuk rentang
`days` yang sedang dipilih (dari cache overview sesi itu bila
rentangnya sama, selain itu fetch baru), dengan nama file
`lerivo-overview-{days}d-YYYY-MM-DD.json`. Isinya persis data API
(totals/daily/recentUsers), tanpa angka tambahan dari UI. Terbukti di
QA doc 39 (unduhan terverifikasi isinya cocok dengan API).

## 2. Tiga koreksi kesiapan (wajib, dari audit kesiapan)

Mockup tidak dibangun apa adanya. Tiga koreksi ini mengikat semua
story di §7:

1. **Premium aktif, bukan pendapatan.** Belum ada tabel pembayaran,
   checkout belum tersedia, entitlement hanya `auto`/`manual_grant`.
   KPI pendapatan dilarang tampil dalam bentuk apa pun (termasuk
   "$0" yang menyiratkan sistem pembayaran ada). Pengganti jujurnya:
   jumlah pengguna Premium aktif dari `entitlements`
   (`totals.premiumUsers` pada kontrak §6.1). Kartu "Est. API Cost"
   tetap boleh karena biayanya nyata dari `provider_daily_spend`,
   dan harus dilabeli estimasi biaya API, bukan pendapatan/biaya
   tertagih.
2. **5 provider, termasuk `gemini_text`.** Provider ter-seed ada
   lima, bukan empat seperti panel mockup: `gemini_live`
   (prioritas 1) + `openai_realtime_mini` (prioritas 2) untuk
   percakapan realtime, `azure_pronunciation`, `cartesia_tts`, dan
   `gemini_text` untuk tutor teks/writing. Halaman AI Providers
   menampilkan kelimanya, dikelompokkan per capability, lengkap
   dengan biaya dan budget masing-masing. Menghilangkan
   `gemini_text` = bug, bukan penyederhanaan.
3. **OpenAI/Azure/Cartesia dilabeli "adapter belum dibangun".**
   Adapter yang benar-benar terdaftar baru jalur Gemini. Status
   setiap provider diturunkan dari field backend `ready`,
   `readyForLive`, `adapterRegistered`; provider dengan
   `adapterRegistered=false` wajib tampil dengan label jujur
   "Adapter belum dibangun" dan tidak boleh tampil
   "Operational"/hijau siap pakai, apa pun isi mockup. Pengecualian
   tunggal (F4): `gemini_text` (`text_generation`) — adapter teksnya
   memang ada di backend meski `adapterRegistered=false`, jadi
   statusnya mengikuti `ready` dari server dan badge siapnya
   berlabel **"Siap (teks)"** agar tidak terbaca siap untuk
   suara/realtime. Tidak ada
   angka latency/uptime karangan: backend tidak menyediakannya,
   jadi tidak ditampilkan.

## 3. Prinsip kejujuran UI (mengikat)

- Setiap angka di layar berasal dari respons API nyata pada sesi
  itu. Tidak ada angka contoh, placeholder, atau fallback diam-diam
  ke data dummy saat API gagal; kegagalan tampil sebagai state
  error dengan tombol coba lagi.
- Setiap kontrol yang terlihat harus bekerja: diklik → memanggil
  API → hasil terlihat / error jujur. Kontrol yang backend-nya
  belum ada tidak digambar sama sekali (bukan disabled "Segera").
- State kosong jujur: 0 pengguna tampil "0" dan tabel kosong dengan
  pesan kosong, bukan baris contoh.
- Secret tidak pernah tampil: API key hanya `••••last4` dari
  backend; UI tidak pernah menerima, menyimpan, atau menampilkan
  key utuh setelah dikirim.

## 4. Arsitektur

### 4.1 Bentuk aplikasi

- **Admin web terpisah di `apps/admin/`**, di samping `apps/mobile`
  yang sudah ada. Bukan bagian dari bundle React Native/web mobile,
  bukan halaman tersembunyi di aplikasi pengguna.
- **Framework: React + Vite + TypeScript** (keputusan Juragan
  25 Des 2026 malam, menggantikan rencana vanilla static; implementasi
  awal vanilla `app.js` sudah dimigrasi penuh dan dihapus). Web murni,
  terpisah dari React Native mobile (`apps/mobile` tidak disentuh,
  tidak ada kode bersama yang memaksa bundle mobile ikut berubah).
  Alasan: (1) type-safe kontrak API — respons overview/users/
  providers/audit/support adalah tipe TypeScript, `tsc --noEmit`
  strict menangkap kesalahan field sebelum runtime; (2) komponen
  reusable (Sidebar/KpiCard/Chart/ProviderCard) dan modul per fitur
  yang jelas, bukan satu file JS raksasa; (3) hasil `vite build`
  tetap **build statis ringan** (`dist/` HTML+JS+CSS tanpa server
  Node) yang bisa dilayani backend Go existing atau static host
  mana pun; (4) escaping JSX React sebagai anti-XSS bawaan untuk
  teks dari API (tanpa `dangerouslySetInnerHTML`). Tanpa CDN dan
  tanpa font/ikon eksternal; dependency hanya react/react-dom +
  tooling build (vite, @vitejs/plugin-react, typescript).
- **Clean architecture, modular per fitur** di `apps/admin/src/`:
  `domain/` (types kontrak + model murni, tanpa fetch/DOM),
  `infrastructure/api/` (client HTTP: token `sessionStorage`,
  refresh rotasi single-flight, API base `?api=` override; endpoint
  per fitur `auth/overview/providers/users/audit/support.ts`),
  `features/{auth,overview,providers,users,audit,support}/`
  (masing-masing hook logika + page + komponen fitur),
  `shared/components/` (UI murni props-only: ikon, loading/error/
  empty, modal, toast) + `shared/lib/` (format), dan `app/`
  (shell/router hash/topbar). Komponen tampilan tidak fetch dan
  tidak berisi logika bisnis; hooks/services yang memanggil API
  client dan memetakan domain. Styling CSS biasa dark premium
  (`src/styles.css`: navy, glow gradien violet-magenta-coral,
  glass cards, sidebar pill gradien) dipertahankan dari versi
  vanilla. Dev server Vite port bebas; proxy `/v1` opsional via
  env `VITE_API_BASE` (`.env.local`), API base runtime tetap bisa
  dioverride `?api=` + `sessionStorage` seperti sebelumnya.
  `dist/` dan `node_modules/` tidak dicommit (`.gitignore` lokal).
- Grafik (area chart + sparkline) digambar sendiri dengan SVG
  dari data `daily[]`; tidak ada library chart.
- Routing hash-based (`#/dashboard`, `#/users`, `#/providers`,
  `#/audit`, `#/support`) agar static hosting tanpa rewrite rule
  tetap bekerja dan refresh di halaman mana pun tidak 404.
- Responsif: sidebar menjadi topbar + menu ringkas di lebar sempit;
  tabel bisa scroll horizontal tanpa memotong kolom aksi. Target
  utama desktop, tapi tidak boleh rusak di lebar 390px.

### 4.2 Backend

- **Backend Go existing** (`services/api`) dipakai apa adanya,
  modular: handler admin tipis di `internal/httpapi/` dengan
  query/agregasi overview terpisah di `admin_overview.go`.
  Endpoint admin yang sudah ada dan langsung dikonsumsi UI:
  - `GET /v1/admin/providers`
  - `PUT /v1/admin/providers/{capability}/{providerKey}`
    (field: `priority`, `enabled`, `model`, `voice`,
    `costPerMinuteMicroUsd`, `dailyBudgetMicroUsd`,
    `onBudgetExceeded`)
  - `PUT /v1/admin/providers/{capability}/{providerKey}/api-key`
    (body `{apiKey}`, terenkripsi, write-only)
  - `POST /v1/admin/users/{id}/grant-plan` (body `{planId, until,
    reason}`)
  - `POST /v1/admin/users/{id}/revoke-plan` (body `{reason}`)
  - `GET /v1/admin/audit-log`
  - `GET /v1/admin/support/messages`
- **Hanya 2 endpoint baru** yang ditambahkan, dengan kontrak persis
  di §6: `GET /v1/admin/overview` dan `GET /v1/admin/users`.
  Keduanya membaca tabel yang sudah ada (`users`, `entitlements`,
  `daily_activity`, `quota_ledger`/`voice_sessions`,
  `provider_daily_spend`); tidak ada migrasi skema baru yang
  direncanakan untuk dashboard ini. Jika implementasi menemukan
  kebutuhan indeks tambahan, itu dicatat sebagai temuan terpisah,
  bukan diam-diam mengubah kontrak.
- Tidak ada endpoint baru lain untuk dashboard ini. Kebutuhan yang
  tidak tertutup kontrak §6 atau endpoint existing berarti
  fiturnya tidak dibangun di gelombang ini (lihat §9).

### 4.3 Auth dan sesi

- Login memakai **`POST /v1/auth/login` existing**; tidak ada jalur
  login admin terpisah. Akun admin dibuat via `adminctl
  create-admin` seperti sekarang.
- Otorisasi memakai **role `admin` di JWT existing** dan middleware
  `admin` yang sudah terdaftar untuk semua rute `/v1/admin/*`.
  UI bukan penjaga keamanan: menyembunyikan menu tidak menggantikan
  penolakan server. Pengguna non-admin yang login harus ditolak
  server (403) pada endpoint admin dan UI menampilkan penolakan
  itu dengan jujur lalu mengeluarkan sesi.
- **Token disimpan di `sessionStorage`** (bukan `localStorage`):
  sesi hilang saat tab ditutup. Token tidak ditulis ke URL, tidak
  di-log ke console, dan dibersihkan saat logout, saat 401, dan
  saat 403 role.
- Refresh token mengikuti mekanisme existing (`POST
  /v1/auth/refresh`) bila UI memakainya; bila tidak, token kedaluwarsa
  mengembalikan admin ke halaman Login dengan pesan sesi berakhir.
  Salah satu perilaku dipilih saat implementasi dan diuji; tidak
  boleh ada keadaan setengah-login yang menampilkan data lama.
- Logout memanggil `POST /v1/auth/logout` existing lalu menghapus
  token dari `sessionStorage` dan kembali ke Login, termasuk bila
  panggilan logout gagal jaringan (sesi lokal tetap dibersihkan,
  kegagalan tidak disembunyikan dari admin).

### 4.4 API key provider

- **Write-only terenkripsi**: key dikirim sekali via
  `PUT .../api-key`, disimpan terenkripsi oleh backend existing,
  dan UI hanya pernah menerima bentuk ter-mask `••••last4`.
- Form key selalu kosong saat halaman dibuka; tidak ada prefill,
  tidak ada tombol "lihat key", tidak ada key di state yang
  bertahan setelah submit (field dibersihkan segera setelah kirim,
  sukses maupun gagal).
- Memasukkan key Gemini produksi lewat halaman ini menggantikan
  langkah manual `set-gemini-key.sh` di InstaBox **setelah**
  dashboard ter-deploy ke sana; sebelum deploy, langkah manual itu
  tetap berlaku dan tidak boleh diklaim sudah hilang (lihat §9).

## 5. Halaman (6, tanpa menu palsu)

Sidebar hanya berisi enam tujuan nyata berikut. Menu mockup yang
tidak punya backend — Voice Sessions, Lessons, Content Library,
Billing & Plans, Analytics, Settings, Help Center — **tidak
dibangun dan tidak digambar**, termasuk sebagai item disabled.

### 5.1 Login

- Form email + password, submit ke `POST /v1/auth/login`.
- Error kredensial salah / jaringan / server tampil apa adanya
  dalam bahasa yang bisa ditindaklanjuti, tanpa membocorkan apakah
  email terdaftar.
- Login berhasil tetapi role bukan admin → pesan penolakan jelas,
  sesi dibersihkan, tidak masuk dashboard.
- Tanpa tautan "lupa password"/registrasi palsu; pemulihan akun
  admin tetap lewat operator (`adminctl`), dan halaman tidak
  menyiratkan sebaliknya.
- Panel pengatur API base di Login wajib berlabel jelas **"API
  server (untuk pengembangan/deploy terpisah)"** (F5), dengan
  keterangan default same-origin untuk pemakaian normal dan bahwa
  login dikirim ke API server yang dipilih — affordance dev ini
  tidak boleh terbaca sebagai bagian alur login biasa.

### 5.2 Dashboard

Sumber data tunggal: `GET /v1/admin/overview?days=14` (§6.1) +
`GET /v1/admin/providers` untuk panel status provider.

- 4 kartu KPI dari `totals`: Pengguna Aktif (hari ini, dengan
  konteks 7 hari), Menit Voice (hari ini / 7 hari), Estimasi Biaya
  API (hari ini / 7 hari, dari micro-USD diformat USD), Pengguna
  Premium Aktif. Total pengguna dan sesi voice hari ini/7 hari
  tampil sebagai angka pendukung yang nyata, bukan delta persen
  karangan: tidak ada "↗ 18.2% vs last 7 days" kecuali dihitung
  dari `daily[]` yang benar-benar diterima, dan bila dihitung,
  rumusnya harus bisa diverifikasi dari data yang sama.
- Grafik aktivitas dari `daily[]`: menit voice dan pengguna aktif
  harian selama rentang `days`, sumbu dan tooltip dari nilai asli;
  hari tanpa aktivitas tampil 0, bukan dilompati/dihaluskan.
- Panel Provider Health ringkas: 5 provider dengan status jujur
  dari `ready`/`readyForLive`/`adapterRegistered` (termasuk label
  "Adapter belum dibangun"), tautan ke halaman AI Providers.
  Tanpa latency/uptime.
- Tabel Pengguna Terbaru dari `recentUsers`: nama, email, role,
  plan, tanggal daftar, terakhir aktif (`lastActiveAt` boleh null
  → tampil "—", bukan tanggal karangan). Tautan "Lihat semua" ke
  halaman Users.
- Pilihan rentang grafik hanya yang didukung kontrak `days`
  (mis. 7/14/30) dan benar-benar mengubah request; tidak ada
  90D/12M kosmetik bila backend tidak melayaninya dalam kontrak.
- Tombol **Export Report** (kontrol nyata, F2/§1): mengunduh JSON
  overview rentang terpilih; gagal fetch tampil sebagai error,
  bukan file kosong/contoh.
- Statistik grafik jujur saat nol (F6): bila semua `voiceMinutes`
  harian 0, "Peak day" tampil **"Belum ada sesi voice"**, bukan
  menunjuk hari pertama rentang seolah ada puncak.

### 5.3 Users

Sumber data: `GET /v1/admin/users` (§6.2) +
grant/revoke existing.

- Tabel: nama, email, role, plan, tanggal daftar, terakhir aktif,
  total menit voice (`voiceMinutesTotal`).
- Pencarian `q` (email/nama), filter `plan`, pagination
  `limit`/`offset` dengan total hasil; semua kontrol benar-benar
  mengubah query dan hasil.
- Aksi per pengguna: Grant Premium (`POST
  /v1/admin/users/{id}/grant-plan` dengan `planId`, `until`,
  `reason`) dan Cabut Premium (`POST
  /v1/admin/users/{id}/revoke-plan` dengan `reason`), dengan
  konfirmasi yang menyebut pengguna sasaran, dan hasil/error
  server ditampilkan. Setelah aksi sukses, baris diperbarui dari
  data server (refetch), bukan diubah optimistis tanpa bukti.
- Inilah halaman yang menutup lubang lama: grant-plan sebelumnya
  butuh ID pengguna yang tidak bisa dicari dari mana pun.

### 5.4 AI Providers

Sumber data: `GET /v1/admin/providers` + dua endpoint PUT existing.

- 5 kartu provider dikelompokkan per capability: `gemini_live`,
  `openai_realtime_mini`, `azure_pronunciation`, `cartesia_tts`,
  `gemini_text` (§2 koreksi 2).
- Per kartu tampil dari data backend: capability, provider key,
  prioritas, enabled (kill switch), model, voice, biaya per menit
  (atau per request untuk `gemini_text` sesuai field backend),
  budget harian, terpakai/tereservasi hari ini, peringatan 80%
  budget, perilaku saat budget habis (`onBudgetExceeded`:
  fallback/reject), key ter-mask `••••last4`, dan status
  `ready`/`readyForLive`/`adapterRegistered` dengan label
  "Adapter belum dibangun" bila `adapterRegistered=false` (§2
  koreksi 3).
- Kontrol yang bekerja: ubah prioritas, kill switch
  (`enabled`), model, voice, biaya, budget harian,
  `onBudgetExceeded` via `PUT .../providers/{cap}/{key}`; ganti
  API key via form write-only (§4.4). Validasi klien meniru batas
  server seperlunya, tapi error server selalu ditampilkan apa
  adanya dan tidak ditelan.
- Setelah simpan sukses, kartu menampilkan nilai dari respons/
  refetch server, bukan hanya nilai ketikan lokal.

### 5.5 Audit Log

Sumber data: `GET /v1/admin/audit-log` existing.

- Daftar mutasi admin tercatat (siapa, kapan, aksi, sasaran)
  sesuai field yang benar-benar dikembalikan endpoint; UI tidak
  mengarang kolom yang tidak ada di respons.
- Tidak ada secret di tampilan; bila respons memuat detail, detail
  ditampilkan apa adanya tanpa membuka key utuh (backend mencatat
  tanpa secret, UI tidak menambahkannya).
- State kosong dan error jujur seperti halaman lain.

### 5.6 Support

Sumber data: `GET /v1/admin/support/messages` existing.

- Daftar pesan support masuk sesuai field respons existing
  (pengirim, waktu, isi), urutan dari server.
- Hanya baca, kecuali endpoint existing memang menyediakan aksi;
  tidak ada tombol balas/tandai-selesai kosmetik bila backend
  tidak mendukungnya.

## 6. Kontrak 2 endpoint baru (persis)

Kontrak berikut mengikat: nama field, struktur, dan tipe tidak
diubah saat implementasi tanpa memperbarui dokumen ini. Kedua
endpoint berada di belakang middleware admin existing (JWT role
`admin`); tanpa token → 401, role bukan admin → 403, konsisten
dengan endpoint admin lain.

Semantik umum:

- Semua timestamp ISO 8601 UTC (RFC 3339). `date` pada `daily[]`
  adalah tanggal UTC `YYYY-MM-DD`.
- "Hari ini" dan jendela 7 hari dihitung server dalam UTC,
  konsisten dengan `provider_daily_spend` existing; UI melabeli
  rentang apa adanya dan tidak menggeser tanggal diam-diam.
- Uang selalu integer micro-USD (`*MicroUsd`); UI memformat ke USD
  untuk tampilan dan tidak membulatkan di data.
- Menit voice adalah angka (boleh pecahan bila sumbernya pecahan);
  UI memformat tampilan tanpa mengubah nilai untuk perhitungan.
- `plan` adalah string plan efektif pengguna saat ini (mis.
  `free`/`premium` sesuai entitlement existing); `role` adalah
  role akun dengan nilai nyata **`learner`/`admin`** (F3; bukan
  `user`).
- Parameter query invalid → **422** dengan kode error
  `UNPROCESSABLE` dan pesan jelas (F1). Ini konvensi API repo yang
  sudah ada di seluruh endpoint (validasi existing memakai 422
  `UNPROCESSABLE`), jadi kontrak dashboard mengikuti konsistensi
  API existing, bukan mengarang 400 khusus dua endpoint ini.
- `activeUsers` (harian maupun totals) bersumber dari tabel
  `daily_activity` — aktivitas belajar tercatat, **bukan**
  registrasi (F6). Hari pendaftaran pengguna baru bisa saja
  `activeUsers=0` bila belum ada aktivitas; pendaftaran tercermin
  di `newUsers`/`recentUsers`, bukan di Active Users. Ini semantik
  sumber data, bukan bug.
- `lastActiveAt` boleh `null` bila pengguna belum pernah aktif;
  field lain tidak null kecuali dinyatakan.

### 6.1 `GET /v1/admin/overview?days=14`

Query: `days` opsional, default 14, bilangan bulat 1–90. Nilai di
luar rentang / bukan angka → 422 `UNPROCESSABLE` dengan pesan jelas
(konvensi repo, F1; bukan diam-diam
di-clamp, agar UI dan server tidak berbeda pendapat soal rentang).

Respons 200:

```json
{
  "generatedAt": "2026-12-25T14:43:34Z",
  "days": 14,
  "totals": {
    "totalUsers": 0,
    "activeUsersToday": 0,
    "activeUsers7d": 0,
    "premiumUsers": 0,
    "voiceMinutesToday": 0,
    "voiceMinutes7d": 0,
    "voiceSessionsToday": 0,
    "voiceSessions7d": 0,
    "estCostTodayMicroUsd": 0,
    "estCost7dMicroUsd": 0
  },
  "daily": [
    {
      "date": "2026-12-25",
      "activeUsers": 0,
      "newUsers": 0,
      "voiceMinutes": 0,
      "voiceSessions": 0,
      "estCostMicroUsd": 0
    }
  ],
  "recentUsers": [
    {
      "id": "…",
      "email": "…",
      "displayName": "…",
      "role": "learner",
      "plan": "free",
      "createdAt": "2026-12-25T14:43:34Z",
      "lastActiveAt": null
    }
  ]
}
```

Aturan isi:

- `daily` berisi tepat `days` entri, satu per tanggal UTC dari
  `days-1` hari lalu sampai hari ini, urut naik; tanggal tanpa
  aktivitas tetap hadir dengan semua nilai 0.
- `totals.activeUsers7d` adalah pengguna unik aktif dalam 7 hari
  UTC terakhir termasuk hari ini (bukan jumlah `activeUsers`
  harian, yang menghitung orang yang sama berulang). Hal yang sama
  berlaku untuk jendela 7 hari pada menit/sesi/biaya: agregat
  jendela, bukan turunan UI.
- `totals.premiumUsers` = pengguna dengan entitlement Premium
  aktif saat `generatedAt` (koreksi §2.1; bukan pendapatan, bukan
  total pernah Premium).
- `recentUsers` = pengguna terdaftar paling baru, urut
  `createdAt` menurun, maksimum 10.
- Biaya adalah estimasi dari `provider_daily_spend` (semua
  provider), dilabeli estimasi di UI.

### 6.2 `GET /v1/admin/users?q=&plan=&limit=&offset=`

Query: `q` opsional (pencarian substring case-insensitive pada
email dan display name), `plan` opsional (filter plan efektif,
mis. `free`/`premium`; nilai tak dikenal → 422), `limit` opsional
default 25, 1–100, `offset` opsional default 0, ≥ 0. Parameter
invalid → 422 `UNPROCESSABLE` dengan pesan jelas (konvensi repo,
F1).

Respons 200:

```json
{
  "users": [
    {
      "id": "…",
      "email": "…",
      "displayName": "…",
      "role": "learner",
      "plan": "free",
      "createdAt": "2026-12-25T14:43:34Z",
      "lastActiveAt": null,
      "voiceMinutesTotal": 0
    }
  ],
  "total": 0,
  "limit": 25,
  "offset": 0
}
```

Aturan isi:

- `total` adalah jumlah seluruh hasil yang cocok dengan `q`/`plan`
  sebelum pagination; `users` adalah irisan
  `[offset, offset+limit)`. Urutan stabil: `createdAt` menurun,
  pemutus seri `id`, agar pagination tidak mengulang/menghilangkan
  baris antar-request.
- `voiceMinutesTotal` adalah total menit voice pengguna sepanjang
  waktu dari sumber settle yang sama dengan overview
  (`quota_ledger`/`voice_sessions`), bukan angka terpisah yang
  bisa berbeda pendapat dengan Dashboard.
- `limit`/`offset` pada respons adalah nilai efektif yang dipakai
  server.

## 7. Stories dan acceptance criteria terukur

Setiap story selesai hanya bila semua AC-nya terbukti di QA §8,
bukan dari membaca kode. "Terbukti" berarti ada bukti yang bisa
ditunjuk: respons API, screenshot halaman nyata, atau hasil tes.

### S1 — Endpoint overview

Sebagai admin, saya melihat agregat nyata LERIVO dalam satu
panggilan.

- AC1.1 `GET /v1/admin/overview` tanpa token → 401; token role
  `learner` → 403; token admin → 200 dengan struktur persis §6.1
  (semua field hadir, tipe sesuai, tanpa field pendapatan).
- AC1.2 `days` default 14; `days=7` → `daily` tepat 7 entri urut
  naik berakhir hari ini UTC; `days=0`, `days=91`, `days=abc` →
  422 `UNPROCESSABLE` (konvensi repo, F1).
- AC1.3 Pada DB seed yang diketahui isinya, setiap angka `totals`
  dan `daily` sama persis dengan hitungan manual dari tabel sumber
  (termasuk hari kosong = 0 dan pengguna aktif 2 hari dihitung 1
  pada `activeUsers7d`).
- AC1.4 `premiumUsers` berubah tepat ±1 setelah grant/revoke
  Premium pada satu pengguna uji, dan tidak berubah oleh pengguna
  Free.
- AC1.5 `recentUsers` maksimum 10, urut `createdAt` menurun,
  `lastActiveAt=null` untuk pengguna yang belum pernah aktif.

### S2 — Endpoint daftar/cari pengguna

Sebagai admin, saya menemukan pengguna untuk grant/revoke tanpa
tahu ID-nya lebih dulu.

- AC2.1 Struktur respons persis §6.2; tanpa token 401, non-admin
  403.
- AC2.2 `q` mencocokkan substring email dan display name secara
  case-insensitive; `q` yang tidak cocok → `users=[]`, `total=0`
  (bukan error).
- AC2.3 `plan=premium` hanya mengembalikan pengguna Premium aktif;
  `plan` tak dikenal → 422 `UNPROCESSABLE`.
- AC2.4 Pagination: dengan >25 pengguna uji, `limit=25&offset=0`
  dan `offset=25` tidak tumpang tindih, gabungannya sama dengan
  `total`, urutan stabil antar dua request berurutan;
  `limit=0`/`101`, `offset=-1` → 422 `UNPROCESSABLE`.
- AC2.5 `voiceMinutesTotal` pengguna uji sama dengan total settle
  voice pengguna itu di DB.

### S3 — Kerangka admin web + Login

Sebagai admin, saya masuk ke dashboard terpisah yang aman secara
sesi.

- AC3.1 `apps/admin` React+Vite+TypeScript: `tsc --noEmit` strict
  bersih dan `vite build` sukses; hasil `dist/` berfungsi dilayani
  sebagai file statis terhadap backend VM, tanpa CDN/font eksternal,
  dan struktur berlapis domain/infrastructure/features/shared/app
  sesuai §4.1 (komponen tampilan props-only, tanpa fetch).
- AC3.2 Login admin valid → masuk Dashboard; password salah →
  pesan error, tetap di Login; login pengguna non-admin → ditolak
  jelas dan tidak ada data admin yang tampil.
- AC3.3 Token hanya di `sessionStorage`: setelah tab ditutup dan
  dibuka lagi, admin harus login ulang; token tidak muncul di URL
  maupun console.
- AC3.4 Logout → kembali ke Login, token terhapus, tombol Back
  tidak menampilkan data dashboard dari cache sesi; request admin
  berikutnya tanpa login → 401.
- AC3.5 Refresh di setiap rute hash (`#/dashboard`, `#/users`,
  `#/providers`, `#/audit`, `#/support`) tetap di halaman itu bila
  sesi valid, dan ke Login bila tidak.

### S4 — Halaman Dashboard dark premium

Sebagai admin, saya melihat keadaan LERIVO hari ini sesuai mockup
dark premium, dengan angka nyata.

- AC4.1 Empat kartu KPI (Pengguna Aktif, Menit Voice, Estimasi
  Biaya API, Pengguna Premium Aktif) menampilkan nilai persis dari
  `totals` respons yang sama; tidak ada kartu/label pendapatan di
  mana pun di DOM.
- AC4.2 Grafik menggambar tepat `days` titik dari `daily[]`
  (termasuk 0), tooltip menunjukkan tanggal dan nilai asli;
  mengganti rentang 7/14/30 mengubah request `days` dan grafik.
- AC4.3 Panel provider menampilkan 5 provider termasuk
  `gemini_text`; provider `adapterRegistered=false` berlabel
  "Adapter belum dibangun" dan tidak berstatus hijau operasional —
  kecuali `gemini_text` (`text_generation`, adapter teks nyata)
  yang mengikuti `ready` server dengan badge "Siap (teks)" (F4);
  tidak ada angka latency/uptime di halaman.
- AC4.4 Tabel Pengguna Terbaru sama dengan `recentUsers` respons;
  `lastActiveAt=null` tampil "—".
- AC4.5 API overview gagal (backend dimatikan/500) → state error
  dengan tombol coba lagi, nol angka contoh tertinggal di layar.
- AC4.6 Perbandingan visual terhadap mockup: latar navy gelap,
  sidebar pill gradien violet untuk menu aktif, kartu KPI
  bergradien, grafik area violet-coral; screenshot desktop dan
  390px dilampirkan pada laporan QA.

### S5 — Halaman Users + grant/revoke

- AC5.1 Tabel, pencarian `q`, filter `plan`, dan pagination
  semuanya mengubah request §6.2 dan hasil sesuai `total`.
- AC5.2 Grant Premium pada pengguna uji (dengan `until` dan
  `reason`) → plan baris menjadi Premium setelah refetch,
  `premiumUsers` di Dashboard naik 1, dan aksi tercatat di Audit
  Log.
- AC5.3 Revoke Premium → plan kembali Free setelah refetch,
  `premiumUsers` turun 1, tercatat di Audit Log.
- AC5.4 Grant/revoke yang ditolak server (mis. `until` lampau)
  menampilkan error server apa adanya dan plan tidak berubah di
  layar.
- AC5.5 Pencarian tanpa hasil menampilkan state kosong jujur,
  bukan baris contoh.

### S6 — Halaman AI Providers

- AC6.1 Lima kartu provider tampil dikelompokkan per capability,
  termasuk `gemini_text` dengan biaya dan budgetnya; tidak ada
  provider yang hilang atau digandakan.
- AC6.2 Setiap kontrol bekerja dan terbukti persisten setelah
  reload halaman: prioritas, kill switch `enabled`, model, voice,
  biaya, budget harian, `onBudgetExceeded`.
- AC6.3 Ganti API key dummy → tersimpan, tampilan hanya
  `••••last4` baru, field form kosong setelah submit, key utuh
  tidak muncul di DOM/console/storage/audit log.
- AC6.4 Provider tanpa adapter berlabel "Adapter belum dibangun"
  dan tidak pernah tampil siap/operasional, termasuk setelah
  key-nya diisi atau `enabled` dinyalakan (status mengikuti
  `adapterRegistered`/`readyForLive` dari server). Pengecualian
  `gemini_text` seperti AC4.3: badge "Siap (teks)" hanya bila
  `ready` dari server benar.
- AC6.5 Peringatan budget tampil saat pemakaian hari ini ≥80%
  budget (dibuktikan dengan budget uji kecil), dan tidak tampil
  di bawah ambang itu.
- AC6.6 Nilai invalid (budget negatif, prioritas bukan angka)
  ditolak dengan error yang terlihat dan nilai lama tetap tampil.

### S7 — Audit Log dan Support

- AC7.1 Setiap mutasi dari S5/S6 muncul di Audit Log dengan aktor
  dan waktu yang benar, tanpa secret.
- AC7.2 Pesan support yang dikirim dari aplikasi pengguna muncul
  di halaman Support dengan pengirim, waktu, dan isi yang sama.
- AC7.3 Kedua halaman punya state kosong dan error yang jujur;
  tidak ada tombol aksi yang tidak didukung backend.

### S8 — Tanpa menu/kontrol palsu

- AC8.1 Sidebar tepat berisi Dashboard, Users, AI Providers,
  Audit Log, Support (+ identitas admin dan Logout). Voice
  Sessions, Lessons, Content Library, Billing & Plans, Analytics,
  Settings, Help Center, pencarian ⌘K, lonceng,
  pemilih tanggal, dan kartu Upgrade Plan tidak ada di DOM.
  (Export Report **ada** dan sah sebagai kontrol nyata — AC8.3.)
- AC8.2 Setiap elemen yang bisa diklik di 6 halaman sudah diklik
  dalam QA dan menghasilkan aksi nyata atau navigasi nyata;
  daftar klik dilampirkan pada laporan QA. Nol kontrol kosmetik.
- AC8.3 Export Report (F2): klik mengunduh file
  `lerivo-overview-{days}d-YYYY-MM-DD.json` yang isinya persis
  respons overview rentang terpilih (totals cocok dengan API);
  bukan file contoh dan bukan kontrol kosmetik.

## 8. Rencana QA adversarial di VM

QA dijalankan di VM terhadap stack nyata (backend Go + PostgreSQL +
hasil build statis `apps/admin/dist`), sebelum klaim apa pun ke Juragan dan
sebelum deploy ke mana pun. Pola mengikuti gerbang kualitas
sebelumnya (doc 29–37): temuan dicatat per tingkat, diperbaiki di
akar, diuji ulang, dan laporan menyebut scope yang benar-benar
diuji — tidak ada klaim "sempurna/bersih" di luar scope itu.

### 8.1 Persiapan

- Stack VM segar dari migrasi existing; `apps/admin` di-build
  (`npm run build`) dan `dist/` di-serve statis; seed terkontrol yang
  diketahui hitungannya: minimal 1 admin, >25 pengguna biasa
  (untuk pagination), campuran Free/Premium, pengguna belum pernah
  aktif, aktivitas dan sesi voice pada beberapa tanggal termasuk
  hari kosong, dan spend provider yang diketahui.
- Catatan hitungan manual seed sebagai oracle untuk AC1.3/AC2.5
  sebelum UI dibuka.

### 8.2 Matriks uji

1. **Kontrak API**: kedua endpoint baru diuji langsung (status,
   struktur, tipe, batas parameter, 401/403/422) termasuk
   parameter sampah, `q` berisi karakter khusus/SQL metacharacter,
   dan `limit`/`offset` ekstrem.
2. **Klik semua kontrol**: setiap tombol, menu, filter, pagination,
   form, dan toggle di 6 halaman diklik satu per satu (AC8.2);
   hasil tiap klik dicatat, bukan diasumsikan.
3. **Alur ujung-ke-ujung**: login admin → Dashboard → cari pengguna
   → grant Premium → cek Dashboard `premiumUsers` → revoke → cek
   lagi; ubah budget/model/kill switch provider → reload → nilai
   persisten; isi key dummy → hanya `••••last4`; kirim pesan
   support dari sisi pengguna → muncul di Support; semua mutasi
   muncul di Audit Log tanpa secret.
4. **Sesi dan keamanan**: token kedaluwarsa di tengah sesi, logout
   lalu Back, tab ditutup-buka, login non-admin, akses langsung
   rute hash tanpa login, key utuh dicari di DOM/console/
   `sessionStorage`/respons API/audit log (harus nol temuan).
5. **State jujur**: DB kosong (0 pengguna selain admin), pencarian
   tanpa hasil, backend dimatikan saat halaman dibuka dan saat
   submit form, respons 500 — semuanya harus tampil sebagai state
   kosong/error, nol angka contoh.
6. **Visual fidelity**: screenshot Dashboard, Users, Providers,
   Audit, Support, Login pada desktop dan 390px, dibandingkan
   berdampingan dengan mockup dark premium; perbedaan yang
   disengaja (3 koreksi §2, tanpa menu palsu) dicatat, perbedaan
   lain adalah temuan.
7. **Regresi**: tes backend existing tetap hijau; endpoint admin
   lama (providers, grant/revoke, audit, support) diuji ulang
   karena UI baru bergantung padanya; aplikasi mobile/web pengguna
   tidak berubah perilaku oleh 2 endpoint baru.

### 8.3 Kriteria lulus

- Semua AC §7 terbukti dengan bukti terlampir (respons, screenshot,
  atau hasil tes), bukan pernyataan.
- Nol temuan kritis/tinggi terbuka; temuan sedang/rendah yang
  tersisa dicatat jujur dengan alasan, bukan disembunyikan.
- Laporan QA menyebut persis scope yang diuji (halaman, viewport,
  alur, jumlah probe) dan yang tidak diuji.

## 9. Batas jujur

- **Belum deploy InstaBox.** Dashboard ini dibangun dan diuji di VM
  dulu. InstaBox masih menjalankan build lama dan deploy tetap
  menunggu izin jaringan SSH; sampai deploy benar-benar terjadi dan
  terverifikasi dari luar, tidak ada klaim dashboard bisa diakses
  publik, dan key Gemini produksi di InstaBox masih menunggu
  langkah manual yang ada.
- **Pembayaran belum ada.** Tidak ada checkout, tabel pembayaran,
  atau pendapatan; Premium hanya dari entitlement
  `auto`/`manual_grant`. Dashboard tidak menampilkan pendapatan,
  Billing, atau Plans, dan grant manual bukan pengganti pembayaran.
- **Adapter OpenAI/Azure/Cartesia belum dibangun.** Ketiganya
  tampil dengan label "Adapter belum dibangun" dan tidak siap
  dipakai, betapa pun lengkap kartu konfigurasinya. Mengisi key
  atau menyalakan `enabled` tidak membuatnya operasional; fallback
  realtime ke OpenAI dan pronunciation/TTS nyata menunggu adapter
  masing-masing dibangun sebagai pekerjaan terpisah.
- **Export Report JSON overview adalah bagian gelombang ini**
  (kontrol nyata, F2/§1/AC8.3) — hanya unduhan JSON respons
  overview dari browser, tanpa endpoint ekspor baru. Ekspor lain
  (CSV, laporan terjadwal/terkirim, ekspor data pengguna) tetap di
  luar gelombang ini.
- Di luar gelombang ini, dan tidak disiratkan ada oleh UI: analitik
  pembelajaran, manajemen konten/lesson, notifikasi
  admin, pencarian global, dan pengaturan umum. Masing-masing butuh
  backend dan keputusan sendiri sebelum digambar di sidebar.
- Dokumen ini sendiri tidak mengubah kode, tidak commit, dan tidak
  membuktikan apa pun tentang implementasi; bukti lahir dari QA §8
  setelah stories §7 dibangun.
