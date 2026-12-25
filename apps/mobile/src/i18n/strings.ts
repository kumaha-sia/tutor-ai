// UI localization (en/id) for the whole learner app (docs/bmad/53).
// Core keys live here; the extracted screen/component catalog lives in
// catalog.ts. Learning material (lesson/vocabulary content, example
// sentences, tutor prompts) stays English by design — only UI chrome
// and app messages are translated.
//
// t() reads the module-level current language. AppContext sets it from
// the saved preference (local draft first, then the server preference
// from bootstrap) before/with every state patch, and a language change
// patches app state, so the whole tree re-renders in the new language.
// Pure helpers (errorCopy, domain/format) use the same current language.
import { catalogEn, catalogId } from './catalog';

export type AppLanguage = 'en' | 'id';

const coreEn = {
  tabHome: 'Home', tabLearn: 'Learn', tabTutor: 'Speak', tabProgress: 'Progress', tabProfile: 'Profile',
  greeting: 'Good morning', greetingMorning: 'Good morning', greetingAfternoon: 'Good afternoon', greetingEvening: 'Good evening', greetingNight: 'Good evening', continueLearning: 'Continue learning', dailyGoal: 'Daily goal',
  recommended: 'Recommended next', yourProgress: 'Your progress', settings: 'Settings',
  welcomeEyebrow: 'AI ENGLISH SPEAKING COMPANION',
  welcomeTitle: 'Speak English with confidence.',
  welcomeBody: 'Build real-world English skills with Leri, your personal AI learning companion.',
  getStarted: 'Get started',
  haveAccount: 'I already have an account',
  continueLabel: 'Continue',
  todaysMission: "Today's mission",
  startMission: 'Start mission',
  quickPractice: 'Quick practice',
  seeAll: 'See all',
  aiTutor: 'AI Tutor',
  voicePractice: 'Voice practice',
  wordOfDay: 'Word of the day',
  browseWords: 'Browse words',
  typedPronunciation: 'Typed pronunciation',
  wordMatchPractice: 'Match the words in order',
  skillsToGrow: 'Skills to grow',
  achievements: 'Achievements',
  viewAll: 'View all',
  thisWeek: 'THIS WEEK',
  learningPath: 'Learning path',
  yourPath: 'Your path',
  upNext: 'Up next',
  allLessons: 'All lessons by course',
  catalogSubtitle: 'Browse courses and pick your next step.',
  searchCourses: 'Search courses or topics',
  sortRecommended: 'Recommended',
  sortShortest: 'Shortest',
  anyLevel: 'Any level',
  savedLabel: 'Saved',
  lessonsLabel: 'lessons',
  reviewSavedWords: 'Review saved words',
  noCoursesMatch: 'No courses match',
  resetFilters: 'Reset filters',
  createAccount: 'Create your account',
  createAccountButton: 'Create account',
  fullName: 'Full name',
  emailAddress: 'Email address',
  passwordLabel: 'Password',
  confirmPassword: 'Confirm password',
  dateOfBirth: 'Date of birth (YYYY-MM-DD)',
  ageAttestation: 'I confirm I am 16 or older. LERIVO is for ages 16+.',
  signIn: 'Sign in',
  welcomeBack: 'Welcome back',
  appLanguage: 'App language',
  languageCoverage: 'The whole app interface in English. Learning material stays in English.',
  learningPreferences: 'Learning preferences',
  notificationsLabel: 'Notifications',
  privacyData: 'Privacy and data',
  helpSupport: 'Help and support',
  signOut: 'Sign out',
  retry: 'Retry',
  adaptiveRecommended: 'Recommended for you',
  adaptiveWhyThis: 'Why this lesson',
  adaptivePathComplete: 'You finished every published lesson. New lessons will appear here.',
  adaptiveLessonsDone: '{v0} of {v1} lessons done',
  adaptiveMastery: 'Skill mastery',
  adaptiveMasteryNote: 'From your scored lessons, assessments and word reviews on the server. No score means no evidence yet — not zero.',
  adaptiveNoEvidence: 'No evidence yet',
  adaptiveNoEvidenceBody: 'Finish a scored lesson, assessment or word review and this fills in from real results.',
  adaptiveStatusEmerging: 'Emerging',
  adaptiveStatusDeveloping: 'Developing',
  adaptiveStatusProficient: 'Proficient',
  adaptiveStatusMastered: 'Mastered',
  adaptiveEvidenceCount: '{v0} scored activities',
  adaptiveEvidenceOne: '1 scored activity',
  adaptiveFocusSkill: 'Focus skill: {v0}',
  adaptiveUnavailable: 'Adaptive recommendations need your account data from the server.',
  adaptiveUnavailableDemo: 'Demo mode has no server account, so no mastery or review schedule is shown here.',
  adaptiveLoadFailed: 'Your adaptive plan could not load. Nothing is guessed in its place.',
  adaptiveDueReviews: 'Words due for review',
  adaptiveDueCount: '{v0} words are due now',
  adaptiveDueOne: '1 word is due now',
  adaptiveNoDue: 'No words due right now',
  adaptiveNextDue: 'Next review: {v0}',
  adaptiveDeckStats: '{v0} saved · {v1} new · {v2} learning · {v3} mastered',
  adaptiveStartReview: 'Start review',
  adaptiveReviewTitle: 'Word review',
  adaptiveReviewProgress: 'Word {v0} of {v1}',
  adaptiveRecallPrompt: 'Say the meaning out loud, then reveal it.',
  adaptiveReveal: 'Reveal meaning',
  adaptiveHowWell: 'How well did you remember it?',
  adaptiveGradeAgain: 'Again',
  adaptiveGradeAgainHint: 'Forgot it',
  adaptiveGradeHard: 'Hard',
  adaptiveGradeHardHint: 'Barely recalled',
  adaptiveGradeGood: 'Good',
  adaptiveGradeGoodHint: 'Recalled it',
  adaptiveGradeEasy: 'Easy',
  adaptiveGradeEasyHint: 'Instant recall',
  adaptiveNextReviewInMinutes: 'Scheduled again in {v0} minutes',
  adaptiveNextReviewTomorrow: 'Scheduled again tomorrow',
  adaptiveNextReviewInDays: 'Scheduled again in {v0} days',
  adaptiveReviewDone: 'Review session complete',
  adaptiveReviewDoneBody: 'Every due word was graded and rescheduled by the server.',
  adaptiveReviewFailed: 'That grade was not saved. Check your connection and tap the grade again.',
  adaptiveSaveWordsFirst: 'Save words during lessons and they will be scheduled here for review.',
  adaptiveDueList: 'Due now',
  adaptiveAlsoRecommended: 'Also recommended',
};
const coreId: typeof coreEn = {
  tabHome: 'Beranda', tabLearn: 'Belajar', tabTutor: 'Bicara', tabProgress: 'Progres', tabProfile: 'Profil',
  greeting: 'Selamat pagi', greetingMorning: 'Selamat pagi', greetingAfternoon: 'Selamat siang', greetingEvening: 'Selamat sore', greetingNight: 'Selamat malam', continueLearning: 'Lanjutkan belajar', dailyGoal: 'Target harian',
  recommended: 'Rekomendasi berikutnya', yourProgress: 'Progres kamu', settings: 'Pengaturan',
  welcomeEyebrow: 'TEMAN LATIHAN BICARA BAHASA INGGRIS AI',
  welcomeTitle: 'Bicara bahasa Inggris dengan percaya diri.',
  welcomeBody: 'Bangun kemampuan bahasa Inggris nyata bersama Leri, teman belajar AI pribadimu.',
  getStarted: 'Mulai',
  haveAccount: 'Saya sudah punya akun',
  continueLabel: 'Lanjut',
  todaysMission: 'Misi hari ini',
  startMission: 'Mulai misi',
  quickPractice: 'Latihan cepat',
  seeAll: 'Lihat semua',
  aiTutor: 'Tutor AI',
  voicePractice: 'Latihan suara',
  wordOfDay: 'Kata hari ini',
  browseWords: 'Lihat kata',
  typedPronunciation: 'Pelafalan ketik',
  wordMatchPractice: 'Susun kata sesuai urutan',
  skillsToGrow: 'Kemampuan untuk ditingkatkan',
  achievements: 'Pencapaian',
  viewAll: 'Lihat semua',
  thisWeek: 'MINGGU INI',
  learningPath: 'Jalur belajar',
  yourPath: 'Jalur belajarmu',
  upNext: 'Berikutnya',
  allLessons: 'Semua pelajaran per kursus',
  catalogSubtitle: 'Lihat kursus dan pilih langkah berikutnya.',
  searchCourses: 'Cari kursus atau topik',
  sortRecommended: 'Rekomendasi',
  sortShortest: 'Terpendek',
  anyLevel: 'Semua level',
  savedLabel: 'Tersimpan',
  lessonsLabel: 'pelajaran',
  reviewSavedWords: 'Ulangi kata tersimpan',
  noCoursesMatch: 'Tidak ada kursus yang cocok',
  resetFilters: 'Atur ulang filter',
  createAccount: 'Buat akunmu',
  createAccountButton: 'Buat akun',
  fullName: 'Nama lengkap',
  emailAddress: 'Alamat email',
  passwordLabel: 'Kata sandi',
  confirmPassword: 'Konfirmasi kata sandi',
  dateOfBirth: 'Tanggal lahir (YYYY-MM-DD)',
  ageAttestation: 'Saya menyatakan berusia 16 tahun atau lebih. LERIVO untuk usia 16+.',
  signIn: 'Masuk',
  welcomeBack: 'Selamat datang kembali',
  appLanguage: 'Bahasa aplikasi',
  languageCoverage: 'Seluruh tampilan aplikasi dalam Bahasa Indonesia. Materi belajar tetap bahasa Inggris.',
  learningPreferences: 'Preferensi belajar',
  notificationsLabel: 'Notifikasi',
  privacyData: 'Privasi dan data',
  helpSupport: 'Bantuan dan dukungan',
  signOut: 'Keluar',
  retry: 'Coba lagi',
  adaptiveRecommended: 'Rekomendasi untukmu',
  adaptiveWhyThis: 'Kenapa pelajaran ini',
  adaptivePathComplete: 'Kamu menyelesaikan semua pelajaran yang terbit. Pelajaran baru akan muncul di sini.',
  adaptiveLessonsDone: '{v0} dari {v1} pelajaran selesai',
  adaptiveMastery: 'Penguasaan kemampuan',
  adaptiveMasteryNote: 'Dari pelajaran, asesmen, dan review kata berskor di server. Tanpa skor berarti belum ada bukti — bukan nol.',
  adaptiveNoEvidence: 'Belum ada bukti',
  adaptiveNoEvidenceBody: 'Selesaikan pelajaran, asesmen, atau review kata berskor dan bagian ini terisi dari hasil nyata.',
  adaptiveStatusEmerging: 'Mulai muncul',
  adaptiveStatusDeveloping: 'Berkembang',
  adaptiveStatusProficient: 'Mahir',
  adaptiveStatusMastered: 'Dikuasai',
  adaptiveEvidenceCount: '{v0} aktivitas berskor',
  adaptiveEvidenceOne: '1 aktivitas berskor',
  adaptiveFocusSkill: 'Fokus kemampuan: {v0}',
  adaptiveUnavailable: 'Rekomendasi adaptif butuh data akunmu dari server.',
  adaptiveUnavailableDemo: 'Mode demo tidak punya akun server, jadi penguasaan dan jadwal review tidak ditampilkan di sini.',
  adaptiveLoadFailed: 'Rencana adaptifmu gagal dimuat. Tidak ada yang dikarang sebagai pengganti.',
  adaptiveDueReviews: 'Kata jatuh tempo untuk diulang',
  adaptiveDueCount: '{v0} kata jatuh tempo sekarang',
  adaptiveDueOne: '1 kata jatuh tempo sekarang',
  adaptiveNoDue: 'Tidak ada kata jatuh tempo sekarang',
  adaptiveNextDue: 'Review berikutnya: {v0}',
  adaptiveDeckStats: '{v0} tersimpan · {v1} baru · {v2} sedang dipelajari · {v3} dikuasai',
  adaptiveStartReview: 'Mulai review',
  adaptiveReviewTitle: 'Review kata',
  adaptiveReviewProgress: 'Kata {v0} dari {v1}',
  adaptiveRecallPrompt: 'Ucapkan artinya keras-keras, lalu tampilkan.',
  adaptiveReveal: 'Tampilkan arti',
  adaptiveHowWell: 'Seberapa baik kamu mengingatnya?',
  adaptiveGradeAgain: 'Ulangi',
  adaptiveGradeAgainHint: 'Lupa',
  adaptiveGradeHard: 'Sulit',
  adaptiveGradeHardHint: 'Hampir ingat',
  adaptiveGradeGood: 'Bagus',
  adaptiveGradeGoodHint: 'Ingat',
  adaptiveGradeEasy: 'Mudah',
  adaptiveGradeEasyHint: 'Langsung ingat',
  adaptiveNextReviewInMinutes: 'Dijadwalkan lagi dalam {v0} menit',
  adaptiveNextReviewTomorrow: 'Dijadwalkan lagi besok',
  adaptiveNextReviewInDays: 'Dijadwalkan lagi dalam {v0} hari',
  adaptiveReviewDone: 'Sesi review selesai',
  adaptiveReviewDoneBody: 'Semua kata jatuh tempo sudah dinilai dan dijadwalkan ulang oleh server.',
  adaptiveReviewFailed: 'Nilai itu belum tersimpan. Periksa koneksimu lalu ketuk nilainya lagi.',
  adaptiveSaveWordsFirst: 'Simpan kata saat pelajaran dan kata itu dijadwalkan di sini untuk diulang.',
  adaptiveDueList: 'Jatuh tempo sekarang',
  adaptiveAlsoRecommended: 'Juga direkomendasikan',
};

const en = { ...coreEn, ...catalogEn };
const id = { ...coreId, ...catalogId };

export type StringKey = keyof typeof en;
export const strings: Record<AppLanguage, Record<StringKey, string>> = { en, id };

let currentLanguage: AppLanguage = 'en';

export function setCurrentLanguage(lang: AppLanguage): void {
  currentLanguage = lang;
}

export function getCurrentLanguage(): AppLanguage {
  return currentLanguage;
}

/** BCP-47 tag for Intl date/number formatting in the app language. */
export function localeTag(lang: AppLanguage = currentLanguage): string {
  return lang === 'id' ? 'id-ID' : 'en-GB';
}

export type StringVars = Record<string, string | number | null | undefined>;

/** Translate a key in an explicit language, filling {name} slots. */
export function translate(lang: AppLanguage, key: StringKey, vars?: StringVars): string {
  const template = strings[lang][key] ?? strings.en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name] ?? '') : whole);
}

/** Translate a key in the current app language (see header note). */
export function t(key: StringKey, vars?: StringVars): string {
  return translate(currentLanguage, key, vars);
}

const idByEnglish = new Map<string, string>();
for (const key of Object.keys(en) as StringKey[]) {
  if (!idByEnglish.has(en[key])) idByEnglish.set(en[key], id[key]);
}

/**
 * Translate a display label whose stored/server value must stay English
 * (interest topics, report reasons, onboarding option labels). Unknown
 * phrases pass through unchanged — never invented.
 */
export function tPhrase(english: string): string {
  if (currentLanguage === 'en') return english;
  return idByEnglish.get(english) ?? english;
}

/** Locale-aware number (grouping follows the app language). */
export function formatNumber(value: number, lang: AppLanguage = currentLanguage): string {
  return value.toLocaleString(localeTag(lang));
}
