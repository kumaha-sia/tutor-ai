# 73 — Perbaikan Audit Design Learner (69 + 71)

Tanggal: 2026-12-26. Cakupan: FE learner mobile saja (`apps/mobile`).
Backend, admin, default bahasa, Home hari pertama, onboarding DOB, dan
voice setup tidak disentuh. Keputusan Juragan dipertahankan: playful
violet-coral, Leri 3D, default light, label "Skor pelafalan", orb tanpa
label Speak, Learning Path tanpa label "Current". Laporan 69–72 tidak
diubah. Tidak ada commit dari tugas ini; koordinator yang commit.

## Perbaikan per temuan

### Crash & viewport pertama
- **69 C1 WritingLesson crash (React #310)**: `startedAtRef` dan state
  `checkAnswers` dipindah ke atas semua early return; berganti
  `lessonId` mereset keduanya. Layar terbukti render tanpa error konsol.
- **69 M1 katalog nol kursus**: HeroCard dihapus dari CourseCatalog,
  search + tombol Filter sejajar, filter tertutup secara default
  (badge jumlah filter aktif, `accessibilityState.expanded`, grup
  Skill/Level/Topik berlabel saat dibuka, tombol reset). Di 390×844
  terlihat 2 kartu kursus penuh + kartu ketiga mengintip.
- **69 M2 CTA rekam Pronunciation**: hero diciutkan (Leri 160→118),
  tombol Dengarkan + Rekam sejajar di viewport pertama; saat merekam
  tombol yang sama menjadi Stop; bila rekam tidak didukung/demo tombol
  tetap terlihat dalam keadaan disabled jujur dengan alasannya.
- **69 M5 scroll-hint menutupi CTA**: disc chevron diganti fade gradien
  bawah 46px yang berhenti tepat di atas sticky footer
  (`scrollHintPlacement(footerHeight)`), `pointerEvents="none"`, dan
  disembunyikan dari screen reader.

### Kontras (69 M6, 71 K1/K2/K10)
- Tombol primary/destructive disabled tidak lagi putih di gradien pudar
  (±2,15:1); kini surface lavender + teks primary + border kontrol
  (4,9:1 light, 4,8:1 dark). Loading tetap gradien.
- Toast: error `#B42318→#D92D20`, info `#3B3BD6→#7C3AED`, success
  `#065F46→#067647` — semua stop ≥4,5:1 untuk teks putih; posisi turun
  ke `top: 64` agar tidak menimpa judul; toast error tampil 7 detik.
- Gradien dark pembawa teks putih digelapkan ujungnya (primary, hero,
  coral, ring); light default tidak diubah. Badge coral memakai deep
  coral `#D92D20`. Token baru `borderControl #8B7FE8` (3,33:1 di putih,
  4,89:1 di surface dark) untuk border Field/SearchField/Chip — saran
  audit `#B9A8E8` hanya 2,14:1 sehingga tidak dipakai.
- Focus ring web solid 3px (`#7C3AED` light, `#C4B5FD` dark).

### Aksesibilitas (71 A3/B4 + minor)
- `accessibilityRole="header"` pada ScreenHeader, SectionHeader, judul
  HeroCard, judul Welcome, dan headline panel brand desktop; di web
  terbukti render sebagai `[role="heading"]`.
- Fokus web pindah ke heading pertama setiap ganti phase/tab/route
  (render pertama dikecualikan). Terverifikasi di browser: setelah klik
  tab Belajar, `document.activeElement` adalah H1 "Jalur belajarmu".
- `document.documentElement.lang` mengikuti bahasa UI (terverifikasi
  `lang="id"`).
- Reduced-motion mengikuti OS: seed sinkron dari
  `prefers-reduced-motion` di web sebelum render pertama, langganan
  perubahan OS di web (`matchMedia`) dan native
  (`AccessibilityInfo.reduceMotionChanged`); pilihan eksplisit user
  (toggle in-app / preferensi server tersimpan) menang atas OS.
  Confetti, Dialog, dan BottomSheet digerbangi reduced-motion.
- `SwitchRow`: seluruh baris 58dp tappable, role `switch` +
  `accessibilityState.checked`, Switch visual disembunyikan dari
  accessibility tree agar hanya satu kontrol.
- Banner semua tone `accessibilityLiveRegion="polite"`; label state
  PathNode dilokalkan; default cancel Dialog memakai katalog.

### Kebocoran EN di mode ID (69 M3, 71)
- ±140 entri `phrase*` EN/ID ditambahkan ke katalog untuk label produk
  dari seed/server: mode tutor + deskripsi, judul skenario, tipe/
  deskripsi/aturan asesmen, nama/tagline/benefit/limit paket
  (termasuk "300 / bulan"), milestone, FAQ, label device, stat skill,
  fokus pelafalan, Minggu 1–5, target profil (Sehari-hari/Kerja),
  tema profil (Terang/Gelap/Sistem), topik, Filter.
- Label hari dilokalkan: Sen–Min di Progres, kompak Sn/Sl/Rb/Km/Jm/
  Sb/Mg di kartu minggu Home yang sempit.
- "pengucapan" → "pelafalan" di seluruh katalog; `Untimed` hardcoded
  diganti kunci katalog; copy pembatalan diperjelas ("Langgananmu
  tetap aktif. Premium berlanjut."); rail desktop memakai kunci tab
  katalog (Beranda/Belajar/Bicara/Progres/Profil).
- Materi belajar bahasa Inggris (judul/deskripsi kursus, frasa,
  prompt) memang tetap EN dan tidak diterjemahkan.

### Desktop & detail kecil (69 M7/M11/m1/m2)
- Welcome desktop ≥900px tidak lagi menduplikasi logo, Leri besar, dan
  headline yang sudah ada di panel brand; chip bahasa tetap tampil.
- Quick-practice Home: label + sublabel 2 baris, kartu lebih tinggi,
  sub dipersingkat "Dengarkan & rekam" — tidak ada lagi ellipsis.
- Eyebrow/badge minimum 11px (sebelumnya 10px) di HeroCard, IconButton,
  BottomNav; label tab tidak aktif tidak lagi di-opacity.

## File yang diubah (semua di `apps/mobile`)

`App.tsx`, `package.json`, `src/components/{BottomNav,pressable,ui}.tsx`,
`src/data/localDrafts.ts`, `src/domain/format.ts`,
`src/i18n/{catalog,strings}.ts`,
`src/screens/{assessment,auth,homeLearn,onboarding,progressProfile,subscription,tutor}.tsx`,
`src/state/AppContext.tsx`, `src/theme/{ThemeContext,tokens}.ts`,
tes: `tests/design73Learner.test.ts` (baru, 9 tes regresi),
`tests/{checkoutGateway,i18n,qa34Fix}.test.ts` (assertion mengikuti
perilaku baru yang sah), script `test:design73` masuk rantai `npm test`.

Catatan: perubahan `apps/admin/*` dan `docs/bmad/74-*` di working tree
adalah pekerjaan agent lain secara paralel, bukan tugas ini.

## Verifikasi (scope persis)

- `npx tsc --noEmit` bersih.
- `npm test` penuh: **233/233 pass, 0 fail** (termasuk 9 tes baru
  design73 dan tes i18n/qa34/checkout yang diperbarui).
- Screenshot sesudah: 19 file di `docs/bmad/screenshots-73/`
  (gitignored), build web demo `EXPO_PUBLIC_DEMO_MODE=1`, mode ID,
  light, 390×844 dan 1440×900, diperiksa visual satu per satu untuk
  layar kunci: CourseCatalog (≥2 kursus terlihat), Pronunciation (CTA
  Rekam terlihat, disabled jujur di demo), WritingLesson (tidak
  crash), Home (quick-practice utuh, label hari terbaca), TutorHome,
  PlanOverview, AssessmentCenter, HelpSupport, ProfileOverview,
  LanguageAccessibility, SessionSecurity, Milestones,
  ProgressOverview, Welcome mobile + desktop (tanpa duplikasi), Home
  desktop (rail ID), fokus setelah pindah tab, LessonComplete dengan
  emulasi `prefers-reduced-motion`. Semua layar tanpa error konsol.
- Belum terverifikasi: screen reader sungguhan (TalkBack/VoiceOver),
  perangkat fisik, rekaman mikrofon asli (demo tidak punya audio
  server), dan reduced-motion native di device.

## Gap jujur yang tidak dikerjakan

- Temuan di luar daftar eksplisit tugas: PlanOverview harga Premium di
  bawah fold (69 M8), haptik/suara (69 M9), hero-card fatigue
  menyeluruh (69 M4), badge bottom nav (69 M10).
- `tPhrase` hanya menutup frasa produk yang diketahui dari seed/server
  saat audit; label server baru yang belum ada di katalog akan tampil
  EN sampai entri ditambahkan. Perbaikan akar (label terlokalisasi dari
  backend) berada di luar cakupan FE-only tugas ini.
- Default bahasa tidak disentuh sesuai instruksi, meski state awal
  masih `appLanguage: 'en'`.
