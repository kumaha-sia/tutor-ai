// Partial UI localization (en/id) for navigation and key headings.
// Remaining strings are English; full localization is a documented gap.
export type AppLanguage = 'en' | 'id';

const en = {
  tabHome: 'Home', tabLearn: 'Learn', tabTutor: 'Speak', tabProgress: 'Progress', tabProfile: 'Profile',
  greeting: 'Good morning', greetingMorning: 'Good morning', greetingAfternoon: 'Good afternoon', greetingEvening: 'Good evening', greetingNight: 'Good evening', continueLearning: 'Continue learning', dailyGoal: 'Daily goal',
  recommended: 'Recommended next', yourProgress: 'Your progress', settings: 'Settings',
};
const id: typeof en = {
  tabHome: 'Beranda', tabLearn: 'Belajar', tabTutor: 'Bicara', tabProgress: 'Progres', tabProfile: 'Profil',
  greeting: 'Selamat pagi', greetingMorning: 'Selamat pagi', greetingAfternoon: 'Selamat siang', greetingEvening: 'Selamat sore', greetingNight: 'Selamat malam', continueLearning: 'Lanjutkan belajar', dailyGoal: 'Target harian',
  recommended: 'Rekomendasi berikutnya', yourProgress: 'Progres kamu', settings: 'Pengaturan',
};

export type StringKey = keyof typeof en;
export const strings: Record<AppLanguage, Record<StringKey, string>> = { en, id };
