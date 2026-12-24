# 25 — Audit design menyeluruh LERIVO (24 Des 2026, sore)

Audit saja, tanpa perubahan kode. Juragan melaporkan masih banyak bug/issue
dan design jelek; laporan ini memverifikasi laporan itu secara visual.

## Metode & bukti

- Export web lokal mode demo (`EXPO_PUBLIC_DEMO_MODE=1`, deep-link
  `?screen=<Route>&theme=light|dark` yang memang disediakan App untuk design
  review) — build yang sama secara visual dengan web InstaBox, tanpa
  bergantung pada tunnel ke URL publik. Backend InstaBox tidak dipakai karena
  layar demo merender data seed yang sama dengan yang dilihat di screenshot
  audit sebelumnya; state API nyata (kosong/error/503) tidak tercakup dan
  dicatat sebagai batas di bawah.
- **256 screenshot**: 64 layar (A1–G13) × {390×844, 1440×900} × {light, dark},
  di `apps/mobile/docs/screenshots/audit-design-25/{390,1440}-{light,dark}/`,
  plus 28 contact sheet di `.../audit-design-25/contact-sheets/`
  (`{390,1440}-{light,dark}-{A..G}.png`). Semua contact sheet dilihat
  sungguhan; layar kritis diverifikasi zoom per-file (C1, C7-dark, D7, E3).
- Metrik DOM per capture: `scrollWidth == innerWidth` di 256/256 (nol
  overflow horizontal / scroll menyamping), nol page error, ikon Ionicons
  render di semua layar. Elemen dekoratif (blob) memang keluar canvas dan
  ter-clip — itu bukan overflow user-facing.
- Acuan: board di `apps/mobile/assets/reference/` (violet, Plus Jakarta Sans,
  ritme kartu lega, hierarki kuat) + standar Juragan yang lebih baru:
  playful premium violet–coral, ilustrasi 3D Leri, tidak flat, tidak
  dempetan (scroll boleh), tidak ada kartu kosong/hollow, label seperlunya,
  satu bahasa visual, animasi hidup, alignment rapi, teks tidak terpotong,
  ikon tampil, dark tidak menyilaukan. Catatan: board acuan lama masih
  menampilkan tutor manusia; yang dinilai adalah bahasa visualnya, maskot
  yang benar adalah Leri.
- Pembanding temuan lama: `docs/AUDIT_DESIGN.md` (23 Des). Temuan lama yang
  kambuh ditandai **KAMBUH** dengan ID lamanya.
- Severitas: **K** kritis (terlihat rusak/terpotong di tengah teks atau aksi,
  teks tak terbaca, placeholder, menyesatkan), **M** mayor (datar, dempet,
  hollow, hierarki salah, monoton, label berlebihan), **m** minor
  (polish/konsistensi). Satu baris per layar dihitung sekali pada severitas
  terburuknya; temuan sistem dihitung terpisah.

## Ringkasan hitungan

| Cakupan | Kritis | Mayor | Minor | Total |
|---|---|---|---|---|
| 64 layar (per layar, severitas terburuk) | 9 | 37 | 18 | 64 |
| Temuan sistem lintas layar | 0 | 6 | 4 | 10 |
| **Total** | **9** | **43** | **22** | **74** |

Artinya: hanya 18/64 layar yang masalah terburuknya sekadar minor; 46/64
layar punya masalah mayor atau kritis. Keluhan Juragan terkonfirmasi —
terutama bukan karena satu layar rusak, tapi pola sistem yang berulang
(hero template, footer memotong konten, label/eyebrow di mana-mana, copy
demo/dev yang bocor ke UI).

Yang sudah benar dan jangan dirusak: palet violet–coral konsisten, Leri 3D
menyatu (bukan terjebak kotak) di hero, bottom nav pill + orb Speak tanpa
label sesuai keputusan, dark mode secara umum tidak menyilaukan (surface
navy, secondary tidak lagi putih polos — S5 lama sebagian besar beres),
nol overflow horizontal, ikon tampil semua, Path satu warna sesuai keputusan
(tidak dinilai sebagai cacat).

## 10 terburuk

1. **C7 Vocabulary (dark) — teks hilang.** Pill "New Word" putih di atas
   putih, tak terbaca sama sekali; tombol speaker putih menyilaukan.
   Di 390 light pun aksi Listen/Practise tertutup footer "Saved" sehingga
   aksi speaking-nya tidak terlihat (KAMBUH C7 lama).
   Bukti: `390-dark/C7-VocabularyDetail.png`, `390-light/C7-VocabularyDetail.png`.
2. **D7 VoiceResults — toast menimpa tombol.** Toast hijau "Session saved.
   +30 XP" menutupi tombol "Return Home" dan menempel ke bottom nav; bar
   Fluency terpotong footer sticky. Confetti juga menimpa judul
   "Session results". Bukti: `390-light/D7-VoiceResults.png`.
3. **C1 Home — Quick Practice terpotong.** Tiga kartu Quick Practice
   terpotong di tengah label ("Word of the Day" patah dua baris, sublabel
   hilang di belakang bottom nav) — persis temuan kritis lama C1/S4, KAMBUH.
   Bukti: `390-light/C1-Home.png`.
4. **F3 Checkout — CTA mati tanpa sebab terlihat.** CTA pucat
   `Tick "I confirm" below to continue` tetapi checkbox konfirmasinya di
   bawah fold, tidak terlihat; harga menampilkan "(demo)" dan total
   $65.99 vs $59.99. User terjebak menebak. Bukti: `390-light/F3-Checkout.png`.
5. **B6 SocialSignIn — layar placeholder.** Seluruh layar adalah
   "COMING LATER / One tap in, soon" — persis pola "Segera"/placeholder yang
   dilarang Juragan; separuh bawah kosong melompong.
   Bukti: `390-light/B6-SocialSignIn.png`.
6. **C4 CourseDetail — lesson pertama tertutup CTA.** Di bawah heading
   "Lessons" hanya judul lesson pertama yang mengintip lalu tertutup footer
   "Start next lesson" (KAMBUH C4/S4). Foto croissant café juga masih jadi
   hero kursus umum. Bukti: `390-light/C4-CourseDetail.png`.
7. **E5 AssessmentResult — isi utama di bawah footer.** Heading
   "Skill breakdown" tampil tanpa satu pun bar terlihat; yang terlihat
   justru tumpukan CTA (KAMBUH E5/S4). Confetti menimpa judul "Your result".
   Bukti: `390-light/E5-AssessmentResult.png`.
8. **D2 ConversationSetup — pilihan tertutup footer.** Bagian "Style"
   terpotong di belakang CTA ganda + bottom nav (KAMBUH D2/S4); user harus
   scroll di celah sempit untuk mengubah style.
   Bukti: `390-light/D2-ConversationSetup.png`.
9. **G1 Progress — radar tak terbaca + Achievements terpotong.** Label
   radar (Fluency/Listening/Vocabulary/Confidence/Grammar) sangat kecil dan
   bertumpuk di kartu sempit; heading "Achievements" tampil tanpa badge
   terlihat (KAMBUH G1/S4). Bukti: `390-light/G1-ProgressOverview.png`.
10. **1440 (semua layar) — bukan design desktop, kolom HP di tengah
    kekosongan.** Kolom maxWidth 560 melayang di lautan ivory/navy polos
    ±440px kiri-kanan tanpa dekorasi, tanpa layout dua kolom; Splash bahkan
    kolom gelap sempit di atas latar krem yang tidak nyambung. Di web
    InstaBox ini yang dilihat user desktop.
    Bukti: `contact-sheets/1440-light-A.png`, `1440-dark-C.png`.

## Temuan sistem lintas layar

| ID | Sev | Cacat | Kambuh? |
|---|---|---|---|
| S1 | M | Formula hero yang sama (gradien violet→coral/pink + Leri kanan + eyebrow pill + bubble kecil) di ±35 layar termasuk layar utilitas (Session security, Privacy, Subscription, Learning preferences). Layar terasa template, bukan ritme board; gradien pink-coral sangat jenuh mendominasi separuh layar di banyak tempat. | KAMBUH S1 lama (dulu ◐, sekarang masih pola utama) |
| S2 | M | Footer sticky CTA + bottom tab bertumpuk memakan ±22–28% tinggi 390 dan memotong konten di tengah teks/kartu (A2, A9, B3, B4, C1, C4, C7, C12, D2, D7, D10, E2, E5, F1, F6, F7, G1, G8). Scroll memang boleh menurut Juragan, tapi potongan di tengah kalimat/kartu terbaca rusak, bukan isyarat scroll. | KAMBUH S4 lama |
| S3 | M | 1440: kolom 560 di tengah latar polos; tidak ada adaptasi desktop sama sekali (lihat 10 terburuk #10). Bottom nav pill ikut sempit melayang. | Baru (web) |
| S4 | M | Dark: kartu peach/soft jadi mauve-cokelat kusam dan IconTile jadi cokelat/abu tercuci (A3–A6, B4, D1 Roleplay, E1, G5–G12); pill putih sisa (C7 "New Word" tak terbaca, speaker, "Start Mission", bubble D5, node/cloud C2) menyilaukan; teks sekunder kontras rendah di kartu navy. | KAMBUH S5 lama sebagian |
| S5 | M | Label berlebihan di mana-mana, melawan kriteria Juragan: eyebrow ALL-CAPS di hampir semua layar ("SPEAK FREELY", "TROUBLESHOOTING", "COMFORT FIRST", "YOUR PLAN" + chip "YOUR PLAN" dobel di F5), pill status dobel ("PROTECTED"+"Safe!", "LESSON COMPLETE"+bubble, "ESTIMATED STARTING LEVEL" 2 baris), chip kategori FAQ, "Current"-like label memang hilang tapi diganti label lain. | KAMBUH S7/S8 lama dalam bentuk baru |
| S6 | m | Blob lavender/peach + sparkle identik di semua layar; di C2 masih ada daun hijau acak melayang di jalur Path (dekorasi tak terarah). | KAMBUH S3 lama sebagian (C2) |
| S7 | m | Pose Leri terbatas (±6 cutout) dipakai berulang di konteks longgar: travel+koper untuk LessonOverview/Catalog/Preferences, coffee untuk hero misi di SignIn/Home/Appearance-preview, celebrate untuk Plans/Milestones/Results. Foto café/croissant masih hero C4/C7/D8 (benar hanya di D8). | KAMBUH S2 lama sebagian |
| S8 | m | Tombol "Previous/Previous phrase" dan state disabled sangat pucat (C6, C8–C10, D9, B3 Resend, F3 CTA, C11 Submit) — terbaca rusak/mati, hierarki aksi sekunder hilang. Radio kosong tanpa makna masih ada di D10 (KAMBUH D10 lama) dan G8. | Sebagian kambuh |
| S9 | M | Copy demo/dev bocor ke UI di ±20 layar: "Demo delivery", "Demo note", "Demo transcript — no audio file in this build", "(demo)", "idempotency in production", "in production", "This device (demo)", "Mia · AI Tutor" (nama tutor tidak konsisten dengan Leri). Di build API pun sebagian string ini adalah copy produk, bukan hanya seed. Ini yang paling membuat app terasa belum jadi. | Baru/naik kelas |
| S10 | m | Animasi tidak bisa diverifikasi dari screenshot statis. Yang terlihat: orb abstrak (A9, D4, D6, D9, F4) menggantikan Leri di momen paling emosional (voice) dan terbaca generik; waveform statis tampil walau "No audio yet" (C7). Floaty/RiseIn/PulseHalo ada di kode, tapi kesan hidupnya belum terbukti visual. | Batas audit |

## Grup A — Splash & Onboarding (A1–A9)

Bukti: `contact-sheets/390-light-A.png`, `390-dark-A.png`, `1440-light-A.png`.

| Layar | Sev | Cacat |
|---|---|---|
| A1 Splash | m | Wordmark + waveform bagus; separuh bawah kosong panjang, spinner kecil tidak optical-center di bawah waveform; di 1440 kolom gelap di atas latar krem tidak nyambung. Logo dobel lama sudah beres. |
| A2 Welcome | M | Bubble kutipan `"I would like a coffee with oat milk,` terpotong footer di tengah kalimat; chip membungkus menyisakan "Daily goals" yatim di baris kedua; Leri besar bagus tapi komposisi bawah dempet. |
| A3 Goal | m | Bubble "Let's go!" di maskot pojok terpotong tepi atas; logo+wordmark diulang di tiap step onboarding (label berlebihan); selain itu rapi. KAMBUH S6 lama sebagian. |
| A4 Experience | m | Rapi dan berikon (perbaikan lama bertahan); radio kosong besar di kanan terasa flat dibanding kartu playful; logo berulang. |
| A5 Daily | m | Ikon bervariasi (perbaikan bertahan); kartu pilihan flat putih berderet, tidak ada rasa 3D/gamifikasi selain ikon kecil. |
| A6 Interests | M | Kartu "A taste of your dialogues" hollow: satu kutipan kecil di kartu besar dengan ruang kosong; chip topik tanpa ikon; kartu "2 selected" peach kusam di dark. |
| A7 Plan | m | Jauh lebih baik dari lama (statistik+goals terisi); eyebrow "ESTIMATED STARTING LEVEL" 2 baris sempit (KAMBUH S8), bubble "Ready?" label tak perlu. |
| A8 Notifications | m | Hero formula S1; chip jam membungkus tidak rata (3+2), "Not now" teks polos jauh dari CTA. |
| A9 Microphone | M | Kartu orb abstrak sangat tinggi dan hollow di tengah; "Demo note" terpotong footer; momen izin mic tidak memakai Leri sama sekali. |

## Grup B — Auth (B1–B7)

Bukti: `contact-sheets/390-light-B.png`, `390-dark-B.png`.

| Layar | Sev | Cacat |
|---|---|---|
| B1 SignIn | M | Hero misi kopi besar tidak relevan untuk sign-in dan mendesak form; celah kosong sebelum footer; label "TODAY'S MISSION" berlebihan. |
| B2 CreateAccount | M | Form flat panjang; toggle off pucat hampir tak terlihat; tidak ada indikator kekuatan password; kartu travel di bawah terasa tempelan. |
| B3 VerifyEmail | M | Redundan: 6 kotak digit kosong PLUS input "6-digit code" penuh di bawahnya; "Resend code in 30s" pucat seperti disabled; kartu "Almost there" terpotong footer; copy "Demo delivery" + kode tampil. |
| B4 ForgotPassword | M | Kartu "While you wait…" terpotong footer di tengah kalimat ("Nothing is lost" hilang); langkah reset bagus tapi layar dempet bawah. |
| B5 ResetPassword | m | Cukup rapi; kartu peach tip bagus; "Demo delivery" copy dev. |
| B6 SocialSignIn | K | Layar placeholder "COMING LATER" utuh + separuh bawah kosong (10 terburuk #5). Melanggar standar tanpa placeholder. |
| B7 SessionSecurity | M | Hero gradien raksasa untuk layar pengaturan keamanan; "PROTECTED"+"Safe!" label dobel; daftar Devices dempet ke bottom nav. Label "Current" lama sudah hilang. |

## Grup C — Home & Learning (C1–C12)

Bukti: `contact-sheets/390-light-C.png`, `390-dark-C.png`, zoom C1/C7.

| Layar | Sev | Cacat |
|---|---|---|
| C1 Home | K | Quick Practice terpotong tengah label di belakang nav (KAMBUH, 10 terburuk #3); dua kartu statistik atas sempit, ring+bar+angka bertumpuk; badge streak/notif dempet. Hero misi sendiri bagus. |
| C2 Path | M | Jalur sparse/hollow di separuh bawah, node hanya 3 terlihat; daun hijau acak masih ada (KAMBUH S3); label "B1/Everyday Talk" menempel garis; cloud putih di bawah Leri menyilaukan di dark. Satu warna jalur sesuai keputusan, tidak dinilai. |
| C3 Catalog | M | Hero besar + search + 3 rail chip memakan ±70% layar, kursus pertama baru mengintip; chip rail terpotong kanan ("Vocat…", "Save…") terbaca rusak walau memang rail horizontal. Perbaikan lama (kursus terlihat) hanya sebagian. |
| C4 CourseDetail | K | Lesson pertama tertutup CTA (KAMBUH, 10 terburuk #6); hero foto croissant untuk kursus umum; chip "Skills covered" label berlebihan. |
| C5 LessonOverview | m | Hero travel-Leri untuk lesson "Making plans" konteks longgar; daftar "In this lesson" kartu hollow (2 baris di kartu tinggi). |
| C6 LessonContent | M | Formula hero+bubble "Let's start gently — one step at a time." yang sama persis di C6/C8/C9/C10; judul header dan isi hero mengulang; "Previous" pucat seperti mati. |
| C7 Vocabulary | K | Dark: "New Word" putih-di-atas-putih tak terbaca; 390: Listen/Practise tertutup footer Saved (KAMBUH); foto café tak berhubungan dengan kata "confident"; waveform tampil walau "No audio yet". |
| C8 Grammar | M | Sama seperti C6 (hero+bubble identik, Previous pucat); kartu "Grammar focus" flat. |
| C9 Listening | M | Sama seperti C6; kartu "Listening sample" + "Demo transcript — no audio file in this build" copy dev; tombol Hide transcript dempet footer. Croissant lama sudah pensiun dari sini. |
| C10 Reading | M | Sama seperti C6; artikel terpotong footer; kontrol A-/A+ melayang tanpa konteks jelas. |
| C11 Writing | M | Area menulis tidak terlihat di 390 (hanya prompt + dua tombol); hierarki aneh: "Get feedback" di atas "Submit writing" yang pucat; editor baru terlihat di 1440. Prompt utuh (perbaikan lama bertahan). |
| C12 Complete | M | Teks "One useful insight" terpotong CTA di tengah kalimat; tumpukan 3 aksi (Next/Back/Practise) memakan bawah; statistik +40/1240/12 bagus. |

## Grup D — AI Tutor & Voice (D1–D10)

Bukti: `contact-sheets/390-light-D.png`, `390-dark-D.png`, zoom D7.

| Layar | Sev | Cacat |
|---|---|---|
| D1 TutorHome | M | Hanya 2 mode terlihat, sisanya di bawah fold (KAMBUH sisa gap lama); kuota teks kecil di dalam hero ("Text messages today: 7/30") dempet dan label berlebihan; kartu Roleplay peach kusam di dark. |
| D2 Setup | K | "Style" tertutup footer CTA ganda (KAMBUH, 10 terburuk #8); hero besar untuk layar pengaturan sesi. |
| D3 TextConversation | M | Separuh tengah kosong melompong; chip saran + input + Send dempet di bawah; Send pucat; "Report/Regenerate" teks kecil tanpa affordance; copy "Demo simulation: replies are generated locally". |
| D4 VoiceReady | M | Kartu orb abstrak tinggi dan hollow di bawah; tidak ada Leri di momen siap bicara; label "AI VOICE TUTOR · DEMO" berlebihan. |
| D5 VoiceActive | M | Paling dekat board tapi dempet: header, orb, waveform, 2 bubble, kartu skor 92/100 dengan 3 sub-skor, dan kontrol bawah bertumpuk; nama "Mia · AI Tutor" tidak konsisten (Leri); bubble putih menyilaukan di dark; bottom nav hilang tanpa transisi bahasa visual yang jelas. |
| D6 Processing | m | Rapi; kartu sangat tinggi dengan ruang kosong di tengah; orb abstrak lagi. |
| D7 Results | K | Toast menimpa "Return Home", Fluency terpotong, confetti menimpa judul (10 terburuk #2); eyebrow "PRONUNCIATION SCORE (DEMO SIMULATION)" 2 baris; "0 words spoken (typed)" membingungkan. |
| D8 Roleplay | m | Foto café konteks benar di sini; kartu objective masih agak flat; dua CTA voice/text bertumpuk + nav = bawah dempet. |
| D9 Pronunciation | M | Orb abstrak + kartu target phrase tinggi hollow; "Demo transcript" copy dev; Previous phrase pucat; kontrol kecepatan lama sudah tidak terpotong tapi footer+nav tetap dempet. |
| D10 TutorError | M | Radio circle kosong di daftar error masih ada — affordance salah (KAMBUH D10 lama, dulu diklaim beres); daftar terpotong footer; hero besar untuk layar error. |

## Grup E — Assessment (E1–E6)

Bukti: `contact-sheets/390-light-E.png`, `390-dark-E.png`, zoom E3.

| Layar | Sev | Cacat |
|---|---|---|
| E1 Center | m | Chip skill sekarang rapi (perbaikan bertahan); hero reading bagus; kartu Placement/Skill check flat dan ikon tile kusam di dark. |
| E2 Instructions | M | Kartu "Rules" terpotong footer di baris pertama aturan; kartu Format teks polos flat. |
| E3 Question (empty) | M | Empty state: separuh bawah kosong, CTA jauh di bawah dua kartu pilihan (KAMBUH sisa gap lama); ikon clipboard kecil merah di depan "Leri is cheering you on" terbaca seperti glyph hilang. |
| E4 Pause | M | Hierarki tombol sudah benar (perbaikan bertahan), tapi kartu hollow besar dengan ring "0 answered" + statistik 0/—/Untimed dobel dan membingungkan; ruang kosong besar. |
| E5 Result | K | "Skill breakdown" tanpa isi terlihat, tertutup tumpukan CTA (KAMBUH, 10 terburuk #7); confetti menimpa judul. |
| E6 AnswerReview | m | Bagus; kolom teks penjelasan sempit di kartu intro; chip "Grammar · multiple choice" + "Correct · 10/10" label dobel. |

## Grup F — Subscription (F1–F7)

Bukti: `contact-sheets/390-light-F.png`, `390-dark-F.png`.

| Layar | Sev | Cacat |
|---|---|---|
| F1 Plans | M | Ikon medali/badge dipakai sebagai daftar fitur (salah metafora), label di bawahnya patah dempet ("300/month Tutor minutes"); kartu Free terpotong nav; "Demo pricing" copy dev. Label "Your plan" sudah sesuai perbaikan lama. |
| F2 Comparison | M | Tabel tidak lagi memecah kata (perbaikan bertahan) tapi teks sangat kecil, kolom sempit, sel membungkus 2–3 baris — dempet dan flat, jauh dari playful premium. |
| F3 Checkout | K | CTA mati, checkbox konfirmasi di bawah fold tak terlihat, harga "(demo)" (10 terburuk #4). Penjelasan total+pajak sudah ada (perbaikan lama) tapi hierarki aksinya rusak. |
| F4 Processing | M | Kartu orb di atas, separuh bawah kosong melompong; copy dev "(idempotency in production)"; tidak ada nav/aksi — layar terasa menggantung. |
| F5 Manage | m | Eyebrow "YOUR PLAN" + pill "YOUR PLAN" dobel (KAMBUH S7 bentuk baru); daftar menu rapi; hero besar untuk layar kelola. |
| F6 Cancellation | M | Tombol "Cancel subscription" oranye-merah hampir sekeras "Keep Pro" — hierarki retensi lemah; input alasan terpotong footer; dua CTA besar + nav dempet. |
| F7 UsageQuota | M | Ring + bar menampilkan angka sama dua kali di dua kartu (KAMBUH sisa gap lama); kartu Text messages terpotong CTA. |

## Grup G — Progress & Profile (G1–G13)

Bukti: `contact-sheets/390-light-G.png`, `390-dark-G.png`.

| Layar | Sev | Cacat |
|---|---|---|
| G1 Progress | K | Radar tak terbaca + Achievements terpotong (KAMBUH, 10 terburuk #9); kartu "At a glance" sempit, teks menempel tepi. |
| G2 SkillDetail | M | Angka sama tiga kali: "62/100" + ring "62%" + statistik 48/62/62; kartu grafik hollow (garis tipis di kartu besar, KAMBUH G2 lama sebagian). |
| G3 History | m | Chip filter membungkus 2 baris tidak rata; kartu riwayat flat; item ketiga terpotong nav. |
| G4 Milestones | M | Badge earned kecil dengan label mungil; kartu "Earned" hollow di bawah badge; "Coming up" terpotong. Daftar redundan lama sudah hilang. |
| G5 Profile | M | Hero profil dempet chip bertumpuk (Est. B1, Free plan, 12-day streak, 1240 XP, Goal…) — label berlebihan; menu di bawah flat. |
| G6 EditProfile | M | Kartu avatar tinggi hollow (inisial + Leri kecil di ruang kosong); "Save changes" melayang di tengah layar dengan ruang kosong di bawahnya di 390, dan di 1440 "Learning goals" mengintip di atas nav (KAMBUH G6 lama sebagian). |
| G7 Preferences | M | Hero gradien raksasa untuk layar pengaturan; "Target accent" heading tanpa isi terlihat di 390. |
| G8 Appearance | M | Kartu Preview besar mendominasi dan terpotong nav; radio kosong flat; preview memakai hero kopi yang sama (S7). |
| G9 Language | m | Baris pilihan flat berderet; "Text preview" terpotong nav; eyebrow "COMFORT FIRST" label berlebihan. |
| G10 Notifications | M | Judul tidak lagi pecah (perbaikan bertahan), tapi tombol "Mark read" (bukan "Mark all read") sempit menempel header; separuh bawah kosong; chip "12-day streak" + "New" label bertumpuk. |
| G11 Privacy | M | Hero gradien besar untuk layar consent; toggle off knob putih menonjol di dark; "Audio retention" heading tanpa isi terlihat. |
| G12 Help | m | FAQ berikon (perbaikan bertahan) tapi chip kategori "Learning/Voice" label berlebihan; hero besar; item ketiga terpotong. |
| G13 SignOutDelete | m | Hierarki destruktif benar; kartu flat teks dinding; eyebrow "ACCOUNT" + bubble "See you soon" label berlebihan; ruang kosong bawah. |

## Dark mode (64 layar, bukan hanya 12 kunci)

Dark secara umum **tidak menyilaukan**: latar navy ink, kartu surface
terbaca, secondary tidak lagi putih polos, hero gradien tetap hidup.
Yang rusak spesifik: (1) pill/elemen putih sisa — C7 "New Word" tak terbaca
(kritis), speaker C7, "Start Mission" C1, bubble tutor D5, cloud/node C2;
(2) kartu peach/soft dan IconTile jadi mauve-cokelat kusam di ±20 layar
(S4); (3) teks sekunder dan label eyebrow kontras rendah di kartu navy;
(4) gradien pink-coral hero terasa lebih jenuh/menyala di atas navy
dibanding light. Bukti: `contact-sheets/390-dark-{A..G}.png`.

## 1440 (desktop web)

Semua 64 layar adalah kolom mobile 560px di tengah latar polos (S3).
Konsekuensi visual: ±61% lebar layar kosong, tidak ada hierarki desktop,
bottom nav pill sempit melayang, Splash/voice dark column tidak menyambung
dengan latar. Keuntungan satu-satunya: lebih banyak konten terlihat
sehingga beberapa potongan footer 390 hilang (C7 Listen/Practise terlihat,
C11 editor terlihat, E5 bar terlihat) — yang membuktikan potongan di 390
adalah masalah kepadatan, bukan konten. Bukti:
`contact-sheets/1440-{light,dark}-{A..G}.png`.

## Status temuan lama (AUDIT_DESIGN.md 23 Des)

- **Kambuh penuh**: C1, C4, D2, D10 (radio), E5, G1 (potongan), S1 (hero
  template), S4 (footer+tab).
- **Kambuh sebagian**: S2 (pose/foto konteks), S3 (daun C2), S5 (dark kusam
  + pill putih), S6 (bubble maskot pojok), S7/S8 (label/eyebrow bentuk
  baru), C3, C7, D1, E3, F7, G2, G6.
- **Bertahan beres**: G10 judul tidak pecah, F2 kata tidak pecah, E4
  hierarki tombol, A4/A5 ikon, B3 kotak digit (tapi kini redundan dengan
  input), label "Current" hilang, croissant pensiun dari C9/C10, C11 prompt
  utuh, dark secondary tidak putih.

## Batas jujur audit ini

- Screenshot dari build demo seed; state API nyata di InstaBox (akun baru
  kosong, error 503 voice/text, katalog server) tidak diaudit visual di
  sini dan bisa lebih kosong dari seed.
- Animasi (Floaty/RiseIn/PulseHalo/Twinkle, reduced-motion) tidak dinilai
  dari screenshot statis; perlu rekaman/video untuk menilai "hidup".
- Interaksi (tap target, scroll, keyboard menutupi form di 390) tidak
  diuji; yang dinilai komposisi statis di atas fold.
- Tidak ada kode diubah, tidak ada commit/push. Artefak audit: laporan ini
  + 256 screenshot + 28 contact sheet di
  `apps/mobile/docs/screenshots/audit-design-25/` (PNG lokal, tidak ikut
  snapshot konektor).
