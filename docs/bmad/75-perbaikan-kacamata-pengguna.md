# 75 — Perbaikan Kacamata Pengguna (72 + sisa 69)

Tanggal: 2026-12-26. Cakupan: enam perbaikan yang bisa dikerjakan tanpa
mengubah keputusan Juragan dan tanpa keputusan bisnis baru — harga,
kuota, dan trial tidak diubah. Admin tidak disentuh. Keputusan design
dipertahankan: playful violet-coral, Leri 3D, default light, label
"Skor pelafalan", orb tanpa label Speak, Learning Path tanpa label
"Current". Tidak ada commit dari tugas ini; koordinator yang commit.
Perubahan `apps/admin/*`, doc 74, dan sebagian perubahan learner doc 73
di working tree adalah pekerjaan agent lain secara paralel.

## 1. Default bahasa mengikuti locale perangkat (72 P0-1)

- Helper murni `deviceLanguage(locales, timeZone)` di
  `apps/mobile/src/domain/format.ts`: locale perangkat pertama yang
  dilayani menang (`id`/`in` → Indonesia, `en` → Inggris); locale dari
  Indonesia dalam bahasa lain (`jv-ID`, `su-ID`) dan zona waktu
  Indonesia (Jakarta/Makassar/Jayapura/Pontianak) jatuh ke Bahasa
  Indonesia sebagai pasar utama; selain itu Inggris.
- `deviceLanguageSync()` di `AppContext.tsx` membaca
  `navigator.languages` di web dan locale `Intl` di native (tanpa
  dependensi baru). Default awal `appLanguage` tidak lagi `'en'`
  hardcoded, dan bahasa hasil resolusi diterapkan ke `t()` +
  `Accept-Language` sebelum render pertama — jadi register akun baru
  juga menyimpan bahasa yang benar di server (jalur Accept-Language
  yang sudah ada).
- Pilihan tersimpan tetap menang: draft lokal dibaca sebelum render
  pertama (web), preferensi server dari bootstrap menang dan ditandai
  eksplisit, toggle manual ditandai eksplisit. Di native, pilihan
  tersimpan di SecureStore kini direstore async dan menang atas
  default locale, kecuali pengguna sudah toggle di sesi ini atau
  preferensi server sudah tiba lebih dulu.
- Bukti screenshot: Welcome locale `id-ID` tanpa pilihan tersimpan
  tampil Indonesia; locale `en-US` tampil Inggris; locale `id-ID`
  dengan pilihan tersimpan `en` tetap Inggris.

## 2. Legal/FAQ jujur soal checkout Midtrans (72 P0-3)

- Migrasi baru
  `services/api/migrations/0028_legal_faq_checkout_milestone_hari_pertama.sql`:
  - Legal terms + privacy naik `0.1-draft` → **`0.2`**, judul tanpa
    "(draft)". Isi baru menyatakan Premium Bulanan **Rp49.000**/bulan
    dan Tahunan Rp399.000/tahun, checkout halaman aman Midtrans
    (QRIS/e-wallet/virtual account/kartu) **bila dikonfigurasi
    operator**, Premium aktif otomatis setelah pembayaran terkonfirmasi
    terverifikasi, bila belum dikonfigurasi aplikasi menyatakannya dan
    tidak ada pembayaran diambil, grant manual operator hanya sebagai
    jalur dukungan/promosi (bukan satu-satunya jalur), tidak ada
    perpanjangan otomatis, batal tetap aktif sampai akhir periode,
    refund lewat Bantuan dan tercatat. Privacy menambah: tanggal
    lahir untuk age gate 16+, catatan order yang disimpan LERIVO, dan
    nomor kartu/kredensial pembayaran tidak disimpan LERIVO
    (diproses Midtrans).
  - Catatan jujur dipertahankan di baris pertama legal: teks masih
    menunggu persetujuan final sebelum rilis produksi. Menghapus
    status itu adalah keputusan legal Juragan, bukan migrasi ini.
  - FAQ pembatalan (f5) tidak lagi menyebut "checkout is not yet
    available"; FAQ pembayaran baru (f8) menjelaskan cara bayar
    Premium dengan copy yang sama jujurnya.
  - **Idempoten untuk DB lama**: legal hanya diganti bila versinya
    masih `0.1-draft`, FAQ f5 hanya bila jawabannya masih jawaban seed
    basi, f8/milestone `ON CONFLICT DO NOTHING`. Menjalankan ulang
    tidak mengubah apa pun dan tidak menimpa edit operator. Down
    migration mengembalikan nilai seed lama dengan guard yang sama.
- Seed demo mobile diselaraskan (FAQ f8 sama), dan frasa katalog
  ID/EN ditambah untuk jawaban FAQ baru + milestone baru, jadi mode
  Indonesia tidak bocor Inggris untuk label produk ini. Jawaban FAQ
  lama tetap ada di katalog untuk DB yang belum termigrasi.

## 3. Home hari pertama + milestone kemenangan pertama (72 P1-5, P1-7)

- `isFirstDayHome(progress)`: belum ada pelajaran selesai dan belum
  ada menit aktivitas minggu ini (XP onboarding saja tidak dihitung
  aktivitas).
- Hari pertama Home tidak lagi menampilkan ring XP 0%, grafik minggu
  kosong, pill streak 0, kartu daily goal, rekomendasi/assessment
  yang bersaing, quick practice, dan skills kosong. Yang tampil:
  kartu sambutan "Langkah pertamamu mulai di sini" + petunjuk badge,
  **satu ajakan utama** Misi hari ini (Mulai misi), dan Pencapaian
  dengan target berikutnya. Semua kartu metrik kembali setelah ada
  aktivitas nyata. Pill streak kini hanya tampil bila streak > 0.
- Milestone baru target 1 (migrasi 0028 + seed demo):
  **Pelajaran pertama** (`m-first-lesson`, lessons) dan
  **Percakapan pertama** (`m-first-conversation`, conversations),
  tercapai di hari pertama lewat misi pertama atau percakapan tutor
  pertama. Evaluasi milestone server yang sudah ada memberikannya
  tepat sekali dari aktivitas nyata; pengguna lama yang sudah
  melewatinya menerimanya pada evaluasi berikutnya.
- Preview design-review demo `?firstDay=1` (hanya build demo)
  menampilkan keadaan pengguna baru ini untuk screenshot; build API
  tidak terpengaruh.

## 4. "Lanjut bicara" satu ketuk (72 P1-6)

- TutorHome kini punya kartu CTA utama di atas Mode latihan:
  **Lanjut bicara** bila ada setup terakhir di perangkat, **Mulai
  bicara** dengan default masuk akal bila belum ada (Free Talk,
  skenario default mode, difficulty dari level/preferensi, aksen +
  gaya koreksi dari preferensi belajar). Ringkasan setup tampil di
  bawah tombol (skenario · durasi · level · aksen) dan **Atur sesi**
  membuka panel setup lengkap yang lama.
- Setup terakhir disimpan lokal (`lerivo.lastVoiceSetup`) setiap kali
  pengguna memulai voice/text dari ConversationSetup maupun dari
  tombol satu ketuk; parse-nya defensif (`parseLastVoiceSetup`) —
  draft rusak jatuh ke default, tidak pernah menghalangi bicara.
  ConversationSetup untuk mode yang sama juga dibuka dengan pilihan
  terakhir itu. Mode Premium terkunci tetap mengarah ke Paket.
- Batas jujur: setup terakhir tersimpan per perangkat (bukan server),
  jadi perangkat baru mulai dari default.

## 5. Tanggal lahir manusiawi (72 P1-9, 69 m4)

- Form buat akun tidak lagi meminta ketik `YYYY-MM-DD`: tiga field
  **Tanggal / Bulan / Tahun** (urutan Indonesia) dengan auto-advance
  Tanggal→Bulan→Tahun, `autoComplete` birthdate-day/month/year,
  label aksesibilitas per bagian, dan paste tanggal penuh
  (`2008-05-17` atau `17/05/2008`) mengisi ketiganya. Sama di web
  dan native, tanpa dependensi date-picker baru.
- API tetap menerima ISO ketat `YYYY-MM-DD` (`isoFromDobParts`);
  validasi kalender nyata + age gate 16+ yang sama persis berlaku,
  termasuk tanggal mustahil (31-02) dan di bawah 16 tahun.
- Hint privasi diperjelas: hanya untuk memastikan usia 16+, tidak
  ditampilkan ke pengguna lain. Switch attestation 16+ dipertahankan
  (menghapusnya keputusan legal, di luar cakupan).
- Perbaikan sampingan yang ditemukan screenshot: input `Field` kini
  `minWidth: 0` — sebelumnya field sempit di web meluber (placeholder
  Tahun terpotong di tepi).

## 6. Harga Premium di viewport pertama + framing per hari (69 M8, 72 P1-8)

- PlanOverview: grid 4 kartu statistik yang mendorong harga ke bawah
  fold dihapus; urutan kartu kini **Premium Bulanan (hero) → Tahunan
  → Gratis**. Di 390×844 harga Rp49.000/bulan, framing per hari, dan
  manfaat terlihat di viewport pertama (screenshot), CTA mengintip
  di bawahnya.
- Framing jujur dari data plan sendiri (`planPerDayLabel`,
  `planVoicePerDayLabel`): "Setara ±Rp1.633/hari selama 30 hari —
  ditagih Rp49.000 sekali untuk sebulan, **bukan harian**" dan
  "300 menit voice sebulan setara kira-kira 10 menit bicara setiap
  hari". Tahunan: ±Rp1.093/hari, ditagih sekali setahun. Plan gratis
  dan non-IDR tidak diberi framing karangan. Harga/kuota tidak
  berubah; badge "best value" tahunan tetap ada dengan tone yang
  kontras di kartu terang.

## File yang diubah

Mobile: `src/domain/format.ts` (helper doc 75),
`src/state/AppContext.tsx`, `src/screens/{homeLearn,tutor,subscription,auth}.tsx`,
`src/components/ui.tsx` (`inputRef`, `minWidth: 0`),
`src/data/{localDrafts,seed}.ts`, `src/i18n/{strings,catalog}.ts`,
`package.json` (script `test:user75`), tes baru
`tests/userLens75.test.ts` (8 tes), assertion bahasa di
`tests/i18n.test.ts` mengikuti perilaku baru yang sah.
Backend: migrasi `0028_...sql`, tes baru
`internal/httpapi/doc75_test.go`, ekspektasi milestone/FAQ/legal di
`internal/httpapi/waves_test.go` mengikuti seed baru yang sah
(9 milestone, 8 FAQ, legal 0.2).

## Verifikasi (scope persis)

- Mobile: `npx tsc --noEmit` bersih; `npm test` penuh **241/241
  pass** (233 sebelumnya + 8 baru user75), termasuk tes i18n yang
  diperbarui.
- Go: `go vet ./...` bersih; `go test ./... -count=1` dengan
  `TEST_DATABASE_URL` PostgreSQL lokal sementara: **semua paket
  lolos** (curriculum, httpapi, platform, voiceprovider). Tes baru `TestMigration0028Guards` (statis, selalu jalan)
  dan `TestMigration0028OldDatabaseIdempotent` (simulasi DB lama
  pra-0028 → Up dijalankan dua kali → legal 0.2/FAQ/milestone benar,
  edit operator tidak tertimpa) lolos, begitu juga
  `TestWave1CatalogStaticAndMilestones` yang diperbarui.
- Screenshot sesudah: 11 file di `docs/bmad/screenshots-75/`
  (gitignored), build web demo `EXPO_PUBLIC_DEMO_MODE=1`, light,
  390×844, diperiksa visual: Welcome locale device ID/EN + pilihan
  tersimpan menang, Home hari pertama (tanpa metrik nol, satu CTA)
  dan Home normal (metrik kembali), TutorHome Lanjut bicara,
  PlanOverview (harga + per-hari di viewport pertama), CreateAccount
  DOB kosong + terisi (auto-advance terbukti di browser: fokus pindah
  Tanggal→Bulan, nilai 17/05/2008), Milestones (badge hari pertama),
  HelpSupport. Semua tanpa error konsol.
- Belum terverifikasi: perangkat fisik/native (locale native dibaca
  dari `Intl`, DOB dan setup terakhir di native belum diuji di
  device), screen reader sungguhan, dan deploy InstaBox/produksi
  (migrasi 0028 belum dijalankan di sana).

## Gap jujur yang tidak dikerjakan

- Keputusan bisnis/produk dari 72 yang butuh Juragan tetap terbuka:
  speaking sebelum akun, trial Premium, kuota voice gratis 10
  menit/bulan, streak freeze, loop sosial/berbagi, balas support
  admin, alert operator, MFA admin, persetujuan final legal.
- Sisa 69 di luar enam cakupan ini tetap terbuka: haptik/suara
  (M9), hero-card fatigue menyeluruh (M4), badge bottom nav (M10).
- Nama plan demo masih "Pro Bulanan/Tahunan" (seed demo lama; server
  "Premium Monthly/Annual") — tidak diubah agar id demo dan alur
  checkout demo tidak bergeser di luar cakupan.
- Setup voice terakhir per perangkat, bukan tersinkron server.
