# LERIVO Admin Web

Panel admin LERIVO yang terpisah dari aplikasi pengguna.
Framework: **React + Vite + TypeScript** (web murni, terpisah dari
React Native mobile di `apps/mobile`).

Alasan singkat:

- **Type-safe kontrak API** — respons overview/users/providers/audit/support
  didefinisikan sebagai tipe TypeScript (`src/domain/types.ts`), kesalahan
  field tertangkap `tsc --noEmit` (strict), bukan di browser admin.
- **Komponen reusable + modular per fitur** — clean architecture berlapis
  (lihat struktur di bawah), tidak ada file raksasa, komponen tampilan
  hanya menerima props; hooks/services yang memanggil API.
- **Build statis ringan** — `vite build` menghasilkan `dist/` statis
  (HTML+JS+CSS, tanpa server Node) yang bisa di-serve backend Go /
  static host / reverse-proxy mana pun, sama seperti sebelumnya.
- **Anti-XSS bawaan** — teks dari API dirender lewat JSX (escaping
  otomatis React); tidak ada `dangerouslySetInnerHTML` di aplikasi ini.

Halaman: **Login admin, Dashboard, Users, AI Providers, Curriculum, Audit Log, Support.**
Semua angka dan daftar berasal dari API nyata; tidak ada data contoh/karangan.
KPI keempat adalah **Premium aktif, bukan pendapatan**. Kelima provider
termasuk `gemini_text` ditampilkan; OpenAI/Azure/Cartesia dilabeli jujur
**"Adapter belum dibangun"** selama `adapterRegistered=false`.

## Struktur folder (clean architecture, modular per fitur)

```
apps/admin/
  index.html                  entry Vite (shell + meta)
  package.json / tsconfig.json (strict) / vite.config.ts
  src/
    main.tsx                  bootstrap React
    styles.css                tema dark premium (CSS biasa, navy +
                              glow gradien violet-magenta-coral, glass cards)
    app/                      shell: App.tsx (routing hash + topbar),
                              Sidebar.tsx (menu pill gradien + profil admin)
    domain/                   model murni, tanpa fetch/DOM
      types.ts                kontrak API (overview/users/providers/curriculum/audit/support)
      providers.ts            label + status jujur provider, flatten
      curriculum.ts           keadaan level + hitungan file vs DB (murni)
    infrastructure/api/       client HTTP + endpoint per fitur
      client.ts               fetch, token sessionStorage, refresh rotasi
                              single-flight; apiBase.ts resolusi API base
                              (produksi same-origin, override dev saja)
      auth.ts  overview.ts  providers.ts  curriculum.ts  users.ts  audit.ts  support.ts
    features/                 modul per fitur: hook (logika) + page + komponen
      auth/       useAuth.ts, LoginPage.tsx
      overview/   useOverview.ts, overviewModel.ts (pemetaan murni),
                  exportReport.ts, DashboardPage.tsx,
                  components/KpiCard.tsx, components/VoiceChart.tsx
      providers/  useProviders.ts, ProvidersPage.tsx,
                  components/ProviderCard.tsx, components/ProviderHealthList.tsx
      curriculum/ useCurriculum.ts, CurriculumPage.tsx,
                  components/LevelCard.tsx (status/validate/import
                  kurikulum A1–C1, docs/bmad/43-44)
      users/      useUsers.ts, UsersPage.tsx
      audit/      useAuditLog.ts, AuditPage.tsx
      support/    useSupportMessages.ts, SupportPage.tsx
    shared/
      components/ Icon.tsx (ikon+logo SVG), ui.tsx (loading/error/empty,
                  Field, Modal, PlanBadge, UserCell), toast.tsx
      lib/        format.ts (angka/tanggal/USD, helper alias kontrak)
```

Aturan lapisan: komponen tampilan **tidak** fetch dan tidak berisi logika
bisnis — hanya props. Hooks di `features/*` memanggil endpoint
`infrastructure/api/*` dan memetakan domain. `domain/` tidak mengimpor
React/DOM/fetch.

Backend pendukungnya juga modular: handler admin tipis di
`services/api/internal/httpapi/` dengan query/agregasi overview terpisah
di `admin_overview.go` (di luar cakupan folder ini).

## Menjalankan lokal

```bash
cd apps/admin
npm install
npm run dev        # Vite dev server (port bebas, default 5173)
npm run typecheck  # tsc --noEmit (strict)
npm run build      # typecheck + vite build -> dist/ (statis)
npm run preview    # serve hasil build lokal
```

Untuk produksi, serve folder `dist/` dengan server statis/reverse-proxy
apa pun (mis. di belakang TLS, path `/admin/`). `dist/` dan
`node_modules/` tidak dicommit (lihat `.gitignore` lokal).

Routing hash-based (`#/dashboard`, `#/users`, `#/providers`, `#/audit`,
`#/support`) agar static hosting tanpa rewrite rule tetap bekerja.

## API base

- **Default: same-origin** — request pergi ke origin yang sama dengan
  halaman ini (`/v1/...`). Ini mode produksi yang dianjurkan (admin web
  dan API di belakang domain/reverse-proxy yang sama, tanpa CORS).
- **Proxy dev (opsional):** set `VITE_API_BASE=http://localhost:8080`
  di `.env.local`; `vite.config.ts` meneruskan `/v1` ke backend itu
  saat `npm run dev`, jadi tetap same-origin dari sisi browser.
- **Override runtime (hanya build dev):** saat `npm run dev`, query
  `?api=http://localhost:8080` atau field manual di halaman login bisa
  mengarahkan API base ke **localhost saja** (tersimpan di
  `sessionStorage` selama tab terbuka). **Build produksi mengabaikan
  `?api=` dan override tersimpan sepenuhnya** dan selalu same-origin —
  override itu vektor phishing kredensial admin (doc 40 #15, doc 41
  Tahap 0). Logika + tes: `src/infrastructure/api/apiBase.ts`,
  `tests/apiBase.test.ts` (`npm test`).

## Keamanan token

- Access token + refresh token hanya disimpan di **`sessionStorage`**
  (bukan `localStorage`/cookie): hilang saat tab ditutup, tidak persisten.
- Login memverifikasi `role === "admin"` lewat `GET /v1/me`; akun
  non-admin ditolak, sesinya dicabut (`POST /v1/auth/logout`) dan token
  dibuang.
- Saat access token kedaluwarsa (401), app mencoba **satu kali**
  `POST /v1/auth/refresh` (rotasi token, single-flight) lalu mengulang
  request; bila gagal, kembali ke login dengan pemberitahuan.
- Logout memanggil `POST /v1/auth/logout` (mencabut sesi di server)
  sebelum membersihkan token lokal.
- API key provider bersifat **write-only**: dikirim lewat field password,
  field dikosongkan setelah kirim (sukses maupun gagal), tidak pernah
  ditampilkan kembali; yang tampil hanya versi masked dari API.
  Mematikan provider (kill switch) wajib konfirmasi modal.
- Semua teks dari API dirender lewat JSX (escaping React) untuk mencegah
  XSS dari nama/email/pesan pengguna.
- Tetap serve lewat **HTTPS** di produksi; token di `sessionStorage`
  masih bisa dicuri bila ada XSS di origin yang sama, jadi jangan
  campur halaman admin dengan konten pihak ketiga di origin yang sama.

## Kontrak API yang dipakai

| Fitur | Endpoint |
|---|---|
| Login / refresh / logout | `POST /v1/auth/login`, `POST /v1/auth/refresh`, `POST /v1/auth/logout` |
| Verifikasi role admin | `GET /v1/me` (`role`) |
| Dashboard KPI, chart, recent users | `GET /v1/admin/overview?days=7\|14\|30` |
| Provider health + konfigurasi | `GET /v1/admin/providers` |
| Simpan provider | `PUT /v1/admin/providers/{capability}/{providerKey}` |
| Set API key | `PUT /v1/admin/providers/{capability}/{providerKey}/api-key` |
| Daftar pengguna | `GET /v1/admin/users?q=&plan=&limit=&offset=` |
| Grant / revoke Premium | `POST /v1/admin/users/{id}/grant-plan` `{planId, until, reason}`, `POST .../revoke-plan` `{reason}` |
| Status kurikulum | `GET /v1/admin/curriculum/status` |
| Validate / import kurikulum | `POST /v1/admin/curriculum/{level}/validate`, `POST /v1/admin/curriculum/{level}/import` (422 + `details.issues` bila invalid) |
| Audit log | `GET /v1/admin/audit-log?limit=&cursor=` |
| Pesan support | `GET /v1/admin/support/messages?limit=&cursor=` |

Catatan kejujuran status provider: `ready` → **Siap**;
`enabled=false` → **Nonaktif / kill switch**;
`adapterRegistered=false` (selain `text_generation`) → **Adapter belum
dibangun**; `budgetWarning` → peringatan pemakaian ≥80% budget harian.
Nama capability ditampilkan persis dari API (mis. `realtime_conversation`,
`pronunciation_assessment`, `tts_material`, `text_generation`).
