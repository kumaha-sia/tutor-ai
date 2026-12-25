import { Navigation, Route } from '../navigation/routes';
import { Lesson } from '../domain/types';
import { t, tPhrase } from '../i18n/strings';

export interface ScreenProps { nav: Navigation }

export const emailError = (email: string): string | undefined =>
  !email.trim() ? t('enterYourEmailAddress')
    : email.trim().length > 254 ? t('thatEmailAddressIsTooLong')
    : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? t('thatEmailFormatLooksIncompleteCheckFor')
    : undefined;

/** PF03: mirrors the server rule — 10 spaces is not a password. */
export const passwordError = (password: string): string | undefined =>
  password.length < 10 ? t('useAtLeast10Characters')
    : password.trim() === '' ? t('passwordCannotBeOnlySpaces')
    : undefined;

export const passwordStrength = (password: string): { label: string; value: number } => {
  let score = 0;
  if (password.length >= 10) score += 34;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 22;
  if (/[0-9]/.test(password)) score += 22;
  if (/[^A-Za-z0-9\s]/.test(password)) score += 22; // PF03: spaces are not symbols
  return { label: score < 40 ? t('weak') : score < 75 ? t('good') : t('strong'), value: Math.min(100, score) };
};

/** Route to the dedicated screen for a lesson kind (C6/C8/C9/C10/C11). */
export const lessonRoute = (lesson: Lesson): Route => {
  switch (lesson.kind) {
    case 'grammar': return { name: 'GrammarLesson', lessonId: lesson.id };
    case 'listening': return { name: 'ListeningLesson', lessonId: lesson.id };
    case 'reading': return { name: 'ReadingLesson', lessonId: lesson.id };
    case 'writing': return { name: 'WritingLesson', lessonId: lesson.id };
    default: return { name: 'LessonContent', lessonId: lesson.id };
  }
};

export const skillLabel = (skill: string) => tPhrase(skill.charAt(0).toUpperCase() + skill.slice(1));
export { formatDate, formatDateTime, formatTime, formatDurationMinutes } from '../domain/format';
