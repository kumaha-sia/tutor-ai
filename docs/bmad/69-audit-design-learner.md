# 69 — Audit Design UI Learner LERIVO (BMad UX Designer)

Tanggal: 26 Des 2026. HEAD `429247c`. **Read-only kode**: tidak ada kode
diubah, tidak commit. Yang ditulis hanya laporan ini + screenshot bukti
di `docs/bmad/screenshots-69/` (gitignored, bukti lokal).

## Metode & cakupan bukti

- Export web demo (`EXPO_PUBLIC_DEMO_MODE=1`, output `/tmp`) lalu capture
  Playwright Chromium **103 screenshot**: semua 64 layar katalog A1–G13
  (+ VocabularyReview, LegalDoc) di 390×844 light ID; 12 layar dark 390;
  13 layar 1440×900 light + 4 dark; 8 layar EN 390. Semua 64 layar
  dilihat (individual + contact sheet), bukan sampel.
- Metrik DOM per capture: overflow horizontal, teks <11px, target sentuh
  <40px, console error. Kontras dihitung dari token `src/theme/tokens.ts`.
- Baca kode: `App.tsx`, `src/components/{ui,BottomNav,pressable}.tsx`,
  `src/screens/*.tsx`, `src/theme/tokens.ts`, `src/navigation/routes.ts`.
- Catatan jujur: capture memakai seed demo, bukan kurikulum impor A1–C1;
  AssessmentQuestion tampil sebagai empty-state jujur di preview, jadi UI
  soal dinilai dari kode + AnswerReview/Result. Native (Android/iOS)
  tidak diuji; penilaian 390 adalah web phone-width.
- Benchmark (Duolingo/Speak/ELSA/Linear) dari pengetahuan umum, **bukan**
  riset live.

## Keputusan Juragan — terverifikasi utuh, tidak diubah audit ini

Playful premium violet–coral ✓, 3D Leri cutout asli di mana-mana ✓,
default light ✓ (`tokens.ts:10`), label **"Skor pelafalan"** ✓,
bottom nav orb mic terangkat **tanpa label Speak** ✓
(`BottomNav.tsx:163`), Learning Path **tanpa label "Current"** ✓
(node aktif = ukuran/halo/bounce + bubble Leri).

## Skor per area (/10)

| Area | Skor | Alasan ringkas |
|---|---|---|
| Brand & emosi playful 16+ | **8,5** | Identitas kuat, Leri 3D konsisten, tidak kekanak-kanakan |
| Splash/Welcome/Onboarding | 8,0 | Welcome kelas atas; onboarding jelas, dots tanpa angka |
| Auth (B1–B7) | 7,5 | Bersih; DOB ketik manual, form panjang tanpa progres |
| Home (C1) | 7,5 | Misi hari ini fokus; kartu quick-practice terpotong, badge ramai |
| Learning Path (C2) | 8,0 | Trail playful terbaik di app; label node sempit, desktop sepi |
| Katalog/Kursus/Pelajaran (C3–C12) | 6,5 | Katalog 0 kursus di viewport pertama; Writing crash (C1) |
| Tutor & Voice (D1–D8, D10) | **8,5** | VoiceActive setara Speak/ELSA; setup bertingkat jelas |
| Pronunciation (D9) | 6,5 | CTA rekam di bawah fold, dinding teks penjelasan |
| Assessment (E1–E6) | 7,5 | Result/Review jujur & rapi; judul EN bocor |
| Subscription (F1–F7) | 6,5 | Harga Premium di bawah fold; copy EN bocor |
| Progress/Profile/Settings (G1–G13) | 8,0 | Radar, milestone, settings rapi & konsisten |
| Tipografi | 8,0 | Plus Jakarta + Inter, skala jelas; eyebrow 10px kekecilan |
| Spacing & konsistensi | 7,5 | Token rapi; hero-card fatigue, duplikasi heading |
| Affordance & feedback | 6,5 | Press-state ada; tanpa haptik/suara, disabled pudar |
| Dark mode | **8,5** | Navy premium, kontras terjaga, bukan sekadar invert |
| Desktop web 1440 | 6,5 | Home bagus; Welcome duplikasi, rail EN |
| i18n visual ID/EN | 6,0 | UI string rapi; string data/konten bocor EN di mode ID |
| Aksesibilitas visual | 7,5 | Kontras token ≥4,5; switch & label path <44px |
| **Keseluruhan** | **7,4** | Fondasi world-class, kalah di hierarki viewport pertama & polesan feedback |

Kekuatan yang harus dipertahankan: token warna dirancang dengan kontras
nyata (textSecondary 4,93:1 di canvas, primary 5,70:1, putih di coral
4,83:1, dark textSecondary 11,1:1 — semua lolos WCAG AA), radius besar +
shadow berlapis konsisten, animasi menghormati reduced-motion, target
sentuh komponen utama ≥44px, empty/error state jujur ber-Leri, dan
VoiceActive yang benar-benar terasa premium.

---

## Critical

### C1. WritingLesson (C11) crash ke error boundary — hooks setelah early return

Screenshot `screenshots-69/390-light-id-WritingLesson.png`: layar navy
kosong "Ada yang salah di layar ini". Console: React error #310
(hooks order). Penyebab: `WritingLessonScreen`
(`src/screens/homeLearn.tsx:1663-1682`) early-return saat
loading/error/bukan-writing, **lalu** `useRef` + `useState` dipanggil
setelahnya — jumlah hooks berubah saat data tiba. Ini bukan artefak
demo: alur nyata membuka pelajaran writing melewati state loading yang
sama. Satu-satunya console error dari 103 capture, dan satu-satunya
layar dari 64 yang tidak bisa dinilai design-nya karena tidak render.
Perbaikan: pindahkan kedua hooks ke atas early return. Sekalian:
error boundary (`App.tsx` StartupErrorBoundary) tampil off-brand —
navy polos tanpa Leri/wordmark playful; samakan dengan EmptyState.

## Major

### M1. Katalog (C3): viewport pertama berisi nol kursus

`screenshots-69/390-light-id-CourseCatalog.png` — hero + search + tiga
kelompok chip filter (skill, level, topik) tanpa label kelompok
menghabiskan 844px; kartu kursus pertama di bawah fold. Duolingo/Speak
menaruh konten yang bisa ditindak di viewport pertama. Penyebab:
HeroCard selalu di atas (`homeLearn.tsx` CourseCatalog) + filter wrap
multi-baris. Perbaikan: hero katalog diciutkan/dihapus, filter jadi
satu baris scroll horizontal per kelompok berlabel, atau chip di
belakang tombol Filter. Target: ≥2 kartu kursus terlihat tanpa scroll.

### M2. Pronunciation (D9): aksi utama (rekam) di bawah fold

`screenshots-69/390-light-id-Pronunciation.png` — viewport pertama:
hero frasa, tombol "Dengarkan modelnya" (disabled pudar), dua paragraf
penjelasan kuota/demo, lalu footer prev/next. Tombol rekam ada di Card
berikutnya (`tutor.tsx:2063` dst), tidak terlihat. Untuk app
speaking-first ini kebalikan ELSA (mic raksasa di tengah). Perbaikan:
tombol rekam jadi CTA sticky/footer atau orb besar di hero; penjelasan
kuota jadi satu baris caption/bantuan (?), bukan dua paragraf.

### M3. Kebocoran bahasa Inggris di mode ID (string data, bukan UI)

UI string ID rapi, tapi string dari data/konten tampil EN: mode tutor
"Free Talk / Open conversation…" (`TutorHome`), "Placement test / Find
your starting level…" (AssessmentCenter), stat plan "300 / month ·
Tutor minutes", "Full sessions", fitur plan "10 voice tutor minutes
per month" (PlanOverview/Comparison), judul milestone "Fourteen-day
streak", pertanyaan HelpSupport EN semua, "This device / Now"
(SessionSecurity), label hari "Mo Tu We…" (Home) dan "Mon Tue…"
(Progress), sub-skor "Fluency/Accuracy/Intonation" (VoiceActive),
"Tema: light", "Target: daily, work" (Profile). Untuk produk ID-first
16+, ini terasa belum selesai — Duolingo melokalkan sampai nama
karakter. Penyebab: katalog i18n hanya menutup UI string; label
mode/plan/milestone/FAQ/hari/sub-skor berasal dari seed/server tanpa
kunci lokalisasi. Perbaikan: beri kunci i18n untuk semua label
produk (bukan materi belajar — materi tetap EN, itu benar).

### M4. Hero-card fatigue + duplikasi heading

45 pemakaian HeroCard; hampir setiap layar — termasuk LegalDoc,
HelpSupport, SessionSecurity, UsageQuota — dibuka hero pastel
ber-Leri sebelum konten. Akibatnya hierarki datar (semua layar
"penting"), konten terdorong ke bawah fold, dan Leri yang sama (6 pose)
kehilangan kejutan. Duplikasi verbatim juga berulang: LessonContent
heading "A simple structure that works" muncul di hero **dan** kartu
di bawahnya (`screenshots-69/390-light-id-LessonContent.png`);
LessonComplete teks hero = teks kartu "Satu wawasan berguna" persis,
+40 XP disebut 3×. Perbaikan: hero hanya untuk momen (Home, Path,
Voice, Complete, Welcome); layar utilitas mulai langsung dari konten;
heading hero tidak diulang kartu pertama.

### M5. Scroll-hint disc menutupi konten & CTA di hampir semua layar

Disc chevron ungu `Page` (`ui.tsx:529-545`) melayang di tepi kanan dan
di screenshot menimpa CTA "Mulai" (Welcome), kartu "Latihan p…"
(Home), field konfirmasi kata sandi (CreateAccount), tombol
"Kirim" area (TextConversation), kartu plan (PlanOverview). Niatnya
affordance scroll, tapi secara visual terbaca sebagai tombol misterius
yang menutupi isi — tidak ada benchmark yang melakukan ini; mereka
memakai fade/peeking card. Perbaikan: ganti dengan gradient fade di
bawah + kartu terpotong alami (peek), atau disc jauh lebih kecil,
transparan, dan tidak pernah di atas footer CTA.

### M6. Disabled primary button: putih di atas gradien pudar (kontras ±2,15:1)

`Button` primary disabled = gradien opacity 0,45 (`ui.tsx:668`),
teks putih di atasnya ≈2,1:1 — "Dengarkan modelnya", "Kirim",
"Centang … untuk melanjutkan" (Checkout) nyaris tak terbaca, dan
affordance-nya ambigu (terlihat seperti tombol aktif pastel).
Bandingkan disabled secondary yang sudah benar (lavender + border +
teks terbaca, komentar QA29 DR5). Perbaikan: disabled primary memakai
perlakuan yang sama: surface lavender, teks violet, border — jangan
memudarkan gradien.

### M7. Desktop 1440: Welcome menduplikasi dirinya; rail tidak terlokalisasi

`screenshots-69/1440-light-id-Welcome.png` — panel brand kiri (logo,
Leri, headline) dan kolom kanan mengulang logo, Leri, headline yang
sama; CTA "Mulai" terdorong. Rail navigasi desktop berlabel EN keras
"Home/Learn/Speak/Progress/Profile" di mode ID (`App.tsx:554-560`,
hardcoded, bukan `t()`) — termasuk label teks "Speak" yang di mobile
sengaja tidak ada (keputusan orb). Desktop Home justru bagus
(`1440-light-id-Home.png`), tapi Path desktop sepi: trail kecil di
kanvas 860px kosong, Leri terlepas jauh di kanan
(`1440-light-id-LearningPath.png`). Perbaikan: panel auth kiri jadi
testimoni/fitur saja tanpa headline duplikat (atau kolom kanan tanpa
logo+Leri), rail memakai `t(tab…)` yang sama dengan BottomNav, trail
path diskalakan mengikuti lebar.

### M8. PlanOverview (F1): harga Premium tidak terlihat di viewport pertama

`screenshots-69/390-light-id-PlanOverview.png` — hero + 4 stat card EN
+ disclaimer menghabiskan layar; yang terlihat hanya kartu Free Rp0.
Pengguna yang datang untuk harga harus scroll melewati nilai jual yang
sudah ia putuskan. Speak/Duolingo menaruh harga + CTA di viewport
pertama. Perbaikan: kartu Premium (harga, per-bulan setara, CTA)
naik ke atas stat card; stat jadi baris ringkas di dalam kartu.

### M9. Feedback: tanpa haptik, tanpa suara UI, perayaan tipis

Tidak ada `expo-haptics`/Vibration dan tidak ada sound effect UI di
seluruh `src/` — jawaban benar, streak, selesai pelajaran hanya
visual. Confetti ada di 5 layar tapi sparse (LessonComplete hanya
sisa potongan di tepi atas screenshot). Duolingo menang justru di
micro-feedback ini (bunyi, getar, animasi karakter bereaksi).
Press-state (scale 0,985 + opacity) dan toast sudah ada dan bagus.
Perbaikan prioritas: haptik ringan di benar/salah/selesai/orb,
sound cue opsional (hormati mute), Leri bereaksi (pose celebrate
sudah ada) + confetti penuh saat LessonComplete/Result.

### M10. Bottom nav: badge ramai dan membingungkan

Badge streak "12d" menimpa ikon Progres dan badge notifikasi "2"
menimpa ikon Profil di semua layar main — dua pill merah kecil
bersaing dengan orb; notifikasi di tab Profil padahal inbox ada di
bell Home/Profile dan badge yang sama juga di bell. Teks badge 10px.
Perbaikan: streak cukup di Home header (sudah ada pill api 12),
badge notifikasi hanya di bell; nav bersih seperti keputusan orb.

### M11. Home quick-practice terpotong; TextConversation sesak

Kartu ketiga "Latihan p…" / EN "Pronunci…" terpotong ellipsis
(`homeLearn.tsx:176`, numberOfLines 1, lebar kartu tetap) — label
aksi utama tidak terbaca penuh di 390 maupun EN
(`390-light-en-Home.png`). TextConversation
(`390-light-id-TextConversation.png`): bottom nav tetap tampil di
layar chat (tidak immersive), mic input duplikat dengan orb nav,
starter chips + suggestion chips + input bersaing dalam satu
viewport. Perbaikan: kartu quick-practice 2 kolom wrap atau label
2 baris; TextConversation masuk IMMERSIVE_ROUTES seperti VoiceActive.

## Minor

- **m1. Eyebrow & badge 10px** di 64 capture (label token 11px
  diskalakan turun di hero/badge) — naikkan minimum 11px.
- **m2. Switch 40×20px** dan barisnya tidak ikut tappable
  (`ui.tsx:921` SwitchRow; CreateAccount, PrivacyData) — buat seluruh
  baris men-toggle, target ≥44px. Label node Path 37px tinggi
  (node-nya besar, area labelnya yang kecil).
- **m3. Ring XP Home**: "1.240 XP" di dalam ring tertimpa busur ring,
  terbaca "…240 XP" (390 & 1440). Pindahkan XP ke bawah ring.
- **m4. DOB ketik "YYYY-MM-DD"** di CreateAccount (terlihat seperti
  nilai terisi 2008-05-17) — date picker / 3 field DD-MM-YYYY jauh
  lebih ramah 16+; deklarasi usia terpotong fold + switch.
- **m5. StepDots onboarding tanpa angka** ("2 dari 7") — dots saja
  tidak memberi tahu sisa langkah; tambah caption kecil.
- **m6. Judul header terpotong ellipsis**: "Introducing yourself
  with …", "Listening: a voicemail from …", "Reading: small habits,
  big …" (ScreenHeader maks 2 baris) — judul pelajaran panjang
  kehilangan kata kunci; izinkan 3 baris atau kecilkan font lagi.
- **m7. "Skor latihan pelafalan"** di VoiceActive vs label terkunci
  "Skor pelafalan" di Pronunciation — samakan istilah.
- **m8. Artefak cutout Leri**: strip putih di bawah kaki di Splash/
  Welcome (sisa flood-fill) terlihat di latar navy/ivory.
- **m9. Segmented Notifications** label kiri wrap 2 baris, kanan 1 —
  tinggi tak seimbang; persingkat label.
- **m10. Checkbox konfirmasi Checkout** memakai dashed "+" yang sama
  dengan multi-select onboarding — untuk persetujuan pembayaran
  pakai checkbox kotak konvensional.
- **m11. Progress**: chip skill menduplikasi radar persis di bawahnya;
  "+32% vs minggu lalu" campur bahasa. SkillDetail stat EN
  ("first score/change/activities").
- **m12. Warna hardcoded di luar token** masih ada (±170 hex di
  screens/App, terbanyak #FFFFFF dan keluarga lavender gelap
  #C9C2E8/#D8CCFF/#9890C4) — risiko drift dark mode; #9890C4 di atas
  putih hanya 2,95:1 (dipakai caption di tutor.tsx, untungnya di
  latar gelap). Token-kan sebagai onDark/onGradientSoft.
- **m13. VoiceResults** toast hijau "Sesi tersimpan" menimpa judul
  layar di atas — beri offset aman di bawah header.
- **m14. AssessmentPause/Question preview** empty-state memakan
  viewport dengan daftar asesmen lain — di alur nyata tidak terjadi,
  tapi hierarki "tidak ada yang berjalan" bisa lebih ringkas.

## Prioritas perbaikan (urutan dampak ÷ usaha)

1. **C1** hooks WritingLesson — satu layar mati, perbaikan kecil.
2. **M2 + M1 + M8** hierarki viewport pertama (rekam, katalog, harga).
3. **M6 + M5** disabled terbaca + hilangkan disc penutup konten.
4. **M3** lokalisasi label produk (mode/plan/milestone/FAQ/hari).
5. **M9** haptik + perayaan; **M10/M11** nav bersih, kartu tak terpotong.
6. **M4** kurangi hero di layar utilitas; **M7** desktop auth + rail ID.

Kesimpulan: identitas playful premium violet–coral + Leri 3D sudah
setara benchmark dan konsisten di 64 layar, dark mode kuat, voice
kelas atas. Yang memisahkan dari world-class bukan gaya, melainkan
disiplin viewport pertama (aksi utama selalu terlihat), feedback
fisik (haptik/suara), dan kelengkapan lokalisasi ID.
