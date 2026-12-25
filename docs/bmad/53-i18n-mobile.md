# 53 — i18n penuh mobile learner (ID/EN)

Tanggal: 2026-12-26. Scope: hanya `apps/mobile` (+ dokumen ini).
`services/api` dan `apps/admin` tidak disentuh slice ini.

## Keputusan yang diimplementasikan

- UI learner dua bahasa: Bahasa Indonesia / English, bisa diganti
  pengguna dari chip EN/ID di Welcome (sebelum login) dan dari
  Profil → Bahasa dan aksesibilitas.
- Preferensi persisten: lokal (`lerivo.appLanguage` draft) + server
  (preferensi `accessibility.appLanguage` lewat antrean prefs yang
  sudah ada). Urutan default: draft lokal dibaca sebelum render
  pertama, lalu preferensi server dari bootstrap menimpa dan
  disimpan lokal. Jadi perangkat baru mengikuti bahasa akun.
- Materi belajar tetap bahasa Inggris: isi pelajaran/kursus dari
  server, vocabulary + contoh kalimat, frasa pelafalan, prompt tutor,
  dan saran pesan pembuka tutor. Yang diterjemahkan adalah UI chrome
  dan pesan aplikasi.

## Arsitektur

- `src/i18n/strings.ts` — inti: 62 key inti (navigasi, Welcome,
  Home/Learn, auth, pengaturan), `t(key, vars)` dengan interpolasi
  `{v0}`…, `translate(lang, key, vars)`, `tPhrase(english)` untuk
  label yang nilai tersimpan/servernya harus tetap Inggris (topik
  minat, alasan laporan, label opsi onboarding, nama skill/aksen/
  persona, konstanta copy module-level), `localeTag()` +
  `formatNumber()`, dan bahasa aktif module-level
  (`setCurrentLanguage`) yang diset AppContext dari draft lokal,
  bootstrap server, dan setiap toggle. Perubahan bahasa mem-patch
  state aplikasi sehingga seluruh tree render ulang.
- `src/i18n/catalog.ts` — katalog hasil ekstraksi: **1.888 key**
  EN/ID dari semua layar/komponen/state/pesan suara. Total kamus
  **1.950 key per bahasa** (sebelumnya 68 key permukaan utama).
- Ekstraksi dilakukan codemod AST TypeScript (bukan regex) atas
  konteks display yang aman: teks JSX, atribut display
  (title/subtitle/label/placeholder/actionLabel/eyebrow/bubble/
  accessibilityLabel/body/message/…), properti display, argumen
  toast/error, cabang ternary/fallback kalimat, template literal
  berparameter, array label, dan pesan `Error`/voice. Nilai yang
  dikirim ke server (topik, alasan laporan, prefix laporan, opsi
  onboarding) tidak diubah; labelnya diterjemahkan via `tPhrase`.
- `src/data/errorCopy.ts` — seluruh copy error server bilingual
  (kode error, validasi per-field dari pesan server berbahasa
  Indonesia, fallback). Pesan server mentah tetap apa adanya;
  request membawa `Accept-Language` (sudah ada) agar server bisa
  melokalkan kontennya.
- `src/domain/format.ts` — helper copy (validasi, label level,
  usage, hasil asesmen, aturan, honesty label, gate menulis,
  manfaat paket, modul) memakai `t()`; tanggal/waktu memakai
  `localeTag()` (`id-ID` vs `en-GB`, mis. "24 Des 2026" vs
  "24 Dec 2026"), durasi `mnt/j` vs `min/h`. Angka XP memakai
  `formatNumber` (pengelompokan `1.234.567` vs `1,234,567`).
- `src/data/voiceLive.ts`, `httpClient.ts`, `api.ts` — pesan sesi
  suara, offline, dan ekspor bilingual.

## Cakupan layar

Semua 64 layar learner (katalog A1–G13 di `navigation/routes.ts`,
plus LegalDoc) memakai `t()`: onboarding/Welcome, auth, Home,
Learning Path, katalog/detail kursus, overview/konten pelajaran
(grammar/listening/reading/writing/vocabulary), lesson complete,
Tutor home/setup/text/voice ready/active/processing/results,
roleplay, pronunciation, tutor error, assessment
center/instructions/question/pause/result/review, subscription
overview/comparison/checkout/processing/manage/cancellation/usage,
progress/skill/history/milestones, profile/edit/preferences/
appearance/language/notifications/privacy/help/sign-out-delete,
legal (terms/privacy pratinjau diterjemahkan), bottom nav, banner
offline, toast, dan label aksesibilitas ilustrasi.

Audit sisa hardcoded (tes `tests/i18n.test.ts` menegakkannya):
tidak ada kalimat display hardcoded di `src/screens` +
`src/components` di luar daftar pengecualian di bawah.

## Sisa hardcoded yang disengaja

- Materi belajar bahasa Inggris: saran pesan tutor ("Could you help
  me say that more naturally?" dll), giliran demo percakapan,
  contoh kalimat di Welcome ("I would like a coffee…"), kata
  vocabulary chip (confident/although/schedule), dan seluruh konten
  server/seed (judul kursus/pelajaran, soal, definisi, FAQ,
  milestone, nama paket, notifikasi, ringkasan sesi).
- Nilai server/operator: prefix laporan dukungan
  ("Report a content issue"/"Report AI feedback") yang dikomposisikan
  ke pesan dukungan, alasan laporan dan topik minat sebagai nilai
  (labelnya diterjemahkan), nama bahasa/aksen sebagai nilai.
- Konstanta copy module-level (kebijakan perekaman, body jeda
  asesmen, catatan harga, label aksesibilitas ilustrasi) tetap
  string Inggris sumber dan dirender lewat `tPhrase()` agar tidak
  membekukan bahasa saat module dimuat.
- Pesan developer: `Unknown route …`, `useApp must be used within
  AppProvider`.
- Token identik EN=ID yang sah: XP, PRO, EN, Sep/Nov, offline/online,
  Level, Format, Audio/Video, DELETE (konfirmasi ketik), nama brand.

## Batas jujur

- Konten dari server (kursus, pelajaran, FAQ, notifikasi, pesan
  tutor AI, ringkasan) tidak diterjemahkan klien; lokalisasinya
  tanggung jawab server via `Accept-Language`. Di mode demo, seed
  materi tetap Inggris sesuai keputusan materi.
- String yang sudah tersimpan sebagai data (riwayat, ringkasan sesi,
  notifikasi demo, session notice) memakai bahasa saat dibuat;
  mengganti bahasa tidak menerjemahkan ulang data lama.
- Sebagian fragmen hasil ekstraksi adalah potongan kalimat
  (mis. "answered.", "minutes a day: …") karena UI aslinya
  menyusun kalimat dari beberapa node; terjemahannya mengikuti
  fragmen itu dan placeholder plural Inggris (`{v1}` = "s") sengaja
  dihilangkan di ID.
- Belum diuji visual di perangkat fisik; bukti di VM: tsc strict,
  unit test, dan export web (bundle memuat copy ID).

## Tes

- Baru: `tests/i18n.test.ts` (`npm run test:i18n`, masuk rantai
  `npm test`): paritas key ID=EN dan tidak kosong, tidak ada copy
  belum diterjemahkan di luar whitelist token, placeholder ID ⊆ EN,
  interpolasi + pergantian bahasa aktif, `tPhrase`, format
  tanggal/angka/durasi per bahasa, error copy bilingual, setiap
  key `t()` yang dirujuk ada dan setiap layar memakai `t()`, audit
  hardcoded, dan wiring persistensi lokal+server+toggle.
- Asersi grep-source lama yang mengunci literal Inggris di layar
  diperbarui ke key i18n-nya (copy EN tetap ada di katalog):
  pf01, pf02, pf03, pf05–pf15, curriculum, audit46, qa34.
- Hasil 2026-12-26: `npx tsc --noEmit` hijau; `npm test` hijau
  (181 tes, termasuk 10 tes i18n baru); `npx expo export
  --platform web` sukses (bundle JS 1,42 MB, copy ID terverifikasi
  di bundle).

## Menambah copy baru

Tambahkan key ke `catalog.ts` di kedua bahasa (atau key inti di
`strings.ts`), pakai `t('key')` di layar, jangan hardcode kalimat
display. Tes i18n gagal bila key hilang, ID kosong, atau kalimat
display hardcoded baru muncul di layar/komponen.
