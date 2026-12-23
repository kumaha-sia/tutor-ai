# Audit Design Menyeluruh LERIVO — 23 Des 2026

Acuan: board LERIVO (playful premium violet–coral, ilustrasi 3D, gamifikasi hidup,
kepadatan ritmis, hierarki kuat). Kriteria koreksi Juragan: tidak datar; tidak dempet
(scroll boleh, yang penting bagus); animasi + kesan 3D hidup; tidak ada label berlebihan
seperti "Current"; satu bahasa visual konsisten (jalur Path satu warna seragam — tidak
diubah); kartu tidak kosong melompong; dekorasi terarah, bukan confetti acak; maskot
menyatu, bukan terjebak kotak gambar.

Metode: melihat contact sheet grup A–G + dark-mode (64 light + 12 dark di
`apps/mobile/docs/screenshots/all/`) terhadap board, lalu memverifikasi temuan di kode
(sebagian screenshot terbukti basi terhadap commit terakhir, mis. badge "Current" di C2
sudah dihapus di kode — ditandai STALE).

Severitas: **K** kritis (terlihat rusak/terpotong/menyesatkan), **M** mayor (datar,
dempet, kosong, hierarki salah, monoton), **m** minor (polish/konsistensi).
Status diisi setelah perbaikan + screenshot ulang: ✅ beres, ◐ sebagian, ❌ tersisa.

## Temuan lintas layar (sistem)

| ID | Sev | Cacat | Status |
|---|---|---|---|
| S1 | M | Formula hero yang sama persis (gradien violet→coral + Leri kanan + eyebrow pill + bubble) di ±30 layar → monoton, layar terasa template, bukan ritme board | ◐ sebagian — lihat sisa gap |
| S2 | M | Hanya 3 pose maskot (coffee/cloud/celebrate) + 1 foto café dipakai berulang di konteks salah (croissant untuk listening voicemail & reading) | ✅ |
| S3 | M | Blob lavender besar di kanan-atas + peach kiri + sparkle/daun acak identik di semua layar; tepi lingkaran keras terbaca sebagai "slab" dan daun hijau acak = dekorasi tak terarah | ✅ |
| S4 | M | Footer sticky + bottom tab bertumpuk memakan ±25% layar; konten terpotong di belakang footer terlihat seperti rusak (C1, C4, D2, E5, G6) | ◐ sebagian — lihat sisa gap |
| S5 | M | Dark mode: tombol secondary putih menyilaukan (A2/B1/E5), kartu peach/soft jadi cokelat kusam (D1 Roleplay, E1 Skill check), IconTile pucat tercuci | ✅ |
| S6 | m | Maskot kecil pojok kanan-atas header onboarding/auth berulang identik, bubble terpotong tepi | ◐ sebagian — lihat sisa gap |
| S7 | m | Label "Current"/"Current plan"/"CURRENT PLAN" berlebihan (B7, F1, F5) — kriteria Juragan | ✅ |
| S8 | m | Eyebrow pill di hero kadang 2 baris sempit ("ESTIMATES, NOT CERTIFICATES", "TODAY'S SPEAKING MISSION") | ✅ |

## Grup A — Splash & Onboarding (A1–A9)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| A1 Splash | m | Bagus; logo app-icon + wordmark dobel, ruang bawah kosong panjang | ◐ sebagian — lihat sisa gap |
| A2 Welcome | M | Dark: tombol secondary putih menyilaukan (S5); light bagus | ✅ |
| A3 Goal | m | Bagus; maskot pojok kecil (S6) | ✅ |
| A4 Experience | M | Baris pilihan tanpa ikon (A3/A5 berikon) → datar, tidak konsisten; kartu putih polos berderet | ✅ |
| A5 Daily | m | Ikon jam sama untuk semua durasi; subtitle "Light and easy" dobel untuk 5 & 15 mnt | ✅ |
| A6 Interests | m | Kartu "taste" polos; chip tanpa ikon topik | ✅ |
| A7 Plan | M | Tiga kartu putih kosong melompong (Daily target/Your goals/First lesson) di bawah hero — hierarki jatuh | ✅ |
| A8 Notifications | m | Bagus; hero formula S1 | ✅ |
| A9 Microphone | m | Bagus (orb hidup); kartu deep sangat tinggi | ✅ |

## Grup B — Auth (B1–B7)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| B1 SignIn | M | Hero misi besar mendesak form; dark secondary putih (S5) | ✅ |
| B2 CreateAccount | M | Form datar panjang, area toggle kosong, tidak ada penanda kekuatan password/visual | ✅ |
| B3 VerifyEmail | M | Tengah layar kosong; field kode 6 digit berupa input teks biasa tanpa kotak digit | ✅ |
| B4 ForgotPassword | M | Separuh bawah kosong melompong; langkah reset teks polos tanpa nomor visual | ✅ |
| B5 ResetPassword | m | Cukup; kartu tip peach bagus | ✅ |
| B6 SocialSignIn | m | Hero S1; kartu "production must handle" teks dinding | ✅ |
| B7 SessionSecurity | M | Label "Current" hijau (S7); konten terpotong footer+tab (S4) | ✅ |

## Grup C — Home & Learning (C1–C12)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| C1 Home | K | Quick Practice terpotong di tepi bawah — hanya ikon terlihat, terlihat rusak (S4); board menampilkan kartu utuh | ✅ |
| C2 Path | — | Screenshot STALE: badge "Current" sudah dihapus di kode, jalur sudah satu warna; node multicolor sesuai board, tidak diubah | ✅ |
| C3 Catalog | K | 4 baris chip filter memenuhi layar, daftar kursus tidak terlihat sama sekali di atas fold | ✅ |
| C4 CourseDetail | M | Heading "Lessons" tanpa satu pun lesson terlihat; CTA melayang di ruang kosong | ◐ sebagian — lihat sisa gap |
| C5 LessonOverview | m | Foto café lagi (S2); daftar isi terpotong footer | ✅ |
| C6 LessonContent | m | Hero S1; judul layar = judul hero dobel | ✅ |
| C7 Vocabulary | M | Board punya Listen + Record & Check; di sini hanya tombol Saved — aksi speaking hilang, bawah kosong | ✅ |
| C8 Grammar | m | Sama seperti C6 (judul dobel, S1) | ✅ |
| C9 Listening | M | Foto croissant untuk voicemail manajer (S2); judul dobel | ✅ |
| C10 Reading | M | Foto croissant lagi (S2); judul dobel | ✅ |
| C11 Writing | K | Teks prompt di hero terpotong di tengah kalimat ("how your work will be…"), blok gradien raksasa, area menulis tidak terlihat | ✅ |
| C12 Complete | m | Bagus; confetti di kartu XP agak acak tapi terarah ke perayaan | ✅ |

## Grup D — AI Tutor & Voice (D1–D10)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| D1 TutorHome | M | Dark: kartu Roleplay peach jadi cokelat kusam (S5); hanya 2 mode terlihat, sisanya terpotong | ◐ sebagian — lihat sisa gap |
| D2 Setup | M | Bagian Style tertutup footer CTA (S4); hero S1 besar | ✅ |
| D3 TextConversation | m | Chip saran + input dempet di bawah; ruang chat sempit | ✅ |
| D4 VoiceReady | m | Bagus; bubble maskot kecil di kaki kartu | ✅ |
| D5 VoiceActive | m | Paling dekat board; bagus | ✅ |
| D6 Processing | m | Bagus | ✅ |
| D7 Results | m | Hero S1; bar skor terpotong footer | ✅ |
| D8 Roleplay | M | Foto café (konteks benar di sini) tapi kartu objective polos kosong | ✅ |
| D9 Pronunciation | m | Bagus; kontrol kecepatan terpotong footer | ✅ |
| D10 TutorError | M | Radio circle kosong di daftar error tidak bermakna (bukan pilihan) — affordance salah | ✅ |

## Grup E — Assessment (E1–E6)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| E1 Center | M | Chip skill membungkus 2 baris berantakan di kartu Placement; dark peach kusam (S5) | ✅ |
| E2 Instructions | m | Kartu Format/Rules teks polos; cukup | ✅ |
| E3 Question (empty) | M | Empty state: separuh bawah kosong, maskot jauh dari CTA | ◐ sebagian — lihat sisa gap |
| E4 Pause | K | Hierarki terbalik: Resume terlihat disabled pucat, Abandon merah menyala paling menonjol | ✅ |
| E5 Result | M | "Skill breakdown" tertutup footer (S4); dark secondary putih (S5) | ✅ |
| E6 AnswerReview | m | Bagus | ✅ |

## Grup F — Subscription (F1–F7)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| F1 Plans | M | Label "Current plan" (S7); kartu Free terpotong tab | ✅ |
| F2 Comparison | K | Tabel dempet: kata pecah "Assessmen-ts", "Personaliza-tion", kolom sempit | ✅ |
| F3 Checkout | K | Harga membingungkan $65.99 vs $59.99 tanpa penjelasan; CTA terlihat disabled pucat | ✅ |
| F4 Processing/Success | m | Bagus | ✅ |
| F5 Manage | m | Eyebrow "CURRENT PLAN" (S7); daftar bagus | ✅ |
| F6 Cancellation | m | Bagus; hierarki Keep Pro benar | ✅ |
| F7 UsageQuota | m | Bagus; ring + bar dobel untuk angka sama | ◐ sebagian — lihat sisa gap |

## Grup G — Progress & Profile (G1–G13)

| Layar | Sev | Cacat | Status |
|---|---|---|---|
| G1 Progress | M | Achievements terpotong tab (S4); kartu radar+minggu sempit | ✅ |
| G2 SkillDetail | M | Kartu Trend kosong melompong (grafik tipis di kartu besar) | ✅ |
| G3 History | m | Bagus | ✅ |
| G4 Milestones | M | Daftar teks kecil di bawah badge mengulang label badge (redundan, dempet) | ✅ |
| G5 Profile | m | Bagus; dark bagus | ✅ |
| G6 EditProfile | M | "Learning goals" terpotong footer (S4); kartu avatar tinggi kosong | ◐ sebagian — lihat sisa gap |
| G7 Preferences | m | Bagus | ✅ |
| G8 Appearance | m | Kartu Preview besar mendominasi; cukup | ✅ |
| G9 Language | m | Bagus | ✅ |
| G10 Notifications | K | Judul pecah "Notification-s" karena tombol Mark all read mendesak header | ✅ |
| G11 Privacy | m | Bagus | ✅ |
| G12 Help | m | Baris FAQ polos tanpa ikon, datar | ✅ |
| G13 SignOutDelete | m | Bagus; hierarki destruktif benar | ✅ |

## Dark mode (12 layar kunci)

Selain S5: hero gradien tetap hidup dan bagus; kartu surface navy terbaca; teks
sekunder cukup kontras; blob dekorasi di dark lebih halus daripada light. Yang rusak
hanya secondary putih, peach/soft kusam, dan IconTile pucat.

## Ringkasan hitungan

- Kritis: 7 (C1, C3, C11, E4, F2, F3, G10)
- Mayor: 27 (termasuk 5 sistem S1–S5)
- Minor: ±30
- Bukan cacat: C2 (screenshot basi; kode sudah sesuai keputusan Juragan)

## Perbaikan yang dilakukan

Sistem (ui.tsx/tokens): 2 ilustrasi 3D baru sekeluarga Leri (leri-reading: membaca
buku; leri-travel: koper coral + pesawat) + cutout transparan; varian gradien hero
sunset/violet untuk memecah monoton S1; blob dekorasi diperlembut, daun acak dihapus
(S3); footer sticky lebih ramping (S4); tombol secondary dark = surface navy, kartu
peach/soft dark = violet kaya, IconTile/pastel dark-safe (S5); judul header tidak
pernah pecah di tengah kata (G10); label Current dihapus/diganti ✓ Your plan (S7).

Per grup: A4 ikon level, A5 ikon+subtitle bervariasi, A7 kartu statistik+goals+first
lesson berilustrasi, maskot header onboarding berganti pose per step. B1 hero sunset
lebih pendek, B2 kartu travel, B3 kotak digit kode hidup, B4 langkah bernomor berikon
+ kartu reading, B6 hero travel violet, B7 ✓ menggantikan "Current". C1 dipadatkan
sampai Quick Practice utuh di atas fold seperti board, C3 filter jadi 2 rail horizontal
(kursus terlihat), C4/C5/C9/C10 ilustrasi sesuai konteks (travel/reading/cloud —
croissant pensiun dari listening/reading), C6/C8 judul hero = judul step (tidak dobel),
C7 foto lebih pendek + Listen terlihat, C11 prompt utuh di kartu baca + editor terlihat.
D2 hero pendek + ikon di semua pilihan, D7 sunset, D8 objective berikon + opening line
speech bubble, D10 violet. E1 chip ramping + hero reading, E3 maskot reading, E4
hierarki dibalik benar (aksi utama selalu gradien, abandon tidak berteriak; tanpa sesi
CTA = ke assessment center), E5 ring lebih kecil. F1 ✓ Your plan, F2 label tabel
dipendekkan (Tests/Your path/Courses) + kolom lega — tidak ada kata pecah, F3 harga
utama $59.99/year dengan total+pajak dijelaskan, CTA menjelaskan syaratnya, F5/F7
eyebrow/gradien. G1 grafik dipadatkan (Achievements terlihat), G2 statistik trend,
G4 daftar redundan dihapus, G7 hero travel sunset, G10 judul utuh, G12 FAQ berikon.

Verifikasi: screenshot ulang 64 light + 12 dark + contact sheet A–G/dark, audit ulang
visual terhadap daftar ini (2 iterasi: iterasi 2 memperbaiki G10 yang masih pecah,
C1/C4/C7/G1 yang masih terpotong, B2 toggle tertutup footer). tsc --noEmit bersih,
expo export web + Android sukses. Jalur Path tidak diubah (satu warna tetap).

## Sisa gap jujur

- S1 ◐: formula hero masih kerangka yang sama di banyak layar (itu bahasa visualnya),
  tapi sekarang bervariasi pose (5 maskot + foto café), gradien (hero/sunset/violet/
  navy/coral) dan tinggi. Layar utilitas (form/pengaturan) tetap lebih tenang daripada
  board — disengaja agar tidak dempet, tapi belum sehidup Home/Path.
- S4 ◐: footer sticky + tab tetap bertumpuk di layar ber-CTA; konten di bawah fold
  terpotong sebagian adalah isyarat scroll yang wajar, tapi di C4 lesson pertama baru
  mengintip dan di G6 "Learning goals" masih di bawah footer.
- E3 ◐: empty state masih menyisakan ruang kosong di bawah dua kartu pilihan.
- A1: logo app-icon + wordmark masih dobel (minor, terasa seperti splash brand).
- D1: mode praktik ke-3 dst. tetap di bawah fold (scroll).
- F7: ring + bar masih menampilkan angka yang sama dua kali.
- Aset biner (ilustrasi webp baru, screenshot PNG) hanya lokal — snapshot konektor
  GitHub hanya teks, jadi remote tidak memuatnya.
- Animasi (Floaty/RiseIn/PulseHalo/Twinkle, hormat reduced-motion) tidak bisa dinilai
  dari screenshot statis; yang terverifikasi visual adalah komposisi/warna/hierarki.

- Koreksi 23 Des malam: flipper kiri Leri besar di Welcome (cutout cloud) yang putih
  karena proses cutout kini violet senada flipper kanan/badan; icon tidak diubah.
  Aset webp hasil perbaikan hanya lokal (snapshot konektor hanya teks).
