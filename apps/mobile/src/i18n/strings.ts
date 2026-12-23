// Partial UI localization (en/id) for navigation and key headings.
// Remaining strings are English; full localization is a documented gap.
export type AppLanguage = 'en' | 'id';

const en = {
  tabHome: 'Home', tabLearn: 'Learn', tabTutor: 'AI Tutor', tabProgress: 'Progress', tabProfile: 'Profile',
  greeting: 'Good to see you', continueLearning: 'Continue learning', dailyGoal: 'Daily goal',
  recommended: 'Recommended next', yourProgress: 'Your progress', settings: 'Settings',
};
const id: typeof en = {
  tabHome: 'Beranda', tabLearn: 'Belajar', tabTutor: 'Tutor AI', tabProgress: 'Progres', tabProfile: 'Profil',
  greeting: 'Senang bertemu lagi', continueLearning: 'Lanjutkan belajar', dailyGoal: 'Target harian',
  recommended: 'Rekomendasi berikutnya', yourProgress: 'Progres kamu', settings: 'Pengaturan',
};

export type StringKey = keyof typeof en;
export const strings: Record<AppLanguage, Record<StringKey, string>> = { en, id };
