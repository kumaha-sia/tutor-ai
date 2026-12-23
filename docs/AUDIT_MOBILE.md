# Audit Frontend Mobile — LERIVO Starter v2.0

Audit `apps/mobile/` terhadap implementation pack (terutama 12 Mobile dan
14 Contracts), 23 Des 2026. Starter ini jujur soal batas demonya di README
dan IMPLEMENTATION_STATUS — audit ini menilai jaraknya ke produk, bukan
menuduh stub diklaim fitur.

## Kritis (menghalangi integrasi/produksi)

1. **Tidak ada data layer sama sekali.** Nol fetch/API client/DTO; semua
   layar membaca mock hardcoded. Tidak ada satu pun asumsi kontrak
   dokumen 14 yang terwujud (base `/v1`, envelope error
   `code/message/details/request_id`, cursor pagination, idempotency,
   auth header). Integrasi backend berarti membangun lapisan ini dari nol
   dan membongkar mock dari komponen.
2. **Auth dan sesi tidak ada.** Login/register tidak membuat akun, tidak
   ada token storage aman, refresh rotasi, atau logout server — padahal
   dokumen 03/12 mewajibkannya. Onboarding selesai sebelum akun dibuat
   dan hasilnya dibuang, jadi profil learner (04) tidak pernah terisi.
3. **Voice adalah simulasi.** Tidak ada permission mikrofon, capture,
   WebRTC, kredensial ephemeral, transkrip, atau feedback AI — inti
   proposisi produk dan modul 07 belum tersentuh. Indikator "recording"
   tampil tanpa capture nyata; status dokumen sendiri melarang ini di
   produksi.
4. **Keputusan produk belum menyatu:** tiga nama (tutor-ai / AI English
   Companion / LERIVO), dua bahasa UI (kode Inggris vs referensi
   Indonesia), dua persona/level contoh (Alex B1 vs Raka A2). Segmen,
   bahasa UI, dan nama final harus diputuskan sebelum konten dan i18n
   dibangun di atasnya.

## Sedang

5. **Navigasi string bebas** tanpa tipe rute, deep link, back Android,
   atau restorasi; fallback rute asing membuka Settings. Migrasi React
   Navigation (disarankan README sendiri) sebaiknya sebelum layar
   bertambah.
6. **Tidak ada persistensi** tema/preferensi/onboarding; tidak ada
   offline resilience, cache, retry, atau loading/empty/error state
   untuk data backend — semua dituntut dokumen 12.
7. **Kode mati** `Auth`/`Voice`/`Detail` di Screens.tsx menduplikasi
   CompleteFlows; dua file layar raksasa ber-JSX satu baris menyulitkan
   review dan test.
8. **Subscription hanya pilihan lokal** dengan harga contoh dolar;
   tidak ada entitlement/quota/usage (11), verifikasi pembelian, atau
   gerbang fitur Pro. Harga contoh berisiko terbawa ke produksi.
9. **Assessment 3 soal hardcoded** dengan kunci jawaban di client;
   bukan placement adaptif (06) dan melanggar prinsip scoring di server.
10. **Build belum siap rilis:** tanpa bundle id/package, icon/splash
    image, permission, EAS config, OTA, atau matriks device; Expo SDK 52
    perlu dicek kesegarannya saat integrasi dimulai.
11. **Tidak ada test** (unit/komponen/navigasi/aksesibilitas/visual) dan
    tidak ada lint; typecheck satu-satunya gerbang.

## Kecil

12. `baseUrl` deprecated di tsconfig dan alias `@/*` tidak dipakai;
    font brand (Plus Jakarta Sans) belum dimuat; token spacing/radius
    sering dilewati nilai hardcoded; `any` di beberapa style/ikon;
    teks "demo" masih tampil di beberapa Alert (jujur, tapi harus hilang
    bersama integrasinya); aset referensi WebP ikut ter-bundle di repo
    (referensi, bukan aset produksi).

## Yang sudah benar

- Design system token light/dark konsisten dengan brand board; lima tab
  sesuai dokumen 12; komponen dasar (Button/Field/Card/ProgressBar)
  dipakai ulang dan punya state disabled/loading.
- Batas demo dinyatakan eksplisit di README + IMPLEMENTATION_STATUS,
  termasuk larangan indikator recording palsu dan klaim pembayaran
  sebelum verifikasi — sejalan standar kejujuran proyek.
- Struktur folder kecil dan jelas; dependensi minim; TypeScript strict.

## Rekomendasi integrasi pertama

1. Putuskan nama produk, bahasa UI, segmen (menutup kritis 4 dan gap
   dokumen induk).
2. Migrasi navigasi bertipe + hapus kode mati + pisah layar per file,
   sebelum menambah fitur.
3. Bangun data layer dari kontrak 14: client bertipe dari OpenAPI Go,
   envelope error, token storage aman, loading/empty/error state.
4. Irisan vertikal teks pertama: auth nyata (03) → onboarding tersimpan
   sebagai learner profile (04) → katalog kursus (05) → satu lesson
   attempt + assessment satu task_type (06/09) → progress nyata (10).
5. Voice (07) sesudah spike provider: permission, WebRTC, kredensial
   ephemeral, transkrip/feedback; subscription (11) dengan entitlement
   server sebelum harga ditampilkan sebagai penawaran.

## Tambahan audit design system vs dokumen 12/14

- LERIVO masih working brand candidate tanpa legal clearance; nama
  belum final untuk store/bundle.
- Design system mendefinisikan 64 layar, jauh melampaui acceptance
  dokumen 12; sebaliknya barge-in, transcript partial retry, secure
  storage, dan performa startup dituntut 12 tapi tidak eksplisit di
  design system.
- Kontrak yang belum ada untuk frontend: auth header/refresh, transport
  voice, push token/deep link, offline sync/conflict, error-code →
  pesan UI, parameter pagination, model XP/streak/quota/entitlement,
  receipt validation store, kontrak assessment pause/resume, pemisahan
  analytics UI dari domain event backend, locale header, retensi
  audio/consent versioning.
