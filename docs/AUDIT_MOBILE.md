# Audit Frontend Mobile — LERIVO UI Lengkap (64 layar)

Audit implementasi `apps/mobile/` terhadap design system v1.0 (64 screen
A1–G13) dan implementation pack 12/14, 23 Des 2026. Status di bawah adalah
status **demo lokal interaktif**: semua layar berfungsi penuh di perangkat
dengan data layer mock bertipe, tanpa backend/AI/audio/pembayaran nyata.
Batas itu dinyatakan di UI dan README, bukan disembunyikan.

## Bukti verifikasi

- `npm run typecheck` (tsc strict): bersih.
- `npx expo export --platform web`: sukses (bundle web 1,16 MB JS).
- `npx expo export --platform android`: sukses (Hermes bytecode 2,31 MB).
- Screenshot ulang 64 screen light + 12 dark + contact sheet per grup A–G:
  `apps/mobile/docs/screenshots/all/` dan `.../contact-sheets/` (lokal;
  PNG biner tidak ikut snapshot konektor).
- Smoke test repository (koreksi tutor, feedback writing, error offline): lulus.
- Grep placeholder: tidak ada Segera/ComingSoon/TODO di `src/` + `App.tsx`.

## Redesign visual 23 Des 2026 (arah playful premium violet-coral)

Juragan menilai design awal jelek/datar dan memilih arah 1 dari tiga
konsep gambar: playful premium violet-coral. Design system dibangun ulang
total, bukan tambal sulam: latar warm ivory `#FFF8F0` + blob pastel (dark
navy-ink `#100D2B`), palet indigo/violet/coral/peach/lavender, kartu radius
26–32 berbayangan berlapis, hero card gradien diagonal violet→magenta→coral,
maskot Leri (penguin vektor dalam kode), ring XP gradien, orb suara
bercahaya + waveform, jalur belajar berkelok dotted dengan node warna-warni,
badge medali pastel, tombol pill gradien, tab bar melayang. Gradien dibuat
dalam kode (strip terinterpolasi) tanpa dependensi baru/hotlink. Navigasi
bertipe, data layer, state demo, interaktivitas, tema light/dark/system
dipertahankan. Gap jujur: banding gradien tipis di zoom besar, maskot
vektor sederhana bukan ilustrasi 3D, belum diuji perangkat Android fisik
(bukti: export Android sukses, screenshot dari build web).

## Redesign fidelitas acuan 23 Des 2026 sore (ditolak → dibangun ulang)

Juragan menolak redesign pagi: masih datar, maskot vektor, tanpa ilustrasi
3D. Dibangun ulang meniru board acuan 5 layar (Home, Voice, Path, Progress,
Lesson) sedekat mungkin: aset ilustrasi 3D asli digenerate
(`apps/mobile/assets/illustrations/`: leri-coffee, leri-cloud,
leri-celebrate, cafe-lesson .webp), font Plus Jakarta Sans + Inter asli,
gradien sungguhan expo-linear-gradient, orb 3D SVG bercahaya berdenyut,
area chart + radar, ring XP SVG, node jalur 3D bounce, confetti Animated.
Maskot vektor dan gradient strip dihapus total. Verifikasi: tsc bersih,
export web + Android sukses, screenshot 64 light + 12 dark + 8 contact sheet
dibandingkan visual dengan board acuan. Aset .webp + PNG screenshot biner
tidak ikut snapshot konektor (lokal; perlu push git biasa dari mesin
Juragan agar remote persis sama). Belum diuji device Android fisik.

## Tabel 64 screen

### A. Splash & onboarding

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| A1 | Splash | `Splash` | ✅ Splash + routing sesi/onboarding, state offline startup |
| A2 | Welcome | `Welcome` | ✅ Welcome, CTA onboarding/sign-in |
| A3 | Learning goal | `OnboardingGoal` | ✅ Goal multi-select, validasi min 1 |
| A4 | Current experience | `OnboardingExperience` | ✅ Self-estimate level, bukan klaim CEFR |
| A5 | Daily commitment | `OnboardingDaily` | ✅ Target harian 5–30 mnt tersimpan ke prefs |
| A6 | Learning interests | `OnboardingInterests` | ✅ Interests chips multi-select |
| A7 | Learning plan preview | `OnboardingPlan` | ✅ Plan preview dari jawaban onboarding nyata |
| A8 | Notifications permission | `OnboardingNotifications` | ✅ Pilihan reminder tersimpan; OS prompt tidak dipanggil (demo jujur) |
| A9 | Microphone permission pre-prompt | `OnboardingMicrophone` | ✅ Pre-prompt mic + alternatif text-only |

### B. Authentication

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| B1 | Sign in | `SignIn` | ✅ Validasi, invalid creds, rate-limit 3x→30s, offline |
| B2 | Create account | `CreateAccount` | ✅ Validasi lengkap, strength meter, consent marketing opt-in |
| B3 | Email verification | `VerifyEmail` | ✅ Kode 6 digit (demo tampil), resend timer, ganti email |
| B4 | Forgot password | `ForgotPassword` | ✅ Copy privacy-preserving, resend |
| B5 | Reset password | `ResetPassword` | ✅ Kode reset + password baru + strength + sukses |
| B6 | Social sign-in | `SocialSignIn` | ✅ Provider belum dikonfigurasi — jujur + jalur email |
| B7 | Session and account security | `SessionSecurity` | ✅ Device list/revoke, reauth password, sign out |

### C. Home & learning

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| C1 | Home dashboard | `Home` | ✅ Greeting, level/XP/streak, daily goal, rekomendasi, quick practice, skill, chart mingguan |
| C2 | Learning path | `LearningPath` | ✅ Path per kursus, state completed/in-progress/available/locked + alasan lock |
| C3 | Course catalog | `CourseCatalog` | ✅ Search + filter skill/level/topic/saved + sort + empty/reset |
| C4 | Course detail | `CourseDetail` | ✅ Outcome, level, skill, prasyarat, daftar lesson, gate Pro |
| C5 | Lesson overview | `LessonOverview` | ✅ Objective, isi lesson, vocab preview, bookmark, resume |
| C6 | Lesson content | `LessonContent` | ✅ Player blok: explanation/dialogue/vocab/question/speaking/audio/writing, prev/next, report |
| C7 | Vocabulary detail | `VocabularyDetail` | ✅ Definisi, fonetik, contoh, terjemahan ID opsional, related, save word |
| C8 | Grammar lesson | `GrammarLesson` | ✅ Grammar pattern + common mistake + practice |
| C9 | Listening lesson | `ListeningLesson` | ✅ Sample player + transcript toggle + comprehension |
| C10 | Reading lesson | `ReadingLesson` | ✅ Artikel, text-size, tap vocab, comprehension |
| C11 | Writing lesson | `WritingLesson` | ✅ Editor, word count, autosave draft, feedback, revisi, submit |
| C12 | Lesson completion | `LessonComplete` | ✅ XP nyata, insight, next lesson/Home/tutor |

### D. AI Tutor & voice

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| D1 | AI Tutor landing | `TutorHome` | ✅ Tutor, usage minutes, 6 mode, recent conversations |
| D2 | Conversation setup | `ConversationSetup` | ✅ Scenario/difficulty/style/voice/accent/correction/durasi |
| D3 | Text conversation | `TextConversation` | ✅ Chat nyata rule-based, koreksi, suggested replies, retry, report, regenerate, end+save |
| D4 | Voice session — ready | `VoiceReady` | ✅ Ready state, device/mic/quota, privacy note |
| D5 | Voice session — active | `VoiceActive` | ✅ Timer, mute/pause/end, reconnect sim, transcript toggle, typed turn jujur |
| D6 | Voice session — processing | `VoiceProcessing` | ✅ Processing + cancel, mic off ditegaskan |
| D7 | Voice session — results | `VoiceResults` | ✅ Skor pronunciation/fluency/grammar, vocab, next steps, transcript/replay |
| D8 | Roleplay | `Roleplay` | ✅ Context/role/objective/hints/pause-restart-exit confirm |
| D9 | Pronunciation practice | `Pronunciation` | ✅ Frasa, model player, attempt, skor clarity, next/prev |
| D10 | AI tutor error states | `TutorError` | ✅ 7 error state + recovery path masing-masing |

### E. Assessment

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| E1 | Assessment center | `AssessmentCenter` | ✅ 4 tipe assessment + past results |
| E2 | Assessment instructions | `AssessmentInstructions` | ✅ Format/timing/retake/audio, konfirmasi sebelum timer |
| E3 | Question screens | `AssessmentQuestion` | ✅ MC/fill-in/matching/listening/reading/spoken/writing, timer, prev/next |
| E4 | Assessment pause / interruption | `AssessmentPause` | ✅ Pause, timer policy, resume/abandon confirm |
| E5 | Assessment result | `AssessmentResult` | ✅ Skor, estimasi CEFR, skill breakdown, strengths/priorities, plan |
| E6 | Answer review | `AnswerReview` | ✅ Review jawaban vs expected + penjelasan, filter mistakes, retry |

### F. Subscription & billing

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| F1 | Plan overview | `PlanOverview` | ✅ Free/Pro Monthly/Annual, harga demo berlabel, renewal terms |
| F2 | Plan comparison | `PlanComparison` | ✅ Tabel perbandingan limit bermakna |
| F3 | Checkout confirmation | `Checkout` | ✅ Konfirmasi eksplisit, pajak demo, metode, cancel |
| F4 | Payment processing | `PaymentProcessing` | ✅ Processing→success/failed/cancelled, tanpa sukses sebelum konfirmasi |
| F5 | Subscription management | `SubscriptionManage` | ✅ Plan/renewal/source/invoice/upgrade/cancel/restore/support |
| F6 | Cancellation | `Cancellation` | ✅ Konsekuensi jelas, alasan opsional, tanpa dark pattern |
| F7 | Usage and quota | `UsageQuota` | ✅ Usage tutor/voice/assessment, sisa, reset date |

### G. Progress & profile

| ID | Screen | Route | Status demo lokal |
|---|---|---|---|
| G1 | Progress overview | `ProgressOverview` | ✅ Level/XP/streak/lessons, filter week/month/all, chart, skill |
| G2 | Skill detail | `SkillDetail` | ✅ Skor, trend, evidence, next step |
| G3 | Learning history | `LearningHistory` | ✅ History kronologis + filter + review lesson |
| G4 | Milestones | `Milestones` | ✅ Earned/next milestone dari state nyata |
| G5 | Profile overview | `ProfileOverview` | ✅ Profil, goal, level, plan, semua entry settings |
| G6 | Edit profile | `EditProfile` | ✅ Edit nama/email/locale + validasi + save state |
| G7 | Learning preferences | `LearningPreferences` | ✅ Daily goal/topics/accent/correction/difficulty/reminder |
| G8 | Appearance | `Appearance` | ✅ System/Light/Dark + preview, apply langsung semua layar |
| G9 | Language and accessibility | `LanguageAccessibility` | ✅ Bahasa en/id parsial, text scale nyata, subtitles/captions/reduced motion/audio speed |
| G10 | Notifications | `Notifications` | ✅ Inbox + granular prefs, marketing opt-in terpisah, reminder time |
| G11 | Privacy and data | `PrivacyData` | ✅ Consent, retensi audio, export nyata, delete confirm |
| G12 | Help and support | `HelpSupport` | ✅ FAQ search, contact, report content/AI, legal, demo controls offline/reset |
| G13 | Sign out / delete account | `SignOutDelete` | ✅ Sign-out confirm, delete type-DELETE flow |

Ekstra di luar 64: `LegalDoc` (terms/privacy demo) dari G11/G12.

## Yang sudah benar sekarang (vs audit starter)

1. **Data layer satu pintu**: `src/domain/types.ts` + `src/data/repository.ts`
   (interface) + `mockRepository.ts` + `seed.ts` terpisah. Layar tidak
   hardcode konten; loading/empty/error/retry nyata (simulasi offline di
   Help → Demo controls). Interface siap diganti client HTTP kontrak 14
   (`/v1`, envelope error `code/message/request_id` sudah dimodelkan).
2. **Navigasi bertipe**: `Route` union + params, stack per tab (state tab
   terjaga), back Android, tab bar 5, immersive flow tanpa tab bar.
   Kode mati Auth/Voice/Detail starter dihapus.
3. **State demo berubah nyata & konsisten antar-layar**: XP, daily goal,
   progress lesson, jawaban assessment, subscription/usage, settings,
   tema light/dark/system, saved words, history, notifikasi.
4. **Design system komponen lengkap** dari token: Button/Input/Card/Chip/
   Choice/Segmented/Progress/Circular/SkillBar/Badge/Avatar/Banner/Toast/
   Dialog/BottomSheet/Empty/Error/Skeleton/Waveform/SamplePlayer, a11y label,
   touch target ≥44dp, status tidak hanya warna.
5. **Kejujuran demo**: voice = typed turn berlabel (tanpa indikator recording
   palsu), checkout = demo tanpa charge, harga = sample berlabel, level =
   estimasi bukan sertifikat, social login = belum dikonfigurasi.

## Gap jujur ke produksi (belum dikerjakan)

1. **Backend belum terhubung**: auth/akun, profil, kurikulum, attempt,
   progress, entitlement semuanya lokal in-memory; restart = reset.
   Tidak ada persistensi (tidak ada dependensi storage) dan tidak ada
   secure token storage/refresh.
2. **Voice/AI belum nyata**: tanpa permission mic OS, capture audio, WebRTC,
   transkrip ASR, atau provider AI. Tutor = rule-based lokal; feedback
   writing/pronunciation = heuristik lokal. Sample player tanpa file audio.
3. **Pembayaran belum nyata**: tanpa IAP/store billing, verifikasi receipt,
   entitlement server, atau harga final (harga contoh dolar).
4. **Assessment belum tervalidasi**: soal contoh, scoring di client, estimasi
   CEFR heuristik — bukan placement adaptif tervalidasi.
5. **Platform belum siap rilis**: tanpa bundle id/package, icon/splash image,
   permission mic/notifikasi, EAS config, push, deep link produksi, OTA,
   crash reporting, matriks device. Expo SDK 52.
6. **i18n parsial**: Bahasa Indonesia baru navigasi + heading kunci; sisa UI
   Inggris. Font brand (Inter/Plus Jakarta Sans) belum dimuat — font sistem.
7. **Test terbatas**: typecheck + export + screenshot + smoke repository;
   belum ada unit/komponen/e2e/a11y/visual regression test otomatis.
8. **Keputusan produk terbuka**: nama LERIVO belum legal clearance; bahasa UI
   final dan segmen belum diputuskan (persona disatukan: Alex, B1, Inggris).

## Rekomendasi integrasi berikutnya

1. Client HTTP bertipe dari OpenAPI Go (kontrak 14) menggantikan
   `MockRepository` di balik interface yang sama; secure storage untuk token.
2. Irisan vertikal: auth nyata (03) → profil learner (04) → katalog (05) →
   lesson attempt + assessment (06/09) → progress (10).
3. Voice (07) setelah spike provider; subscription (11) dengan entitlement
   server sebelum harga ditampilkan sebagai penawaran.
