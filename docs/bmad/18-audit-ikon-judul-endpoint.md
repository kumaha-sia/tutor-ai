# 18 — Audit ikon kosong, judul terpotong, endpoint 404 saat create akun

Tanggal: 24 Desember 2026. Temuan Juragan dari HP fisik sesudah APK
perbaikan blank-startup (doc 17) dipasang: (1) semua ikon kosong,
(2) judul onboarding terpotong "What would you like to ach…",
(3) notifikasi endpoint tidak ditemukan saat create akun padahal
berhasil masuk. Arahan: analisa, perbaiki, audit semuanya, bereskan
implementasinya.

## Akar masalah

1. **Ikon kosong.** Komponen `@expo/vector-icons` me-render
   `<Text/>` kosong sampai `Font.loadAsync` font ikon selesai.
   Font Ionicons sebenarnya ada di APK (terbukti hash-nya sama
   dengan `Ionicons.ttf` di node_modules), tapi hanya dimuat
   runtime — jalur yang sama yang macet untuk font teks di doc 17.
   Di HP Juragan load runtime itu tidak pernah selesai, jadi semua
   ikon kosong selamanya. Perbaikan: font ikon di-embed native via
   config plugin expo-font (`assets/fonts/ionicons.ttf`, family
   `ionicons` persis yang dicari komponen), sehingga
   `Font.isLoaded('ionicons')` langsung true; `Ionicons.font` juga
   ikut `useFonts` di App.tsx untuk web.
2. **Judul terpotong.** `ScreenHeader` memaksa `numberOfLines={1}`
   — satu-satunya pemotongan teks di seluruh mobile (audit grep).
   Judul kini wrap, judul panjang turun satu ukuran font.
3. **Endpoint 404.** `fetchBootstrap` sesudah register/login
   memuat 7 endpoint sekunder yang belum ada di backend
   (preferences, saved-vocabulary, notifications, history,
   assessment results, conversations, auth sessions); kegagalannya
   ditampilkan sebagai toast "endpoint tidak ditemukan". Bukan
   ditelan: endpoint-nya diimplementasikan nyata (migrasi 0004:
   `user_preferences`, `vocabulary_items` + `saved_vocabulary`,
   `notifications`, `lesson_bookmarks`, `writing_drafts`,
   `content_reports`; history dari `xp_ledger`, results dari
   attempts scored, conversations dari voice sessions + transkrip,
   sessions dari `auth_sessions`). Kelas yang sama yang sudah
   dipanggil mobile sekalian dibereskan: katalog vocabulary,
   bookmarks, writing drafts, reports, mark-notification-read,
   revoke session (sesi saat ini ditolak 422).

## Bukti

- Tes Go baru `TestBootstrapEndpointsAfterRegister`: semua rute
  bootstrap 200 untuk learner baru + round-trip preferences dan
  saved vocabulary + sesi saat ini ter-mark dan tidak bisa dicabut.
  Suite Go penuh hijau (PostgreSQL lokal), gofmt/vet bersih.
  Tes lama `TestUnknownRouteErrorEnvelope` memakai
  `/v1/me/preferences` sebagai contoh rute tak dikenal — diganti
  rute yang benar-benar tidak ada.
- Backend perbaikan ter-deploy ke InstaBox (binary baru, migrasi
  0004 + seed jalan, service restart, health ok). Verifikasi dari
  luar: register 201 lalu 12 endpoint bootstrap/katalog semua 200.
- Mobile: tsc strict bersih, tes startup + voice hijau.

## Sisa 404 yang disengaja (gap jujur, bukan toast palsu)

Endpoint yang mobile panggil tapi memang belum dibangun dan hanya
muncul saat fitur itu dibuka (error jujur di layarnya, bukan saat
create akun): auth verify-email/forgot/reset/change-password,
`/me/data-export`, `/me/subscription/cancel`, DELETE `/me`,
`/assessments/types` + attempts assessment mandiri, `/milestones`,
`/faqs`, POST `/conversations` + messages (tutor teks),
`/writing/feedback`, lesson start/step/complete gaya kontrak 04
(alur lesson yang jalan memakai attempts). Ini antrean slice
berikutnya, bukan ditambal mock.

## Gap

- Ikon di HP fisik belum terbukti sampai APK baru dipasang Juragan;
  yang terbukti font ikon ter-embed di APK dan jalur render-nya
  tidak lagi bergantung load runtime.
- APK dan font `.ttf` biner lokal; snapshot konektor hanya teks.

## Konvensi nama file APK (24 Des 2026)

Juragan: mengunduh APK bernama sama dengan yang lama membuat nama
berubah di belakang ekstensi dan harus rename manual. Konvensi
tetap mulai sekarang: setiap APK yang diserahkan bernama unik
berversi naik, pola `lerivo-preview-YYYY-MM-DD-vN.apk`, N naik
satu setiap penyerahan APK baru (tidak pernah memakai ulang nama
lama). APK perbaikan ikon/judul/endpoint ini adalah v4:
`apps/mobile/dist/lerivo-preview-2026-12-24-v4.apk`, salinan
persis `lerivo-preview.apk` tanpa rebuild, SHA-256 sama
`9d8cd2bf269ab36e1cd605b36e6f006bbf0fa72192f80cc2ad01b541508d78e6`.
Build berikutnya v5, dan seterusnya.
