# 71 — Audit Aksesibilitas & Usability LERIVO (Learner + Admin)

Tanggal: 2026-12-26 · Peran: BMad Accessibility+Usability audit · Sifat: **read-only kode** (tidak ada kode diubah, tidak ada commit)
Basis: `apps/mobile` (learner, React Native + web) dan `apps/admin` (React + CSS) pada HEAD lokal `429247c`.
Metode: baca token/komponen bersama + grep menyeluruh (`accessibility*`, `aria-*`, target sentuh, animasi, i18n), hitung rasio kontras WCAG 2.x secara programatis dari nilai token/CSS aktual, dan inspeksi screenshot yang ada (`apps/mobile/docs/screenshots/qa-speech/`, `per-fitur/`, `admin-dashboard/`). Tidak ada uji perangkat fisik / screen reader sungguhan dalam audit ini — temuan yang butuh verifikasi VoiceOver/TalkBack ditandai eksplisit.

Keputusan design Juragan **tidak diubah** oleh audit ini: playful premium violet–coral, maskot 3D Leri, orb Speak terangkat tanpa label teks, bottom nav pill melayang, default light learner, admin dark premium navy, label "Skor pelafalan". Semua saran di bawah bekerja *di dalam* keputusan itu (menggeser stop gradien, menambah label SR, memperbesar area sentuh tak terlihat, dsb.), bukan mengganti arah visual.

---

## 1. Ringkasan eksekutif

Fondasinya jauh di atas rata-rata produk sekelasnya. Learner sudah punya: token warna yang jelas dikalibrasi (teks utama 14,8–17,2:1), komponen bersama yang konsisten berlabel (`Button`, `IconButton`, `ChoiceRow` radio/checkbox, `ProgressBar` progressbar+value, tab dengan `selected`), target sentuh inti 44–58dp, pengaturan teks 90–130%, reduced-motion in-app, captions/transkrip default menyala, error copy jujur per kode server dalam ID/EN, dan katalog i18n paritas penuh 1.916 kunci EN = 1.916 kunci ID. Admin punya `:focus-visible` yang kuat (8,1:1), label form yang terhubung (`htmlFor`), modal dengan fokus awal + Escape + fokus kembali, toast `aria-live`, chart dengan `role="img"` + titik data yang bisa difokus, dan `prefers-reduced-motion` di CSS.

Yang menahan skor bukan fondasi, melainkan **lapisan terakhir**: (1) teks putih di ujung terang gradien coral/mint (toast sukses 1,85:1 adalah yang terburuk di seluruh produk), (2) struktur screen-reader learner (tidak ada heading role, tidak ada manajemen fokus saat pindah layar, ilustrasi dekoratif berlabel di ±50 tempat), (3) reduced-motion dan ukuran teks OS tidak dibaca learner — hanya toggle in-app yang harus ditemukan dulu, (4) dua cacat admin yang murah diperbaiki tapi berdampak besar (nav mobile tanpa nama aksesibel; `aria-live` di root `#app`), dan (5) inkonsistensi istilah Pro vs Premium serta campuran EN/ID di admin.

Tidak ada temuan yang mengharuskan redesign. Hampir semua perbaikan adalah perubahan token/props/CSS kecil.

## 2. Skor per area

Skala 0–10 (10 = memenuhi WCAG 2.2 AA + praktik usability baik, terverifikasi). Skor adalah penilaian auditor dari bukti kode/screenshot, bukan hasil uji pengguna.

| Area | Learner | Admin | Catatan singkat |
|---|---:|---:|---|
| Kontras warna (WCAG 1.4.3/1.4.11) | 7,5 | 7,0 | Token teks lulus; ujung gradien + border input yang gagal |
| Target sentuh/klik (2.5.5/2.5.8) | 8,5 | 6,0 | Learner 44dp konsisten; admin banyak kontrol ±34–38px |
| Fokus keyboard (2.1.1/2.4.3/2.4.7) | 6,0 | 6,5 | Ring ada di keduanya; learner tanpa fokus-ke-judul, admin modal tanpa trap |
| Label & struktur SR (1.1.1/1.3.1/4.1.2) | 7,0 | 6,0 | Label kontrol kuat; heading/landmark & noise dekoratif lemah |
| Reduced motion (2.3.3/2.2.2) | 6,5 | 8,0 | Learner hanya in-app; admin menghormati OS |
| Ukuran teks & zoom (1.4.4/1.4.10) | 7,0 | 7,5 | Skala in-app bagus; skala OS tak terkendali/tak teruji 200% |
| Error & feedback (3.3.1/4.1.3) | 8,0 | 7,0 | Copy error sangat baik; asosiasi programatik & durasi toast lemah |
| Affordance | 8,0 | 6,5 | Learner jelas; admin nav ikon-saja di mobile + topbar generik |
| Konsistensi istilah ID/EN (3.1.x) | 7,5 | 5,5 | Learner paritas penuh, 2–3 istilah ganda; admin campur EN/ID |
| Beban kognitif 16+ | 7,0 | 6,5 | Misi harian jelas; filter Learn & metrik Home padat |
| **Rata-rata** | **≈7,3** | **≈6,6** | |

## 3. Kontras — angka terhitung

Rasio dihitung dari hex token (`apps/mobile/src/theme/tokens.ts`) dan variabel CSS admin (`apps/admin/src/styles.css`), rumus luminansi relatif WCAG. Ambang: teks normal AA ≥ 4,5:1; teks besar (≥18pt, atau ≥14pt bold) & komponen UI ≥ 3:1.

### 3.1 Yang lulus meyakinkan (pertahankan)

| Pasangan | Light | Dark |
|---|---:|---:|
| textPrimary di canvas/surface | 14,79 / 15,58 | 17,24 / 14,91 |
| textSecondary di canvas/surface | 4,93 / 5,19 | 11,10 / 9,59 |
| textTertiary di canvas/surface | 5,55 / 5,84 | 8,30 / 7,17 |
| primary (violet) di surface | 5,70 | 5,99 |
| success/warning/danger/info di surface | 5,69 / 5,43 / 6,57 / 7,55 | 8,81 / 10,15 / 6,38 / 5,61 |
| status di permukaan soft-nya | 4,86–6,05 | 4,64–7,54 |
| placeholder (textTertiary) | 5,84 | 7,17 |
| Admin: text / muted di panel | 15,37 / 7,46 | — |
| Admin: badge ok/warn/bad, alert | 8,97–13,61 | — |
| Admin: focus ring `#e879f9` | 8,08 di bg | — |

Catatan positif yang tidak biasa: `textTertiary` light (`#655E96`) sengaja *lebih gelap* dari `textSecondary` (`#6E6890`) sehingga caption kecil tetap lulus; placeholder tidak dibuat pudar. Ini pola yang benar — jangan "dirapikan" jadi hierarki abu-abu konvensional.

### 3.2 Yang gagal / marginal (learner)

| # | Pasangan | Rasio | Di mana |
|---|---|---:|---|
| K1 | Putih di toast sukses `#0E9F6E→#3ED6A4` | **3,39 → 1,85** | `components/ui.tsx` ToastHost — teks 14px bold di mint nyaris tak terbaca |
| K2 | Putih di gradien coral dark `#FF7A59→#FF4D3D` | **2,57 → 3,29** | Button destructive (dark), Chip/Segmented terpilih (ujung `#FF4D3D`), PathNode in-progress, Avatar (ujung `#FF7A59`), Badge coral dark (putih di `#FF6B5A` = 2,80) |
| K3 | `onGradientSoft #E9E2FF` di ujung coral hero `#D92D20` / dark `#FF4D3D` | 3,86 / **2,63** | Subtitle HeroCard bila teks mencapai ujung kanan-bawah gradien (teks kiri di atas violet aman: 4,56–6,03) |
| K4 | Putih di sunset `#DB2777→#FF7A59`, pink `#EC4899` | 4,60 → **2,57**; 3,53 | HeroCard `gradient="sunset"`, ring/progress (non-teks, cukup 3:1 — lulus), inisial Avatar |
| K5 | textSecondary di permukaan soft | 4,30–4,47 | Caption di kartu peach/coral/lavender-soft (`Card tone="peach"`, banner) — marginal di bawah 4,5 |
| K6 | coral `#D92D20` di coralSoft | 4,00 | Ikon/teks coral di tile coral-soft (pastelPair) |
| K7 | Label tab tidak aktif (tertiary × opacity 0,85, 11,5px) | ±4,20 | `components/BottomNav.tsx` TabItem |
| K8 | Border input/chip tidak fokus `#F1E9F7`/`#DFD3F5` di putih | **1,18 / 1,42** | `Field`, `Chip` tak terpilih, `SearchField` — batas kontrol hampir tak terlihat (1.4.11 minta 3:1 untuk batas yang mengidentifikasi kontrol) |
| K9 | Focus ring web `rgba(124,58,237,.55)` | 2,42 light / 1,81 dark | `components/pressable.tsx` — di bawah 3:1 (2.4.11/1.4.11), terutama di dark |
| K10 | Button primary disabled (gradien opacity 0,45, teks putih) | ±2,1 | `Button` — WCAG mengecualikan kontrol disabled, tapi label jadi tak terbaca; varian non-gradien sudah diperbaiki (QA29 DR5), gradien belum |
| K11 | Dark: primary di primarySoft 4,49; pink di pinkSoft 4,50 | marginal | Chip/teks violet kecil di permukaan soft dark |

### 3.3 Yang gagal / marginal (admin)

| # | Pasangan | Rasio | Di mana |
|---|---|---:|---|
| K12 | Putih di ujung gradien `#f43f5e` | **3,67** | Nav aktif, `.btn-primary`, segmented aktif, badge premium, level-badge — teks 13–15px semibold, di bawah 4,5 |
| K13 | `--faint #767cb0` di panel | **4,26** (3,90 di panel2) | `th` tabel, `.tiny`, `.nav-label`, label sumbu — teks kecil justru yang paling pudar |
| K14 | Placeholder `--faint` di input | 4,88 | Lulus, tapi tipis; naikkan sekalian dengan K13 |

Perbaikan kontras yang tidak mengubah design: gelapkan *stop terakhir* gradien yang memuat teks putih (mis. coral dark berhenti di `#E93D30`→`#D92D20`; toast sukses berhenti di `#067647`→`#0E9F6E` tanpa mint terang; gradien admin berhenti di `#e11d48`), atau beri teks di atas gradien terang warna ink `#211D4D` (di `#FF7A59` = 6,07; di `#FFB59E` = 9,17). Palet tetap violet–coral; yang berubah hanya titik berhenti.

## 4. Temuan berperingkat

Severity: **P0** = menghalangi pengguna tertentu menyelesaikan tugas / nama aksesibel hilang; **P1** = gagal WCAG AA yang nyata; **P2** = usability/konsistensi yang terasa; **P3** = poles.

### P0

**A1. Admin mobile: tombol nav tanpa nama aksesibel.**
`styles.css` @media ≤860px: `.nav-item span{display:none}` dan ikon `aria-hidden` (`shared/components/Icon.tsx`). `display:none` menghapus teks dari accessibility tree, jadi 7 dari 8 tombol nav (semua kecuali yang aktif) **tidak punya accessible name** untuk screen reader, dan untuk pengguna awas hanya ikon ambigu (grid/users/spark/scroll/headset tanpa label — terlihat di `admin-dashboard/mobile.png`). Melanggar 4.1.2/2.4.4.
*Perbaikan:* beri `aria-label={p.label}` pada tombol di `app/Sidebar.tsx` (satu baris), dan pertimbangkan label teks kecil tetap tampil di bawah ikon — ruangnya ada karena nav sudah wrap. Jangan hanya mengandalkan `title`.

**A2. Admin: `aria-live="polite"` di root aplikasi.**
`apps/admin/index.html`: `<div id="app" aria-live="polite">`. Seluruh DOM aplikasi adalah live region — screen reader dapat mengumumkan perubahan apa pun (timer, chart hover, toast, pergantian halaman) secara tak terkendali dan menenggelamkan pengumuman yang penting.
*Perbaikan:* hapus `aria-live` dari `#app`; live region hanya di toast (sudah ada) dan `role="alert"` untuk error (sudah ada).

**A3. Learner: tidak ada struktur heading & tidak ada manajemen fokus saat navigasi.**
Tidak ada satu pun `accessibilityRole="header"` di `apps/mobile/src` (grep: 0). Screen reader tidak bisa melompat antar-seksi (1.3.1/2.4.6) di layar panjang seperti Home/Learn/Progress. Selain itu tidak ada `AccessibilityInfo.setAccessibilityFocus` / pemindahan fokus web saat layar berganti: di web, fokus keyboard tertinggal di elemen yang sudah unmount (jatuh ke body) sehingga pengguna keyboard mengulang Tab dari atas setiap navigasi, dan pengguna SR tidak diumumkan judul layar baru.
*Perbaikan:* `ScreenHeader` judul + `SectionHeader` → `accessibilityRole="header"` (di web jadi heading sungguhan); saat route berubah, pindahkan fokus ke judul layar (native: `setAccessibilityFocus`; web: `tabIndex={-1}` + `focus()`), dan sediakan skip-link di web. Ini perubahan komponen bersama, bukan per layar.

### P1

**B1. Toast learner: kontras + durasi.**
Kontras sukses 1,85–3,39 (K1). Semua toast hilang dalam 3,2 detik (`state/AppContext.tsx` showToast) termasuk toast *error* — terlalu singkat untuk dibaca pengguna 16+ dengan kecepatan baca beragam, dan tidak bisa dijeda (2.2.1; toast bisa di-tap untuk dismiss tapi tidak untuk memperpanjang). Admin lebih baik (4,2 dtk, error 7 dtk) tapi juga tanpa tombol tutup/jeda.
*Perbaikan:* gelapkan stop mint; error minimal 7 detik atau persisten sampai di-dismiss; jeda timer saat hover/fokus (web) dan saat SR fokus di toast.

**B2. Teks putih di ujung terang gradien (K2–K4, K12).**
Pola sistemik, bukan kasus tunggal: setiap gradien yang berakhir di coral terang/mint/pink dengan teks putih di atasnya gagal 4,5:1 untuk teks <14pt bold. Yang paling sering terlihat: Chip/Segmented terpilih di dark mode, Button destructive dark, Badge coral dark, nav aktif + tombol primary admin.
*Perbaikan:* satu keputusan token — stop terakhir gradien berteks-putih tidak boleh lebih terang dari ±`#D92D20`/`#e11d48`. Terapkan di `tokens.ts` (gradients.coral/primary dark), `ui.tsx` (ToastHost, Avatar, PathNode), `styles.css` (`--grad`). Visual tetap sama karakternya.

**B3. Batas kontrol learner nyaris tak terlihat + focus ring lemah (K8, K9).**
Field pencarian/form dan Chip tak terpilih dibatasi border 1,18–1,42:1 di atas putih — pengguna low-vision sulit menemukan batas input sebelum fokus (setelah fokus border violet 2px muncul, itu bagus). Focus ring web 1,81–2,42:1.
*Perbaikan:* border kontrol (bukan border kartu dekoratif) naik ke token khusus ±`#B9A8E8` (≥3:1 di putih) atau beri surface sedikit lebih gelap dari canvas; focus ring jadi solid `#7C3AED` 3px (light) / `#C4B5FD` (dark) — tetap violet brand.

**B4. Reduced motion learner tidak membaca pengaturan OS.**
Tidak ada `AccessibilityInfo.isReduceMotionEnabled` maupun `matchMedia('(prefers-reduced-motion: reduce)')` di learner; default in-app `reducedMotion:false`. Pengguna yang sudah mengatur "kurangi gerakan" di OS — justru pengguna yang paling membutuhkannya — tetap mendapat Floaty, PulseHalo, Twinkle, confetti, orb berdenyut, dan bounce PathNode sampai ia menemukan toggle di Profil → Bahasa & aksesibilitas. Admin sudah benar (media query CSS). Animasi yang juga belum digerbangi toggle in-app: `Modal animationType="slide"/"fade"` (Dialog/BottomSheet), `scrollToEnd({animated:true})` di tutor, dan Confetti yang saat reduced-motion membeku sebagai potongan statis opacity 0,65 (sebaiknya hilang sama sekali).
*Perbaikan:* nilai awal `reducedMotion` = preferensi OS (native + web), toggle in-app tetap bisa menimpa; gerbangi animasi modal/scroll; Confetti render null saat reduced.

**B5. Ukuran teks: skala OS × skala in-app tanpa kendali, dan teks mentah yang tidak ikut skala.**
`AppText` mengalikan fontSize dengan `textScale` in-app (0,9–1,3), tetapi tidak ada `allowFontScaling={false}`/`maxFontSizeMultiplier` di mana pun — di native, Dynamic Type/font scale OS mengalikan *lagi* di atasnya. Kombinasi OS 200% × in-app 130% belum tentu pernah diuji: BottomNav tingginya tetap 68dp dengan label 11,5px yang ikut membesar, HeroCard teks di kolom 58% lebar, PathNode label di samping node. Screenshot `per-fitur/14-langa11y-130.png` (130% in-app, web) terlihat baik, tapi itu bukan bukti 200% OS di perangkat. Sebaliknya beberapa teks mentah `<Text>` tidak ikut skala in-app sama sekali: eyebrow HeroCard 10px, bubble maskot 11px, badge angka 10px, skor SkillBar 12px, label RadarChart 12,5px (SVG), label tab sudah ikut (AppText) tapi badge streak/notif 10px tidak.
*Perbaikan:* putuskan satu model (disarankan: hormati skala OS sebagai basis, skala in-app sebagai pengali terbatas, cap total ±2,0 dengan `maxFontSizeMultiplier`), uji Home/Learn/Voice/Profile pada 200%, dan lewatkan teks mentah di atas melalui AppText/skala yang sama. Basis ukuran juga kecil untuk segmen 16+: body 14, caption 12, label 11 — naikkan caption ke 12,5–13 bila ruang memungkinkan, atau minimal jangan turunkan lagi.

**B6. Noise & penelanan screen reader di komponen learner.**
- `Illustration` selalu `accessible` + label deskriptif ("Leri the penguin…") di ±50 pemakaian, termasuk yang murni dekoratif di kartu/dialog — SR berhenti di setiap maskot. Teks `bubble` di dalamnya tidak masuk label sehingga hilang untuk SR. (1.1.1: dekoratif harus disembunyikan.)
- `Dialog`: kontainer `accessible accessibilityLabel={title}` membungkus tombol-tombol — di iOS kontainer accessible dapat menelan anak-anaknya dari urutan SR (perlu verifikasi VoiceOver; pola ini berisiko).
- `HeroCard` ber-`onPress`: gambar di dalam tombol tetap `accessible` berlabel — elemen bersarang di dalam button.
- `Card onPress` tanpa `accessibilityLabel`: SR membaca seluruh isi kartu sebagai nama tombol (panjang, berubah-ubah).
- Petunjuk scroll `Page`: elemen non-interaktif `accessible` berlabel "Scroll for more content" menjadi pemberhentian SR di setiap layar panjang.
- `Avatar`: inisial diberi label "Avatar {inisial}" — umumnya noise bila nama sudah di sebelahnya.
*Perbaikan:* `Illustration` default dekoratif (`accessibilityElementsHidden`/`importantForAccessibility="no-hide-descendants"`), opt-in label hanya bila informatif; hapus `accessible` dari kontainer Dialog (ganti `accessibilityViewIsModal`); wajibkan label ringkas untuk Card/HeroCard yang bisa di-tap (lint/test sederhana); sembunyikan petunjuk scroll dari SR.

**B7. Umpan balik benar/salah soal tidak sampai ke SR.**
`QuestionBlock` (`screens/homeLearn.tsx`): benar/salah ditandai warna + ✓/✕ yang ditempel ke teks opsi, tetapi `accessibilityLabel={option}` tidak memuat tanda itu; opsi menjadi `disabled` setelah menjawab (keluar dari urutan fokus web); Banner sukses tidak punya live region (hanya tone warning/danger yang `polite` di `Banner`). Pengguna SR bisa tidak tahu jawabannya benar atau salah kecuali menelusuri banner secara manual. Klaim banner pengaturan "status tidak pernah hanya dari warna" benar secara visual (ada ✓/✕), belum benar secara programatik.
*Perbaikan:* label opsi setelah menjawab = "{opsi}, jawaban benar" / "{opsi}, jawabanmu, kurang tepat"; Banner hasil `accessibilityLiveRegion="polite"` untuk semua tone hasil; jangan disable opsi yang sudah dijawab (cukup abaikan tap) agar tetap bisa ditinjau.

**B8. `audioSpeed` adalah preferensi mati; tidak ada pemutaran lambat.**
`AccessibilityPrefs.audioSpeed` ada di tipe + default, tapi grep menunjukkan tidak ada UI dan tidak ada pemakaian di playback/TTS. Untuk produk listening/speaking bagi pembelajar 16+ (termasuk yang pendengarannya kurang atau pemula A1), kecepatan 0,75× adalah fitur aksesibilitas inti, bukan hiasan. Captions/transkrip sendiri sudah bagus: default menyala, toggle di pengaturan, dipakai di lesson/assessment/voice.
*Perbaikan:* tampilkan pilihan kecepatan (0,75/1/1,25) di Bahasa & aksesibilitas + kontrol cepat di SamplePlayer/ListenButton, teruskan ke pemutar; atau hapus field-nya agar tidak jadi janji kosong. Jangan biarkan pref tanpa efek.

**B9. Admin: modal tanpa focus trap; refund pakai `window.confirm`.**
`shared/components/ui.tsx` Modal: fokus awal, Escape, dan pengembalian fokus sudah benar, tetapi Tab bisa keluar ke halaman di belakang backdrop (tidak ada trap, latar tidak `inert`). `aria-label={title}` sebaiknya `aria-labelledby` ke `<h2>`. Saat `busy`, label submit tidak berubah dan tidak ada `aria-busy`. Refund di `PaymentsPage` memakai `window.confirm` — tidak konsisten dengan modal lain, tidak bisa diberi konteks/ styling, dan mudah terlewat.
*Perbaikan:* trap Tab di dalam modal + `inert` pada shell; `aria-labelledby`; label "Memproses…" + `aria-busy`; refund lewat Modal yang sama dengan grant/revoke.

**B10. Target klik admin di bawah 44px; switch learner hanya switch-nya yang bisa di-tap.**
Admin: `.btn-sm` ±34px tinggi (19 pemakaian, termasuk aksi baris tabel), `.segmented button` ±34px, `.icon-btn` 38×38, track switch 48×27 (label teksnya ikut bisa diklik — itu menyelamatkan), `.btn` reguler ±42px, nav-item ±46px (baik). Semua lulus WCAG 2.5.8 AA (≥24px) tapi gagal 2.5.5 AAA dan terasa sempit di tablet/sentuh. Learner sebaliknya kuat: Button 44/50/58, IconButton & back 46, Chip/Segmented 44, ChoiceRow 60, ListRow 58, tab 68, orb 62, opsi soal 56 — pengecualian: `SwitchRow` hanya Switch bawaan (±51×31) yang bisa di-tap, barisnya tidak; dismiss Banner 36×36 + hitSlop 8 (efektif 52, lulus tapi visual kecil); A−/A+ reader adalah Chip 44 (baik) tapi labelnya hanya "A−"/"A+".
*Perbaikan:* admin naikkan `.btn-sm`/segmented ke min-height 40–44px (padding vertikal saja), `.icon-btn` 44×44; learner jadikan seluruh `SwitchRow` bisa di-tap (toggle), label A−/A+ jadi "Perkecil teks artikel"/"Perbesar teks artikel" untuk SR.

### P2

**C1. Istilah ganda: Pro vs Premium (learner), EN/ID campur (admin).**
Learner memakai dua nama untuk tier berbayar yang sama: "Lihat paket Pro", "Pro aktif", "fitur Pro" berdampingan dengan "Jadi Premium!", "Premium aktif", "Lihat paket Premium" (katalog: ±14 string Pro, ±28 string Premium). Pengguna 16+ yang baru pertama kali berlangganan harus menebak apakah itu produk yang sama. Admin lebih campur: nav & judul EN (Dashboard, Users, AI Providers, Payments, Curriculum, Audit Log, Support, Export Report, Voice Activity, Provider Health) dengan isi ID, dan label form bergantian ("Pencarian", "Alasan (wajib, teraudit)" vs "Plan", "Model", "Voice", "Priority", "Daily budget", "Environment", "Client Key"). `lang="id"` di admin benar, tapi kontennya dwibahasa tanpa pola.
*Perbaikan:* pilih satu nama tier (saran: **Premium**, karena halaman pembayaran/invoice sudah memakainya; "Pro" hanya bila memang tier kedua) dan sapu katalog; admin putuskan bahasa UI tunggal (ID, mengikuti isi) dengan istilah teknis yang memang baku tetap EN (API key, webhook, refund) — buat glosarium kecil di docs dan patuhi.

**C2. Sisa istilah learner yang belum konsisten.**
- "pengucapan" masih muncul di 2 string kebijakan (`phraseRecordingPolicy`, `phraseAiPolicy`) padahal keputusan Juragan adalah "pelafalan" (18 string lain sudah pelafalan).
- "streak" tidak diterjemahkan di 11 string ID ("Streak-mu menunggumu", "STREAK HARI"). Boleh dipertahankan sebagai istilah gamifikasi *bila disengaja*, tapi jelaskan sekali di tempat pertama muncul ("streak — hari beruntun belajar") untuk pengguna baru.
- `assessment.tsx:546` label `'Untimed'` hardcoded EN di UI ID.
- Screenshot home ID (`qa-speech/01-home-id.png`) menampilkan singkatan hari EN "Su Mo Tu We Th Fr Sa" di kartu "MINGGU INI" — seharusnya "Min Sen Sel Rab Kam Jum Sab" (sumbernya perlu ditelusuri: bukan dari katalog).
- "Pembatalan dibatalkan. Premium berlanjut." (`cancellationUndonePremiumContinues`) membingungkan; ganti "Pembatalan dibatalkan" → "Langganan tetap aktif".
- Web learner `app.json` `lang:"id"` statis: saat UI EN, atribut bahasa dokumen tetap ID (3.1.1) — perbarui `document.documentElement.lang` saat bahasa berganti. Admin sudah `lang="id"` konsisten dengan mayoritas isi.
- "offline/online", "Format", "Audio/Video", "Level" identik EN=ID — wajar, bukan temuan.

**C3. Beban kognitif: kepadatan pilihan sebelum tugas utama.**
- **Learn**: tiga grup filter (skill, level, topik) + sort tampil penuh sebelum daftar pelajaran (screenshot `learn-light.png` versi lama menunjukkan polanya; struktur chip masih sama). Untuk pemula A1 ini 15+ pilihan sebelum konten. Saran tanpa mengubah design: lipat filter topik/level di balik satu tombol "Filter" dengan ringkasan pilihan aktif, atau tampilkan hanya grup skill dan jadikan sisanya sekunder.
- **Home**: level/XP, streak, minggu ini, misi hari ini, latihan cepat, rekomendasi, skill, pencapaian — banyak metrik bersaing, tetapi CTA misi tunggal yang jelas ("Mulai misi") menyelamatkan hierarki. Pertahankan satu CTA primer per layar; metrik sekunder jangan diberi bobot visual setara (kartu LEVEL·XP dan MINGGU INI saat ini setara dengan misi).
- **Assessment**: placement 12 menit timed dengan auto-submit saat 0; peringatan hanya di 60 detik terakhir; tidak ada jeda/perpanjangan. Copy sebelum mulai sudah jujur dan menenangkan ("bukan ujian lulus/gagal") — itu bagus. Untuk 2.2.1 dan kecemasan tes pada 16+: beri pilihan "tanpa timer" yang hasilnya ditandai estimasi kasar, atau perpanjangan waktu sebagai pengaturan aksesibilitas; minimal peringatan di 2 menit dan indikator waktu yang tidak hanya warna.
- **Onboarding** 7 langkah dengan StepDots berlabel "Step x of 7" — baik; pastikan bisa dilewati/dilanjutkan nanti dan pilihan bahasa (ID/EN chip) muncul sedini mungkin (sudah ada di welcome).
- **Admin dashboard**: KPI + chart + health + recent users padat, tapi untuk operator ahli ini wajar; yang mengganggu adalah topbar generik yang sama di semua halaman — H1 selalu sapaan ("Selamat malam, Admin"), judul halaman turun jadi H2, search "Cari pengguna…" dan "Export Report" selalu tampil walau sedang di Providers/Payments. SR dan pengguna baru sulit tahu "saya di halaman apa, ekspor apa ini". Saran: H1 = judul halaman, sapaan jadi teks biasa di dashboard saja; label ekspor spesifik ("Ekspor laporan dashboard").

**C4. Affordance yang masih ambigu.**
- Orb Speak tanpa label teks adalah keputusan Juragan dan ikon mic + posisi terangkat membuatnya cukup terbaca; SR sudah berlabel dari `tabTutor`. Mitigasi murah untuk pengguna pertama: hint sekali tampil ("Ketuk orb untuk bicara dengan Leri") yang bisa di-dismiss — tanpa mengubah nav.
- Petunjuk scroll (disc chevron kanan) pada screenshot home ID menimpa pill aksi "Lihat sem…" SectionHeader — affordance menutupi affordance lain. Geser disc ke atas pill aksi atau sembunyikan saat ada aksi di fold.
- PathNode locked berbentuk pill lavender sedangkan state lain tanpa pill — asimetri ini bisa terbaca sebagai "yang ini bisa di-tap". Samakan wadah atau beri ikon gembok + label SR yang sudah ada ("{title}, locked" — label state masih EN mentah di `accessibilityLabel={`${title}, ${state}`}`, terjemahkan).
- ChoiceRow dashed + ikon "+" (QA32 DS3) dan Chip terpilih dengan checkmark adalah affordance yang baik — pertahankan.
- Admin: badge status memakai titik berwarna + teks (tidak hanya warna) — baik. Chart admin: titik data bisa difokus dengan `<title>`, tetapi tidak ada alternatif tabel data; ringkasan teks (peak/rata-rata/total) sudah membantu. Learner BarChart/AreaChart tidak punya label SR sama sekali (RadarChart punya) — beri `accessible` + ringkasan seperti radar.

**C5. Error & feedback: copy kuat, asosiasi lemah.**
Kekuatan nyata: `errorCopy.ts` memetakan ±20 kode server ke copy jujur ID/EN (termasuk membedakan timeout vs offline vs server waking, dan "belum dikonfigurasi" tidak menyamar jadi sukses); Field menampilkan error inline + live region + `aria-invalid` (web) + hint SR; Banner offline menjelaskan data terakhir + retry; admin `role="alert"` di error login/modal/provider/curriculum/analytics.
Celah: error Field learner tidak terhubung programatik ke input di native selain `accessibilityHint` (cukup, tapi pastikan hint tidak menimpa hint asli); teks error caption 12px; admin form error tidak menunjuk field yang salah (`aria-invalid`/`aria-describedby` tidak ada di admin sama sekali), validasi `required` + `noValidate` berarti pesan kosong ditangani manual — pastikan fokus pindah ke error/field pertama; sukses learner (banner hasil soal, toast) tidak selalu live (lihat B7).

### P3

- Eyebrow 10px letter-spacing 1,1 dan label tab 11,5px: terbaca untuk 16+ muda, tapi ini lantai ukuran — jangan dipakai untuk informasi penting satu-satunya.
- `Dialog` cancel default `'Cancel'` EN (semua pemanggil saat ini mengoper label terjemahan; default-nya saja yang berisiko).
- Admin `.tiny` 0,78rem (±11,7px) untuk email/meta/API base — naikkan ke 0,82rem sekalian dengan K13.
- Learner: `numberOfLines` memotong label kartu latihan cepat ("Pelafalan …" di screenshot) — beri ruang dua baris atau label lebih pendek, jangan potong kata kunci.
- Konsistensi kapitalisasi eyebrow yang di-`toUpperCase()` di kode vs string katalog yang sudah kapital — tidak berdampak pengguna, tapi menyulitkan audit copy.

## 5. Yang sudah baik (jangan regresi)

1. Token teks learner & admin lulus AA dengan margin; placeholder terbaca; status tidak hanya warna (ikon + teks + ✓/✕).
2. Komponen bersama learner berlabel & ber-state benar: radio/checkbox ChoiceRow, tab `selected`, progressbar + value, switch berlabel, Field berlabel + show/hide password berlabel, IconButton wajib `label`.
3. Target sentuh inti learner ≥44dp secara konsisten; klaim banner "44dp minimum, kontrol berlabel, status tidak hanya warna, teks dinamis" **hampir sepenuhnya benar** — pengecualiannya B7 (programatik) dan SwitchRow (B10). Klaim itu boleh dipertahankan setelah dua perbaikan itu.
4. Fokus keyboard web learner ada di semua Pressable lewat wrapper bersama (`components/pressable.tsx`) termasuk Escape untuk modal/sheet; admin `:focus-visible` global + switch fokus terlihat.
5. Captions/transkrip default menyala dan benar-benar dipakai; consent speech dijelaskan sebelum mic; error speech jujur.
6. i18n paritas 1.916/1.916, tanggal/waktu mengikuti locale, copy error per kode server dalam dua bahasa.
7. Admin: label form terhubung, modal fokus awal/Escape/kembali, toast live, chart berlabel + titik fokusabel, reduced-motion OS, `lang="id"`, tidak ada div-klik (semua `<button>`), tabel dalam `.table-scroll`.

## 6. Rencana perbaikan berurutan (tanpa mengubah keputusan design)

**Gelombang 1 — murah, dampak besar (token/props/CSS):**
1. Admin: `aria-label` nav (A1), hapus `aria-live` root (A2), `--faint` naik satu tingkat (K13), stop gradien admin digelapkan (K12), `.btn-sm`/segmented/icon-btn min 40–44px (B10).
2. Learner: stop gradien berteks-putih digelapkan (B2/K1–K4), border kontrol + focus ring diperkuat (B3), toast error lebih lama (B1), `accessibilityRole="header"` di ScreenHeader/SectionHeader (A3 sebagian), Illustration default dekoratif (B6), label hasil soal + live banner (B7), SwitchRow seluruh baris bisa di-tap (B10).
3. Copy: satu nama tier, pelafalan di string kebijakan, "Untimed" masuk katalog, singkatan hari ID, label state PathNode diterjemahkan (C1–C2).

**Gelombang 2 — perilaku:**
4. Reduced-motion awal dari OS + gerbangi modal/scroll/confetti (B4); manajemen fokus pindah layar + skip-link web (A3); model skala teks diputuskan + uji 200% (B5); audioSpeed diwujudkan atau dihapus (B8); modal admin focus trap + refund via Modal (B9); `document.lang` mengikuti bahasa UI (C2).

**Gelombang 3 — kognitif & verifikasi:**
5. Lipat filter Learn, hint orb sekali tampil, peringatan timer 2 menit + opsi tanpa timer, H1 admin = judul halaman (C3–C4).
6. Tambahkan gerbang otomatis yang sekarang belum ada: tidak ditemukan axe/pa11y/lighthouse di `e2e`, `apps/mobile`, `apps/admin`, dan tidak ada tes a11y khusus (tes yang ada memeriksa preferensi tersimpan, bukan aksesibilitas UI). Minimal: axe pada admin + learner web untuk layar inti, tes kontras token (hitung rasio dari `tokens.ts`/`styles.css` di CI agar K1–K14 tidak regresi), dan checklist manual VoiceOver/TalkBack + keyboard-only + 200% zoom + reduced-motion OS sebelum rilis. Temuan B6 (Dialog menelan anak) dan A3 wajib diverifikasi di perangkat sungguhan sebelum dinyatakan selesai.

## 7. Batasan audit

Audit ini berbasis kode, token, dan screenshot yang ada; tidak menjalankan aplikasi, screen reader, atau perangkat fisik. Rasio kontras gradien dihitung per stop warna (teks di tengah gradien berada di antara nilai stop). Ukuran target admin dihitung dari padding + line-height CSS. Skor adalah penilaian relatif untuk prioritisasi, bukan sertifikasi WCAG.
