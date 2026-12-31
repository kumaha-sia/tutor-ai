// Pure formatting / draft-validation helpers (unit-tested, no RN imports).
// One consistent date style across the app (audit S9): day-month for
// dates, 24h clock for times, never raw ISO or US m/d/Y. Month names,
// grouping and copy follow the current app language (docs/bmad/53);
// the default language is English, so unit tests see en-GB output.
import { localeTag, t, tPhrase } from '../i18n/strings';
import type { StreakFreezeState, SubscriptionState, VoiceQuotaKind } from './types';

const DATE_OPTS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

function parseDate(value: string): Date | null {
  if (!value) return null;
  // Date-only values are calendar dates: parse as UTC so the day never
  // shifts with the device timezone.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "24 Dec 2026" for date-only or full ISO timestamps; '' when invalid. */
export function formatDate(value: string): string {
  const d = parseDate(value);
  if (!d) return '';
  const opts = /^\d{4}-\d{2}-\d{2}$/.test(value) ? { ...DATE_OPTS, timeZone: 'UTC' } : DATE_OPTS;
  return d.toLocaleDateString(localeTag(), opts);
}

/** "24 Dec 2026, 15:05" in the device timezone; '' when invalid. */
export function formatDateTime(value: string): string {
  const d = parseDate(value);
  if (!d) return '';
  return `${d.toLocaleDateString(localeTag(), DATE_OPTS)}, ${d.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

/** "15:05" device-local; '' when invalid. */
export function formatTime(value: string): string {
  const d = parseDate(value);
  if (!d) return '';
  return d.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Whole minutes, never "8.116666666666667 min" (audit S9). */
export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return t('durationZeroMin');
  if (minutes < 1) return t('durationUnderMin');
  const rounded = Math.round(minutes);
  if (rounded < 60) return t('durationMin', { v0: rounded });
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? t('durationHourMin', { v0: h, v1: m }) : t('durationHour', { v0: h });
}

export type GreetingKey = 'greetingMorning' | 'greetingAfternoon' | 'greetingEvening' | 'greetingNight';

/** Greeting by local hour (audit S9: no hardcoded "Good morning" at 15:xx). */
export function greetingKeyForHour(hour: number): GreetingKey {
  if (hour >= 5 && hour < 12) return 'greetingMorning';
  if (hour >= 12 && hour < 17) return 'greetingAfternoon';
  if (hour >= 17 && hour < 22) return 'greetingEvening';
  return 'greetingNight';
}

/** Last `count` days of a weekly series — always includes today (last
 *  entry), never slice(0,5) which dropped today (audit S6). */
export function lastDays<T>(week: T[], count = 5): T[] {
  return week.slice(-count);
}

/** Short weekday label in the app language (audit 69 M3: Home showed
 *  "Mo Tu We" and Progress "Mon Tue" in Indonesian mode). Server/demo
 *  series carry English day names; unknown values pass through. */
export function dayShortLabel(day: string, compact = false): string {
  const key = day.trim().slice(0, 3).toLowerCase();
  if (compact) {
    // Narrow Home week card: two letters, still unambiguous in ID
    // (Sn/Sl/Rb/Km/Jm/Sb/Mg) and EN (Mo/Tu/We/Th/Fr/Sa/Su).
    const compactLabels: Record<string, string> = {
      mon: t('dayMonCompact'), tue: t('dayTueCompact'), wed: t('dayWedCompact'),
      thu: t('dayThuCompact'), fri: t('dayFriCompact'), sat: t('daySatCompact'),
      sun: t('daySunCompact'),
    };
    return compactLabels[key] ?? day.slice(0, 2);
  }
  const labels: Record<string, string> = {
    mon: t('dayMon'), tue: t('dayTue'), wed: t('dayWed'), thu: t('dayThu'),
    fri: t('dayFri'), sat: t('daySat'), sun: t('daySun'),
  };
  return labels[key] ?? day;
}

/** Real device label for the session list (audit S5), from platform +
 *  user agent instead of a hardcoded "LERIVO mobile (mobile)". */
export function deviceLabel(platformOS: string, userAgent = '', osVersion = ''): { deviceName: string; platform: string } {
  if (platformOS === 'web') {
    const ua = userAgent;
    const browser = /Edg\//.test(ua) ? 'Edge'
      : /OPR\/|Opera/.test(ua) ? 'Opera'
      : /Firefox\//.test(ua) ? 'Firefox'
      : /Chrome\/|Chromium\//.test(ua) ? 'Chrome'
      : /Safari\//.test(ua) ? 'Safari' : t('deviceWebBrowser');
    const os = /Windows/.test(ua) ? 'Windows'
      : /Android/.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
      : /Linux/.test(ua) ? 'Linux' : '';
    return { deviceName: os ? t('deviceBrowserOnOs', { v0: browser, v1: os }) : browser, platform: 'web' };
  }
  if (platformOS === 'android') return { deviceName: osVersion ? t('deviceAndroidVersionApp', { v0: osVersion }) : t('deviceAndroidApp'), platform: 'android' };
  if (platformOS === 'ios') return { deviceName: osVersion ? `iOS ${osVersion} app` : 'iOS app', platform: 'ios' };
  return { deviceName: 'LERIVO app', platform: platformOS || 'app' };
}

/* ---------- Persisted draft validation ----------
   Drafts live in local storage so a refresh does not silently lose
   onboarding / assessment / lesson answers (audit T1/T2/S1). Anything
   malformed or stale is rejected instead of trusted. */

export interface OnboardingDraft {
  goals: string[]; experience: string; dailyMinutes: number;
  interests: string[]; notificationsChoice: 'enabled' | 'later' | null;
  microphoneChoice: 'allowed' | 'text-only' | null; completed: boolean;
  /** PF02: reminder time chosen pre-account; restored into
   *  notificationPrefs, never sent in the onboarding payload. */
  reminderTime?: string;
  savedAt: number;
}

/** PF02: the only values onboarding can legitimately produce (mirror
 *  of onboardingOptions in data/seed.ts; a regression test keeps the
 *  two in sync). A tampered/stale draft must not resurrect junk like
 *  dailyMinutes=99999 or experience='hacked' into the plan preview
 *  or the server payload. */
export const ONBOARDING_GOAL_IDS = ['daily', 'work', 'study', 'travel', 'exam', 'fluency'] as const;
export const ONBOARDING_EXPERIENCE_IDS = ['beginner', 'elementary', 'intermediate', 'upper', 'advanced', 'unsure'] as const;
export const ONBOARDING_DAILY_MINUTES = [5, 10, 15, 20, 30] as const;
export const ONBOARDING_INTERESTS = ['Daily life', 'Career', 'Technology', 'Travel', 'Culture', 'Study', 'Hobbies', 'Business', 'Entertainment'] as const;
export const ONBOARDING_REMINDER_TIMES = ['07:00', '08:00', '12:30', '19:00', '21:00'] as const;

const pickKnown = (v: unknown, allowed: readonly string[]): string[] =>
  [...new Set(strArray(v).filter((x) => allowed.includes(x)))];

export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];

export function parseOnboardingDraft(raw: string | null, now = Date.now()): OnboardingDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.savedAt !== 'number' || now - v.savedAt > DRAFT_MAX_AGE_MS) return null;
    const draft: OnboardingDraft = {
      goals: pickKnown(v.goals, ONBOARDING_GOAL_IDS),
      experience: typeof v.experience === 'string'
        && (ONBOARDING_EXPERIENCE_IDS as readonly string[]).includes(v.experience) ? v.experience : '',
      dailyMinutes: typeof v.dailyMinutes === 'number'
        && (ONBOARDING_DAILY_MINUTES as readonly number[]).includes(v.dailyMinutes) ? v.dailyMinutes : 10,
      interests: pickKnown(v.interests, ONBOARDING_INTERESTS),
      notificationsChoice: v.notificationsChoice === 'enabled' || v.notificationsChoice === 'later' ? v.notificationsChoice : null,
      microphoneChoice: v.microphoneChoice === 'allowed' || v.microphoneChoice === 'text-only' ? v.microphoneChoice : null,
      completed: v.completed === true,
      reminderTime: typeof v.reminderTime === 'string'
        && (ONBOARDING_REMINDER_TIMES as readonly string[]).includes(v.reminderTime) ? v.reminderTime : undefined,
      savedAt: v.savedAt,
    };
    // PF02: a draft claiming completion without the required answers
    // (deep-link finish, tampering) is not complete.
    if (!draft.goals.length || !draft.experience || !draft.interests.length) draft.completed = false;
    const hasAnswers = draft.goals.length > 0 || draft.experience !== '' || draft.interests.length > 0 || draft.completed || !!draft.reminderTime;
    return hasAnswers ? draft : null;
  } catch { return null; }
}

export interface AssessmentDraft {
  attemptId?: string; typeId: string; userId: string;
  questions: unknown[]; index: number;
  answers: Record<string, string>;
  deadlineAtMs: number | null; startedAt: number; savedAt: number;
}

export function parseAssessmentDraft(raw: string | null, userId: string, typeId: string, now = Date.now()): AssessmentDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (v.userId !== userId || v.typeId !== typeId) return null;
    if (!Array.isArray(v.questions)) return null;
    // Questions may be omitted (native secure-store size limits); then
    // an attemptId is required so restore can re-fetch the same attempt.
    if (v.questions.length === 0 && typeof v.attemptId !== 'string') return null;
    if (typeof v.savedAt !== 'number' || now - v.savedAt > DRAFT_MAX_AGE_MS) return null;
    const answers: Record<string, string> = {};
    if (v.answers && typeof v.answers === 'object') {
      for (const [k, val] of Object.entries(v.answers as Record<string, unknown>)) {
        if (typeof val === 'string') answers[k] = val;
      }
    }
    return {
      attemptId: typeof v.attemptId === 'string' ? v.attemptId : undefined,
      typeId, userId,
      questions: v.questions,
      index: typeof v.index === 'number' ? Math.max(0, Math.floor(v.index)) : 0,
      answers,
      deadlineAtMs: typeof v.deadlineAtMs === 'number' ? v.deadlineAtMs : null,
      startedAt: typeof v.startedAt === 'number' ? v.startedAt : now,
      savedAt: v.savedAt,
    };
  } catch { return null; }
}

export type LessonAnswers = Record<string, { questionId: string; value: string; correct: boolean | null }>;

export function parseLessonAnswers(raw: string | null, userId: string, lessonId: string, now = Date.now()): LessonAnswers {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (v.userId !== userId || v.lessonId !== lessonId) return {};
    if (typeof v.savedAt !== 'number' || now - v.savedAt > DRAFT_MAX_AGE_MS) return {};
    const out: LessonAnswers = {};
    if (v.answers && typeof v.answers === 'object') {
      for (const [k, val] of Object.entries(v.answers as Record<string, unknown>)) {
        const a = val as Record<string, unknown>;
        if (a && typeof a.questionId === 'string' && typeof a.value === 'string') {
          out[k] = { questionId: a.questionId, value: a.value, correct: typeof a.correct === 'boolean' ? a.correct : null };
        }
      }
    }
    return out;
  } catch { return {}; }
}

/** LessonComplete trust check (audit S4): XP/score from a deep link are
 *  claims, not facts. Only a server-recorded completion (completed list
 *  or history entry) may show a celebration, and XP is clamped to the
 *  lesson reward / recorded history value. */
export function trustedLessonCompletion(opts: {
  claimedXp: number; claimedScore?: number; lessonXpReward?: number;
  isCompleted: boolean; historyXp?: number;
}): { trusted: boolean; xpEarned: number; scorePercent?: number } {
  if (!opts.isCompleted && opts.historyXp === undefined) {
    return { trusted: false, xpEarned: 0 };
  }
  const cap = opts.historyXp ?? opts.lessonXpReward ?? 0;
  const xpEarned = Math.max(0, Math.min(Math.round(opts.claimedXp) || 0, cap));
  const scorePercent = opts.claimedScore === undefined || !Number.isFinite(opts.claimedScore)
    ? undefined : Math.max(0, Math.min(100, Math.round(opts.claimedScore)));
  // PF06: show the claimed (server-awarded) XP clamped to the cap —
  // a repeat pass earns +5 even though history holds the first +20.
  return { trusted: true, xpEarned, scorePercent };
}

/* ---------- QA29 batch A helpers (K1, T1-T6, DT1) ---------- */

export const CEFR_ORDER = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type LevelSource = 'self-estimate' | 'assessment' | 'none';

const cefrIndex = (level: string): number => {
  const i = (CEFR_ORDER as readonly string[]).indexOf(level);
  return i < 0 ? 1 : i;
};

/** K1: a lesson is locked when the server says so, or (fallback for
 *  payloads without the flag) when the previous lesson in course
 *  order is not completed. Completed lessons are never locked. */
export function lessonLockView(
  lesson: { id: string; locked?: boolean; levelLocked?: boolean; requiredLevel?: string;
    unlockAssessmentTypeId?: string; prerequisiteLessonId?: string; blocks?: unknown[] },
  completedIds: string[],
  courseLessonIds?: string[],
): { locked: boolean; prerequisiteLessonId?: string; levelLocked?: boolean;
  requiredLevel?: string; unlockAssessmentTypeId?: string } {
  if (completedIds.includes(lesson.id)) return { locked: false };
  if (lesson.levelLocked) {
    return { locked: true, levelLocked: true, requiredLevel: lesson.requiredLevel,
      unlockAssessmentTypeId: lesson.unlockAssessmentTypeId };
  }
  if (lesson.locked) return { locked: true, prerequisiteLessonId: lesson.prerequisiteLessonId };
  if (courseLessonIds) {
    const i = courseLessonIds.indexOf(lesson.id);
    if (i > 0 && !completedIds.includes(courseLessonIds[i - 1])) {
      return { locked: true, prerequisiteLessonId: courseLessonIds[i - 1] };
    }
  }
  return { locked: false };
}

/** "level-a1" -> "A1" for level-lock copy; "" when not a level assessment. */
export function unlockLevelLabel(typeId?: string): string {
  if (!typeId || !typeId.startsWith('level-')) return '';
  return typeId.slice('level-'.length).toUpperCase();
}

/** T1: reminder preview copy from the chosen goal only — the account
 *  does not exist yet, so no minutes can be "done". */
export function onboardingReminderCopy(dailyMinutes: number): { title: string; body: string } {
  const goal = Number.isFinite(dailyMinutes) && dailyMinutes > 0 ? Math.round(dailyMinutes) : 10;
  return {
    title: t('reminderTitle', { v0: goal }),
    body: t('reminderBody', { v0: goal }),
  };
}

/** T1: earned achievements first; the next unearned one is a goal,
 *  never presented as already earned. */
export function achievementsView<T extends { achieved?: boolean; value?: number; target?: number }>(
  milestones: T[],
): { earned: T[]; next: T | null } {
  const earned = milestones.filter((m) => m.achieved);
  const unearned = milestones.filter((m) => !m.achieved)
    .sort((a, b) => ((a.target ?? 0) - (a.value ?? 0)) - ((b.target ?? 0) - (b.value ?? 0)));
  return { earned, next: unearned[0] ?? null };
}

/** T2: a self-claimed level is always labelled provisional. */
export function levelDisplayLabel(level: string, source?: LevelSource | string): string {
  if (source === 'assessment') return level;
  if (source === 'self-estimate') return t('levelProvisionalSelf', { v0: level });
  return level === 'Pre-A1' ? t('levelNotPlacedProvisional') : t('levelProvisional', { v0: level });
}

/** T2: tutor difficulty follows the learner level until the user
 *  explicitly picks a difficulty in preferences/setup. */
export function defaultTutorDifficulty(level: string, prefDifficulty: string, prefChosen: boolean): string {
  if (prefChosen && prefDifficulty) return prefDifficulty;
  const clamped = Math.min(Math.max(cefrIndex(level), 1), 5); // A1..C1 chips
  return CEFR_ORDER[clamped];
}

/** T2: recommend the incomplete lesson closest to (not above) the
 *  learner level; falls back to the first incomplete lesson. */
export function nextLessonForLevel<T extends { id: string; level: string }>(
  lessons: T[], completedIds: string[], level: string,
): T | undefined {
  const open = lessons.filter((l) => !completedIds.includes(l.id));
  if (!open.length) return undefined;
  const target = cefrIndex(level);
  return [...open].sort((a, b) => {
    const da = Math.abs(cefrIndex(a.level) - target) + (cefrIndex(a.level) > target ? 0.5 : 0);
    const db = Math.abs(cefrIndex(b.level) - target) + (cefrIndex(b.level) > target ? 0.5 : 0);
    return da - db;
  })[0];
}

/** T2: word of the day at the learner level (saved words first). */
export function wordOfDayFor<T extends { id: string; level: string }>(
  vocab: T[], level: string, savedIds: string[], dateKey?: string,
): T | undefined {
  if (!vocab.length) return undefined;
  // PF11-S1: a word OF THE DAY must change with the day. Pool =
  // closest CEFR distance to the learner; unsaved words first so a
  // saved word does not pin the card forever; rotate by local date.
  const target = cefrIndex(level);
  const minDist = Math.min(...vocab.map((v) => Math.abs(cefrIndex(v.level) - target)));
  const pool = vocab.filter((v) => Math.abs(cefrIndex(v.level) - target) === minDist);
  const unsaved = pool.filter((v) => !savedIds.includes(v.id));
  const choices = [...(unsaved.length ? unsaved : pool)]
    .sort((a, b) => a.id.localeCompare(b.id));
  const key = dateKey ?? new Date().toLocaleDateString('en-CA');
  const days = Math.floor(Date.parse(`${key}T00:00:00Z`) / 86400000);
  const idx = Number.isFinite(days) ? ((days % choices.length) + choices.length) % choices.length : 0;
  return choices[idx];
}

/** PF11: review cycles through saved words instead of always
 *  reopening the first one. */
export function nextSavedWordId(savedIds: string[], currentId: string): string | undefined {
  if (!savedIds.length) return undefined;
  const i = savedIds.indexOf(currentId);
  return savedIds[(i + 1) % savedIds.length];
}

/** T3: deadline passed (with the server grace handled server-side). */
export function assessmentExpired(deadlineAtMs: number | null | undefined, now = Date.now()): boolean {
  return typeof deadlineAtMs === 'number' && deadlineAtMs > 0 && now > deadlineAtMs;
}

/** T3: is this answer complete enough to continue? Matching needs
 *  every pair, not just a non-empty string like "x||". */
export function answerCompleteness(
  question: { kind: string; matchingLeft?: string[]; pairs?: { left: string }[] },
  answer: string,
): { complete: boolean; matched: number; total: number } {
  if (question.kind === 'matching') {
    const total = question.matchingLeft?.length ?? question.pairs?.length ?? 0;
    const chosen = answer ? answer.split('|') : [];
    const matched = Array.from({ length: total }, (_, i) => chosen[i])
      .filter((v) => typeof v === 'string' && v.trim() !== '').length;
    return { complete: total > 0 && matched === total, matched, total };
  }
  const complete = answer.trim() !== '';
  return { complete, matched: complete ? 1 : 0, total: 1 };
}

export const PROFILE_NAME_MAX = 100;
export const SUPPORT_MESSAGE_MAX = 4000;

/** Q36-R1: cap by code point, never by UTF-16 unit. The native
 *  maxLength prop counts UTF-16 units and can cut an emoji's
 *  surrogate pair in half, persisting a replacement character;
 *  the server counts runes, so the client cap must too. Lone
 *  surrogates (already-broken input) are dropped, not kept. */
export function capCodePoints(value: string, max: number): string {
  return [...value]
    .filter((ch) => {
      const cp = ch.codePointAt(0) ?? 0;
      return cp < 0xd800 || cp > 0xdfff;
    })
    .slice(0, max)
    .join('');
}

export function capProfileNameInput(value: string): string {
  return capCodePoints(value, PROFILE_NAME_MAX);
}

/** Q36-R1: initials from the first code point of each word, so an
 *  emoji-leading name cannot produce a lone surrogate initial. */
export function avatarInitials(name: string): string {
  const initials = name.trim().split(/\s+/).filter(Boolean)
    .map((w) => [...w][0] ?? '')
    .join('');
  return capCodePoints(initials, 2).toUpperCase();
}

/** T4: same 100-char rule as the server, checked before submit. */
export function profileNameError(name: string): string | undefined {
  if (name.trim().length < 2) return tPhrase('Enter your name.');
  if ([...name.trim()].length > PROFILE_NAME_MAX) {
    return t('nameTooLong', { v0: PROFILE_NAME_MAX });
  }
  return undefined;
}

/** Q36-R2: empty and too-long are different mistakes with
 *  different fixes; never tell a filled message it is required.
 *  Counted in code points to match the server's rune count. */
export function supportMessageError(message: string): string | undefined {
  const trimmed = message.trim();
  if (trimmed === '') return t('messageRequired');
  if ([...trimmed].length > SUPPORT_MESSAGE_MAX) {
    return t('messageTooLongMax', { v0: SUPPORT_MESSAGE_MAX });
  }
  return undefined;
}

/** T4: server field errors land on their own field, not on email. */
export function profileFieldErrors(
  fields: Record<string, string> | undefined,
): { name?: string; email?: string; locale?: string } {
  if (!fields) return {};
  return {
    name: fields.name ?? fields.displayName,
    email: fields.email,
    locale: fields.locale,
  };
}

/** T5: failure state lives on the message itself, so a later send
 *  can never erase an earlier bubble's "Not sent" label. */
export function markMessageFailed<T extends { id: string; status?: string; error?: string }>(
  messages: T[], id: string, error: string,
): T[] {
  return messages.map((m) => (m.id === id ? { ...m, status: 'failed', error } : m));
}

export function markMessageStatus<T extends { id: string; status?: string; error?: string }>(
  messages: T[], id: string, status: 'sending' | 'sent',
): T[] {
  return messages.map((m) => (m.id === id
    ? { ...m, status, error: status === 'sent' ? undefined : m.error }
    : m));
}

/** PF09: regenerate replaces the tutor reply to the last learner
 *  turn instead of appending a duplicate bubble (the server deletes
 *  the superseded reply in the same transaction). */
export function replaceRegeneratedReply<T extends { speaker: string }>(
  messages: T[], reply: T,
): T[] {
  const lastLearner = messages.map((m) => m.speaker).lastIndexOf('learner');
  const idx = messages.findIndex((m, i) => i > lastLearner && m.speaker === 'tutor');
  if (idx < 0) return [...messages, reply];
  return messages.map((m, i) => (i === idx ? reply : m));
}

/** PF09: a tutor-response report must name the conversation AND the
 *  message, not just the conversation. */
export function tutorReportTarget(conversationId: string, messageId: string): string {
  return `${conversationId}:${messageId}`;
}

/** T6: the writing editor exists only for writing lessons. */
export function isWritingLesson(lesson: {
  kind?: string; writingPrompt?: string; blocks?: { kind: string }[];
}): boolean {
  return lesson.kind === 'writing'
    || Boolean(lesson.writingPrompt)
    || (lesson.blocks ?? []).some((b) => b.kind === 'writing');
}

/** DT1: scroll content must be able to clear the sticky footer and
 *  the floating bottom nav, so the last card is never cut by them. */
export function pageBottomPadding(hasFooter: boolean, hasBottomNav: boolean): number {
  return 48 + (hasFooter ? 64 : 0) + (hasBottomNav ? 72 : 0);
}

/* ---------- QA29 batch B helpers (S/R/DS/DR) ---------- */

/** S2/DS6: one quota number, once. Badge = left, body = used/limit;
 *  no duplicate big number beside the bar. */
export function usageRowView(row: { label: string; used: number; limit: number; unit: string }): {
  badge: string; body: string; showBigNumber: boolean; pct: number;
} {
  const left = Math.max(0, row.limit - row.used);
  return {
    badge: left === 0 ? t('usageUsedUp') : t('usageLeft', { v0: left }),
    body: t('usageOfUnit', { v0: row.used, v1: row.limit, v2: row.unit }),
    showBigNumber: false,
    pct: row.limit > 0 ? Math.min(100, (row.used / row.limit) * 100) : 0,
  };
}

/** S2: assessments are cooldown-bound, never "Unlimited ∞". */
export function assessmentUsageView(used: number): { badge: string; body: string } {
  return {
    badge: t('assessmentCooldownRules'),
    body: t('assessmentUsageBody', { v0: used }),
  };
}

/** S4: appearance preview from the learner's real state. */
export function appearancePreview(opts: {
  levelLabel: string; dailyGoalMinutes: number; minutesToday: number; themeMode: string;
}): { title: string; subtitle: string; badges: string[]; progress: number } {
  const goal = Math.max(1, opts.dailyGoalMinutes);
  const notPlaced = opts.levelLabel.startsWith('Not placed') || opts.levelLabel.startsWith(t('appearanceNotPlaced'));
  return {
    title: notPlaced ? t('appearanceLevelNotPlaced') : t('appearanceLevel', { v0: opts.levelLabel }),
    subtitle: t('appearanceSubtitle', {
      v0: opts.minutesToday, v1: goal,
      v2: tPhrase(opts.themeMode.charAt(0).toUpperCase() + opts.themeMode.slice(1)).toLowerCase(),
    }),
    badges: [notPlaced ? t('appearanceNotPlaced') : opts.levelLabel.split(' ')[0], t('appearanceMinPerDay', { v0: goal }), tPhrase(opts.themeMode.charAt(0).toUpperCase() + opts.themeMode.slice(1))],
    progress: Math.min(100, Math.round((opts.minutesToday / goal) * 100)),
  };
}

/** S5: a "restored" banner is a moment, not furniture: it leaves
 *  on the next step or after 8 seconds. */
export function restoredBannerVisible(opts: {
  shownStep: number; currentStep: number; shownAt: number; now: number;
}): boolean {
  return opts.shownStep === opts.currentStep && opts.now - opts.shownAt < 8000;
}

export interface RegisterDraft { name: string; email: string; marketing: boolean }

/** S6: register form survives refresh — name/email only, the
 *  password is never persisted. */
export function serializeRegisterDraft(draft: RegisterDraft): string {
  return JSON.stringify({
    name: draft.name.slice(0, 100),
    email: draft.email.slice(0, 254),
    marketing: draft.marketing === true,
    savedAt: Date.now(),
  });
}

export function parseRegisterDraft(raw: string | null, now = Date.now()): RegisterDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.name !== 'string' || typeof v.email !== 'string') return null;
    if (typeof v.savedAt === 'number' && now - v.savedAt > DRAFT_MAX_AGE_MS) return null;
    if (!v.name && !v.email) return null;
    return { name: v.name, email: v.email, marketing: v.marketing === true };
  } catch { return null; }
}

/** S7: offline home shows one honest card; generic mission and
 *  "—" word-of-day never stack beside the error. */

/** PF06: XP shown on the completion screen comes from the best
 *  recorded attempt for the lesson — a failed attempt earlier the
 *  same day (xp 0) must not mask the passing attempt's XP. */
export function lessonHistoryXp(
  history: { lessonId?: string; xpEarned?: number }[], lessonId: string,
): number | undefined {
  const entries = history.filter((h) => h.lessonId === lessonId);
  if (!entries.length) return undefined;
  return Math.max(...entries.map((h) => h.xpEarned ?? 0));
}

/** PF05: a single-level course reads "A1", not "A1–A1". */
export function courseLevelRangeLabel(levelFrom: string, levelTo: string): string {
  return levelFrom === levelTo ? levelFrom : `${levelFrom}–${levelTo}`;
}

/** PF05: catalog search ignores surrounding/repeated whitespace. */
export function normalizeCatalogQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** PF04: Home level card eyebrow must fit a half-width card at
 *  390px — the long provisional label goes under the ring, not in
 *  the letter-spaced eyebrow where it broke mid-word. */
export function homeLevelCardLabel(level: string, source?: LevelSource | string): { eyebrow: string; sub: string | null } {
  const display = levelDisplayLabel(level, source);
  if (display.length <= 4) return { eyebrow: t('homeLevelEyebrow', { v0: display }), sub: null };
  return { eyebrow: t('homeLevelEyebrowPlain'), sub: display };
}

/** PF04: the week card badge is a check only when today's goal is
 *  actually met; otherwise a neutral pending marker. */
export function homeWeekBadge(minutesToday: number, goalMinutes: number): 'met' | 'pending' {
  return goalMinutes > 0 && minutesToday >= goalMinutes ? 'met' : 'pending';
}

/** PF04: daily-goal button says Start until a lesson is really in
 *  progress — "Continue" for a brand-new learner is a false claim. */
export function homeDailyGoalButtonLabel(nextLessonId: string | null | undefined, inProgressLessonId: string | null | undefined): string {
  if (!nextLessonId) return t('browseLessonsLabel');
  return inProgressLessonId === nextLessonId ? t('continueLessonLabel') : t('startLessonLabel');
}

export function homeOfflineView(opts: {
  offline: boolean; lessonsError: string | null;
  hasNextLesson: boolean; hasWord: boolean;
}): { showMission: boolean; showWordOfDay: boolean; showSingleOfflineCard: boolean } {
  const broken = opts.offline || Boolean(opts.lessonsError);
  return {
    showMission: !broken || opts.hasNextLesson,
    showWordOfDay: !broken || opts.hasWord,
    showSingleOfflineCard: broken && !opts.hasNextLesson,
  };
}

/** R2: typed practice copy talks about typed words only. */
export function pronunciationTypedCopy(score: number, focus: string): { headline: string; note: string } {
  if (score >= 90) {
    return {
      headline: t('pronTypedMatch'),
      note: t('pronTypedMatchNote', { v0: focus }),
    };
  }
  if (score >= 60) {
    return {
      headline: t('pronTypedMost'),
      note: t('pronTypedMostNote', { v0: focus }),
    };
  }
  return {
    headline: t('pronTypedKeep'),
    note: t('pronTypedKeepNote', { v0: focus }),
  };
}

/** R3: normalise a server history row (at/scorePct/onboarding)
 *  into the shape the screen renders; nothing silently blank. */
export function historyEntryView(raw: {
  id: string; type: string; title: string; date?: string; at?: string;
  durationMinutes: number; xpEarned: number; scoreLabel?: string; scorePct?: number;
  lessonId?: string;
}): {
  id: string; type: string; title: string; date: string;
  durationMinutes: number; xpEarned: number; scoreLabel?: string;
  lessonId?: string; icon: string;
} {
  const icons: Record<string, string> = {
    lesson: 'book-outline', voice: 'mic-outline', assessment: 'clipboard-outline',
    conversation: 'chatbubbles-outline', writing: 'create-outline',
    onboarding: 'sparkles-outline',
  };
  return {
    id: raw.id, type: raw.type, title: raw.title,
    date: raw.date ?? raw.at ?? '',
    durationMinutes: raw.durationMinutes, xpEarned: raw.xpEarned,
    scoreLabel: raw.scoreLabel
      ?? (raw.scorePct !== undefined ? `${raw.scorePct}%`
        : raw.type === 'onboarding' ? t('planCreatedLabel') : undefined),
    lessonId: raw.lessonId,
    icon: icons[raw.type] ?? 'time-outline',
  };
}

/** R4: the inbox count is unread, and says so. */
export function inboxLabel(unread: number): string {
  return unread > 0 ? t('inboxUnread', { v0: unread }) : t('inboxLabel');
}

export function plural(n: number, singular: string, pluralForm?: string): string {
  return `${n} ${n === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

/** R5: no "goal(s)". */
export function goalCountLabel(n: number): string {
  if (n === 0) return t('goalCountNone');
  return n === 1 ? t('goalCountSelectedOne') : t('goalCountSelected', { v0: n });
}

export function weeklyGoalLabel(met: number, days: number): string {
  return t('weeklyGoalLabel', { v0: met, v1: days });
}

/** R6: an unknown plan id will never load on retry. */
export function checkoutPlanState(opts: { loading: boolean; planFound: boolean }): {
  kind: 'loading' | 'not-found' | 'ready'; canRetry: boolean;
} {
  if (opts.loading) return { kind: 'loading', canRetry: false };
  if (!opts.planFound) return { kind: 'not-found', canRetry: false };
  return { kind: 'ready', canRetry: false };
}

/** R8: export contents stated plainly (mirrors server manifest). */
export function exportContentsLabel(): string {
  return t('exportContents');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** R9: expected 4xx answers are handled states, not errors to log. */
export function isExpectedClientError(status: number | undefined): boolean {
  return status !== undefined && status >= 400 && status < 500;
}

/** DS5: compare-table values break between words, never mid-word
 *  ("Placemen/t"). Long values get an explicit word break. */
export function compareValueLabel(value: string): string {
  // Long single-word row labels get a short honest synonym so they
  // never break mid-word in the narrow feature column (DS5).
  if (value === 'Assessments') return t('checksLabel');
  value = tPhrase(value);
  if (value.length <= 14) return value;
  const words = value.split(' ');
  if (words.length < 2) return value;
  let first = words[0];
  let i = 1;
  while (i < words.length && `${first} ${words[i]}`.length <= 10) {
    first = `${first} ${words[i]}`;
    i += 1;
  }
  const rest = words.slice(i).join(' ');
  return rest ? `${first}\n${rest}` : first;
}

/* ---------- QA32 putaran-2 helpers ---------- */

/** Q32-T1 copy: abandoning before submit never locks the learner
 *  out; the 14-day cooldown starts only after a submitted result. */
export const ABANDON_DIALOG_BODY =
  'Answers will be discarded and no result is recorded. '
  + 'You can start again right away — abandoning before you submit '
  + 'does not start the 14-day retake cooldown. That cooldown only '
  + 'applies after a submitted result.';

export const PLACEMENT_RETAKE_POLICY =
  'After you submit, you can retake after 14 days. Abandoning '
  + 'before you submit does not lock you out — you can start again '
  + 'right away.';

/** Q32-S2: the pause screen must know the attempt is dead. */
export function assessmentPauseExpired(
  deadlineAtMs: number | null | undefined, now = Date.now(),
): boolean {
  return Boolean(deadlineAtMs && now > deadlineAtMs);
}

/** Q32-R1: a kind-framed player (grammar/listening/reading) only
 *  opens lessons of that kind, like the writing guard (T6). */
export function lessonModeMismatch(
  mode: 'content' | 'grammar' | 'listening' | 'reading',
  lessonKind: string | undefined,
): boolean {
  return mode !== 'content' && lessonKind !== mode;
}

/** DT1: a card cut by the fold must read as "scroll", not broken.
 *  The affordance pill shows only while more content sits below
 *  the viewport and the learner has not reached the bottom. */
export function scrollAffordanceVisible(opts: {
  contentHeight: number; viewportHeight: number; offsetY: number;
}): boolean {
  if (!opts.contentHeight || !opts.viewportHeight) return false;
  const remaining = opts.contentHeight - opts.viewportHeight - opts.offsetY;
  return remaining > 120;
}

/** Q32-S3: last-loaded bootstrap snapshot, restored offline so a
 *  signed-in learner is never dumped on Welcome. Versioned and
 *  age-capped; anything malformed is ignored, never rendered. */
export const BOOTSTRAP_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface BootstrapSnapshot<T = unknown> { savedAt: number; data: T }

export function serializeBootstrapSnapshot<T>(data: T, now = Date.now()): string {
  return JSON.stringify({ v: 1, savedAt: now, data });
}

export function parseBootstrapSnapshot<T>(
  raw: string | null, now = Date.now(),
): BootstrapSnapshot<T> | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { v?: unknown; savedAt?: unknown; data?: T };
    if (v.v !== 1 || typeof v.savedAt !== 'number' || v.data === undefined) return null;
    if (now - v.savedAt > BOOTSTRAP_SNAPSHOT_MAX_AGE_MS) return null;
    const user = (v.data as { user?: { id?: unknown } }).user;
    if (!user || typeof user.id !== 'string' || !user.id) return null;
    return { savedAt: v.savedAt, data: v.data };
  } catch { return null; }
}

/** Q32-S1: a consent toggle that fails to save reverts to the
 *  value the server actually holds — never a lying ON switch. */
export function consentToggleAfterFailure(previous: boolean): boolean {
  return previous;
}

/** Q32-R3: checkout preview total is the listed price; no invented
 *  tax is added in a preview where nothing can be charged. */
export function checkoutPreviewTotalMinor(amountMinor: number): number {
  return amountMinor;
}

/** QA51: format plan money by currency. IDR minor units are whole
 *  rupiah grouped Indonesian-style (Rp49.000), matching the API
 *  priceLabel; other currencies keep minor/100 with two decimals. */
export function formatPlanMoney(currency: string, amountMinor: number): string {
  if (currency === 'IDR') {
    const grouped = String(Math.trunc(Math.abs(amountMinor))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${amountMinor < 0 ? '-' : ''}Rp${grouped}`;
  }
  return `$${(amountMinor / 100).toFixed(2)}`;
}

/* ---------- QA34 putaran-3 helpers ---------- */

/** Q34-S1: the server attempt is the cross-context source of truth.
 *  Start returns the active attempt with its saved answers; merge
 *  them under any same-attempt local draft (a local answer whose
 *  autosave failed is newer than the server copy). Answers for
 *  questions outside this attempt are dropped, never resurrected. */
export function mergeServerAnswers(
  serverAnswers: Record<string, string> | undefined,
  localAnswers: Record<string, string>,
  validQuestionIds: Iterable<string>,
): Record<string, string> {
  const valid = new Set(validQuestionIds);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(serverAnswers ?? {})) {
    if (valid.has(k) && typeof v === 'string') out[k] = v;
  }
  for (const [k, v] of Object.entries(localAnswers)) {
    if (valid.has(k)) out[k] = v;
  }
  return out;
}

/** Q34-S1: where a resumed attempt opens. A same-device draft keeps
 *  its saved position; a fresh context opens at the first incomplete
 *  question (matching counts only when every pair is matched), or
 *  the last question when everything is already answered so Submit
 *  is one tap away. */
export function assessmentResumeIndex(
  questions: { id: string; kind: string; matchingLeft?: string[]; pairs?: { left: string }[] }[],
  answers: Record<string, string>,
  savedIndex?: number,
): number {
  if (questions.length === 0) return 0;
  if (savedIndex !== undefined && Number.isFinite(savedIndex)) {
    return Math.max(0, Math.min(questions.length - 1, Math.floor(savedIndex)));
  }
  const firstIncomplete = questions.findIndex(
    (q) => !answerCompleteness(q, answers[q.id] ?? '').complete,
  );
  return firstIncomplete === -1 ? questions.length - 1 : firstIncomplete;
}

/** Q34-S1 (lesson): server draft answers are keyed by question id;
 *  the player keys answers by block id. Map only blocks that really
 *  carry that question. */
export function lessonAnswersFromServer(
  serverAnswers: Record<string, string> | undefined,
  blocks: { id: string; kind: string; question?: { id: string } }[],
): LessonAnswers {
  const out: LessonAnswers = {};
  for (const block of blocks) {
    if (block.kind !== 'question' || !block.question) continue;
    const value = serverAnswers?.[block.question.id];
    if (typeof value === 'string' && value !== '') {
      out[block.id] = { questionId: block.question.id, value, correct: null };
    }
  }
  return out;
}

/** Q34-S1 (lesson): local answers win over the server copy (an
 *  autosave may still be in flight), server fills the rest so a
 *  fresh context sees every saved answer selected. */
export function mergeLessonAnswers(
  serverAnswers: LessonAnswers,
  localAnswers: LessonAnswers,
): LessonAnswers {
  return { ...serverAnswers, ...localAnswers };
}

/** Q34-R1: one honest timed rule for demo and API alike. The demo
 *  now runs on the same deadline, so pausing never stops it. */
export const ASSESSMENT_TIMED_RULE =
  'Timed — remaining time is always visible and the deadline keeps '
  + 'running while paused. Pausing does not stop the timer.';

export const ASSESSMENT_PAUSE_BODY_API =
  'Answers autosave to the server; if the network drops, unsaved '
  + 'answers are re-sent when you submit.';

export const ASSESSMENT_PAUSE_BODY_DEMO =
  'In this preview answers are kept on this device and you resume '
  + 'from the same question; in the real app they autosave to the '
  + 'server. Pausing does not stop the deadline.';

/** Scroll affordance placement (Q34-R2 disc replaced by the audit
 *  69 M5 bottom fade; see Page in components/ui.tsx). */
export function scrollHintPlacement(footerHeight: number): {
  bottom: number; height: number;
} {
  // Audit 69 M5: bottom fade (not a disc). It sits directly above the
  // sticky footer when there is one, so it can never cover footer CTA
  // labels; without a footer it ends at the page bottom, above the
  // bottom navigation.
  return { bottom: Math.max(0, footerHeight), height: 46 };
}

/** Q34-R3: support copy must not promise an email reply while
 *  production email is not configured. */
export const SUPPORT_SENT_BODY_API =
  'Your message is stored for the support team to review. Email '
  + 'replies are not available yet, so we cannot promise a reply '
  + 'by email.';

export const SUPPORT_SENT_BODY_DEMO =
  'Your message is noted in this preview only — nothing is sent '
  + 'and no email reply will follow.';

/** Q34-R3: a failed account deletion says so inline, next to the
 *  form, and states plainly that nothing was deleted. */
export function deleteAccountErrorCopy(serverMessage?: string): string {
  const detail = serverMessage?.trim();
  return detail
    ? t('deleteNotDeletedDetail', { v0: detail })
    : t('deleteNotDeleted');
}

/** PF01: a double-tap/click on a navigation CTA must not fall through
 *  onto the next screen's control at the same spot (double-clicking
 *  "Get started" silently selected the first onboarding goal).
 *  Presses landing within the window after a screen change are the
 *  tail of the gesture that caused the change, not a new intent. */
export const PRESS_GUARD_WINDOW_MS = 350;
export function shouldBlockPressAfterScreenChange(
  screenChangedAt: number, now: number, windowMs: number = PRESS_GUARD_WINDOW_MS,
): boolean {
  if (!screenChangedAt) return false;
  const elapsed = now - screenChangedAt;
  return elapsed >= 0 && elapsed < windowMs;
}


/** PF02: first onboarding step still missing a required answer, or
 *  null when the plan can honestly be marked complete. Deep-linking
 *  straight to the plan/microphone step must not finish an empty
 *  onboarding. */
export function firstMissingOnboardingStep(a: {
  goals: string[]; experience: string; interests: string[];
}): 'OnboardingGoal' | 'OnboardingExperience' | 'OnboardingInterests' | null {
  if (!a.goals.length) return 'OnboardingGoal';
  if (!a.experience) return 'OnboardingExperience';
  if (!a.interests.length) return 'OnboardingInterests';
  return null;
}

/* ---------- PF10 writing helpers ---------- */

/** Word count the way the server counts (whitespace fields). */
export function writingWordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Feedback floor/ceiling, checked client-side so a doomed request
 *  never burns quota or a provider call (server enforces the same). */
export function writingFeedbackGate(words: number): string | null {
  if (words < 10) return t('writingFeedbackMin');
  if (words > 500) return t('writingFeedbackMax', { v0: words });
  return null;
}

export type WritingDraftStatus = 'saving' | 'saved' | 'error';

/** Honest autosave label: never claim "saved" before the server
 *  confirmed, and say plainly when a save failed. */
export function writingDraftHint(
  status: WritingDraftStatus | undefined, words: number, loaded: boolean,
): string {
  if (!loaded) return t('writingDraftLoading', { v0: words });
  if (status === 'saving') return t('writingDraftSaving', { v0: words });
  if (status === 'error') return t('writingDraftError', { v0: words });
  if (status === 'saved') return t('writingDraftSaved', { v0: words });
  return t('writingDraftStart', { v0: words });
}

/* ---------- Curriculum integration display fallbacks (doc 44) ---------- */

/** Imported curriculum courses have no authored outcome/prerequisites
 *  (the authoring schema carries neither): display the authored
 *  description as the outcome and state the empty prerequisite
 *  plainly instead of rendering blanks. Authored values win. */
export function courseDisplayCopy<T extends {
  description: string; outcome: string; prerequisites: string; levelFrom?: string;
}>(course: T): T {
  // H5: never duplicate the description as the outcome, and never
  // claim "no prerequisites" for B1–C1 courses.
  const outcome = course.outcome?.trim() && course.outcome.trim() !== course.description.trim()
    ? course.outcome : '';
  const prev = course.levelFrom ? CEFR_ORDER[cefrIndex(course.levelFrom) - 1] : undefined;
  const prerequisites = course.prerequisites?.trim()
    ? course.prerequisites
    : !prev || prev === 'Pre-A1'
      ? t('courseNoPrereq')
      : t('courseFinishFirst', { v0: prev, v1: course.levelFrom });
  return { ...course, outcome, prerequisites };
}

/** Imported vocabulary has an Indonesian meaning but no English
 *  definition: the meaning is the definition shown, never a blank. */
export function vocabularyDisplayDefinition(item: {
  definition: string; translationId?: string;
}): string {
  return item.definition?.trim() ? item.definition : (item.translationId ?? '');
}

/* ---------- Audit 46/48/49 learner fixes (pure, testable) ---------- */

/** Age gate 16+ (keputusan terkunci): strict YYYY-MM-DD, real
 *  calendar date, age computed on `now`. Server enforces the same;
 *  this only stops a doomed/under-age submit early and honestly. */
export const MINIMUM_AGE_YEARS = 16;
export function ageOnDate(dateOfBirth: string, now = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCFullYear() !== y || birth.getUTCMonth() !== mo - 1 || birth.getUTCDate() !== d) return null;
  let age = now.getFullYear() - y;
  const beforeBirthday = now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}
export function dateOfBirthError(dateOfBirth: string, now = new Date()): string | undefined {
  if (!dateOfBirth.trim()) return t('dobEnter');
  const age = ageOnDate(dateOfBirth, now);
  if (age === null) return t('dobRealDate');
  if (age < MINIMUM_AGE_YEARS) return t('dobTooYoung');
  if (age > 120) return t('dobCheckYear');
  return undefined;
}
/** Auto-format typed digits to YYYY-MM-DD while typing. */
export function formatDateOfBirthInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

/** H2/K-01: a level-* bank proves that level only — never a generic
 *  CEFR estimate from the raw score. */
export function levelAssessmentLevel(typeId: string): string | null {
  const m = /^level-([a-c][12])$/i.exec(typeId.trim());
  return m ? m[1].toUpperCase() : null;
}
export function assessmentTypeLabel(typeId: string): string {
  const level = levelAssessmentLevel(typeId);
  if (level) return t('assessmentLevelLabel', { v0: level });
  return tPhrase(typeId.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));
}
export function assessmentResultView(result: {
  typeId: string; scorePercent: number; estimatedLevel: string; scoringNote?: string;
}): { headline: string; subline: string; pastLabel: string; celebrate: boolean; scoringNote?: string } {
  const level = levelAssessmentLevel(result.typeId);
  const celebrate = result.scorePercent >= 70;
  if (level) {
    const reached = result.scorePercent >= 70;
    return {
      headline: t('assessmentHeadline', { v0: level, v1: result.scorePercent }),
      subline: reached
        ? t('assessmentReached', { v0: level })
        : t('assessmentNotReached', { v0: level }),
      pastLabel: reached ? t('assessmentPastReached', { v0: level }) : t('assessmentPastNotReached', { v0: level }),
      celebrate,
      // Level banks are MCQ-only: a rubric/open-answer note is wrong.
      scoringNote: undefined,
    };
  }
  const updates = result.typeId === 'placement' || result.typeId === 'periodic-review';
  return {
    headline: updates
      ? t('assessmentLevelHeadline', { v0: result.estimatedLevel, v1: result.scorePercent })
      : t('assessmentTypeHeadline', { v0: assessmentTypeLabel(result.typeId), v1: result.scorePercent }),
    subline: updates
      ? t('assessmentEstimateNote')
      : t('assessmentPracticeNote'),
    pastLabel: updates ? t('assessmentEstimatedLevel', { v0: result.estimatedLevel }) : t('assessmentPracticeScore'),
    celebrate,
    scoringNote: result.scoringNote,
  };
}
/** M14: instruction rules that match the actual type. */
export function assessmentRuleLines(type: {
  id: string; timed: boolean; affectsPath: boolean; retakePolicy: string; skills: string[];
}): string[] {
  const level = levelAssessmentLevel(type.id);
  const lines = [
    type.timed ? tPhrase(ASSESSMENT_TIMED_RULE) : t('ruleUntimed'),
    t('ruleGoBack'),
  ];
  if (type.retakePolicy?.trim()) lines.push(tPhrase(type.retakePolicy.trim()));
  if (level) {
    lines.push(t('ruleLevelMcq', { v0: level }));
  } else {
    if (type.skills.includes('listening')) lines.push(t('ruleListeningTranscript'));
    if (type.skills.includes('speaking') || type.skills.includes('writing')) {
      lines.push(t('ruleTypedRubric'));
    }
    lines.push(type.affectsPath
      ? t('ruleUpdatesPath')
      : t('rulePracticeOnly'));
  }
  return lines;
}
/** M14: honest description overrides for seeded types whose server
 *  copy promises something the bank is not. */
export function assessmentDescriptionCopy(type: { id: string; description: string }): string {
  if (type.id === 'lesson-quiz') return t('descLessonQuiz');
  if (type.id === 'skill-check') return t('descSkillCheck');
  const level = levelAssessmentLevel(type.id);
  if (level) return t('descLevelCheck', { v0: level });
  return tPhrase(type.description);
}

/** Assessment type title in the app language (audit 69 M3): level
 *  finals follow the localized pattern, catalogue titles go through
 *  the phrase map. */
export function assessmentTitleLabel(type: { id: string; title: string }): string {
  const level = levelAssessmentLevel(type.id);
  if (level) return t('assessmentLevelLabel', { v0: level });
  return tPhrase(type.title);
}

/** H1/M9: the active course follows the in-progress lesson, else the
 *  course at (or nearest below) the estimated level with open
 *  lessons, else the first course with open lessons. */
export interface CourseLike { id: string; levelFrom: string; levelTo?: string; lessonIds: string[]; levelLocked?: boolean }
export interface LessonLike { id: string; courseId: string; level: string }
export function pickActiveCourse<T extends CourseLike>(
  courses: T[], completedIds: string[], inProgressLessonId: string | null | undefined,
  estimatedLevel: string,
): T | undefined {
  if (!courses.length) return undefined;
  const inProgress = inProgressLessonId
    ? courses.find((c) => c.lessonIds.includes(inProgressLessonId)) : undefined;
  if (inProgress) return inProgress;
  const open = courses.filter((c) => !c.levelLocked
    && c.lessonIds.some((id) => !completedIds.includes(id)));
  const pool = open.length ? open : courses.filter((c) => !c.levelLocked);
  if (!pool.length) return courses[0];
  const target = cefrIndex(estimatedLevel);
  return [...pool].sort((a, b) => {
    const da = Math.abs(cefrIndex(a.levelFrom) - target) + (cefrIndex(a.levelFrom) > target ? 0.5 : 0);
    const db = Math.abs(cefrIndex(b.levelFrom) - target) + (cefrIndex(b.levelFrom) > target ? 0.5 : 0);
    return da - db;
  })[0];
}
/** Next open lesson: after `afterLessonId` in its own course first,
 *  then the active course in order, then level-nearest. Never jumps
 *  back to A1 lesson 1 for a B2 learner with an active B2 course. */
export function nextLessonCourseAware<L extends LessonLike, C extends CourseLike>(
  lessons: L[], courses: C[], completedIds: string[],
  opts: { inProgressLessonId?: string | null; estimatedLevel: string; afterLessonId?: string | null },
): L | undefined {
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const openIn = (course?: C, fromIndex = 0): L | undefined => {
    if (!course || course.levelLocked) return undefined;
    for (let i = fromIndex; i < course.lessonIds.length; i += 1) {
      const lesson = byId.get(course.lessonIds[i]);
      if (lesson && !completedIds.includes(lesson.id) && lesson.id !== opts.afterLessonId) return lesson;
    }
    return undefined;
  };
  if (opts.afterLessonId) {
    const course = courses.find((c) => c.lessonIds.includes(opts.afterLessonId as string));
    const idx = course ? course.lessonIds.indexOf(opts.afterLessonId) : -1;
    const after = openIn(course, idx + 1);
    if (after) return after;
    // Course finished: continue at the next course in catalog order.
    if (course) {
      const ci = courses.indexOf(course);
      for (let i = ci + 1; i < courses.length; i += 1) {
        const next = openIn(courses[i]);
        if (next) return next;
      }
    }
  }
  const inProgress = opts.inProgressLessonId ? byId.get(opts.inProgressLessonId) : undefined;
  if (inProgress && !completedIds.includes(inProgress.id)) return inProgress;
  const active = pickActiveCourse(courses, completedIds, opts.inProgressLessonId, opts.estimatedLevel);
  return openIn(active) ?? nextLessonForLevel(lessons, completedIds, opts.estimatedLevel);
}
export function nextLevelLabel(level: string): string | null {
  const i = (CEFR_ORDER as readonly string[]).indexOf(level);
  if (i < 0 || i >= CEFR_ORDER.length - 1) return null;
  return CEFR_ORDER[i + 1];
}

/** H5: distinct icon per level when the importer left the generic one. */
export function courseIconForLevel(levelFrom: string, icon?: string): string {
  if (icon && icon !== 'book-outline') return icon;
  const icons: Record<string, string> = {
    'Pre-A1': 'leaf-outline', A1: 'sparkles-outline', A2: 'chatbubbles-outline',
    B1: 'compass-outline', B2: 'briefcase-outline', C1: 'trophy-outline', C2: 'ribbon-outline',
  };
  return icons[levelFrom] ?? 'book-outline';
}
/** H5/M10: a filter row only earns its place when it can actually
 *  distinguish courses. */
export function catalogFilterVisibility(courses: { topics: string[]; skills: string[] }[]):
  { showTopics: boolean; showSkills: boolean } {
  const skillSets = new Set(courses.map((c) => [...c.skills].sort().join(',')));
  return {
    showTopics: courses.some((c) => c.topics.length > 0),
    showSkills: skillSets.size > 1,
  };
}
/** M10/M2: Recommended = level distance first, preferred-topic match
 *  as the tiebreak (topics finally do something real). */
export function recommendedCourseRank(
  course: { levelFrom: string; topics: string[]; title: string },
  estimatedLevel: string, preferredTopics: string[],
): number {
  const dist = Math.abs(cefrIndex(course.levelFrom) - cefrIndex(estimatedLevel))
    + (cefrIndex(course.levelFrom) > cefrIndex(estimatedLevel) ? 0.5 : 0);
  const topicHit = course.topics.some((t) => preferredTopics.includes(t)) ? -0.25 : 0;
  return dist + topicHit;
}

/** H6: when the "definition" IS the Indonesian meaning, show it once
 *  with an honest label and no guess-then-reveal card. */
export function vocabularyDetailView(item: {
  definition: string; translationId?: string; related?: string[];
}): { definitionLabel: string; definitionIsTranslation: boolean; showGuessCard: boolean; showRelated: boolean } {
  const def = item.definition?.trim() ?? '';
  const tr = item.translationId?.trim() ?? '';
  const isTranslation = Boolean(tr) && (!def || def === tr);
  return {
    definitionLabel: isTranslation ? 'Arti (Bahasa Indonesia)' : 'Definition',
    definitionIsTranslation: isTranslation,
    showGuessCard: !isTranslation && Boolean(tr),
    showRelated: Boolean(item.related?.length),
  };
}

/**
 * Text the lesson SamplePlayer reads aloud via TTS. Real API lessons
 * carry no `transcript` field (only demo seed does) — the material
 * lives in the explanation block, so without this fallback the
 * listening player never appears for real learners (QA speech
 * 2026-12-26). Prefer an authored transcript, then dialogue/audio
 * block text, then the explanation body.
 */
export function lessonListenText(lesson: {
  transcript?: string; blocks?: { kind: string; body?: string }[];
}): string | null {
  if (lesson.transcript?.trim()) return lesson.transcript.trim();
  const blocks = lesson.blocks ?? [];
  for (const kind of ['dialogue', 'audio', 'explanation']) {
    const block = blocks.find((b) => b.kind === kind && b.body?.trim());
    if (block?.body) return block.body.trim();
  }
  return null;
}

/** H3: honest practice label when an imported lesson's kind promises
 *  a skill its blocks do not practise. Null when blocks match kind. */
export function lessonKindHonesty(lesson: {
  kind: string; blocks?: { kind: string; body?: string }[]; transcript?: string; article?: string; vocabularyIds?: string[];
}): { title: string; body: string } | null {
  const kinds = new Set((lesson.blocks ?? []).map((b) => b.kind));
  switch (lesson.kind) {
    case 'listening':
      if (lesson.transcript || kinds.has('audio') || kinds.has('dialogue')) return null;
      // Explanation-body material can be read aloud by TTS (labelled
      // as such, never as a recorded voice); no text at all keeps
      // the read-only honesty banner.
      return lessonListenText(lesson)
        ? { title: t('honestyTtsTitle'), body: t('honestyTtsBody') }
        : { title: t('honestyTranscriptTitle'), body: t('honestyTranscriptBody') };
    case 'speaking':
      if (kinds.has('speaking')) return null;
      return { title: t('honestySpeakingTitle'), body: t('honestySpeakingBody') };
    case 'vocabulary':
      if (kinds.has('vocabulary') || (lesson.vocabularyIds?.length ?? 0) > 0) return null;
      return { title: t('honestyWordsTitle'), body: t('honestyWordsBody') };
    case 'reading':
      if (lesson.article) return null;
      return { title: t('honestyReadingTitle'), body: t('honestyReadingBody') };
    default:
      return null;
  }
}
/** M15: writing prompt = authored prompt/objective, never the whole
 *  ~600-char explanation body dumped as the prompt. */
export function writingPromptView(lesson: {
  writingPrompt?: string; objective: string; blocks?: { kind: string; body: string }[];
}): string {
  if (lesson.writingPrompt?.trim()) return lesson.writingPrompt.trim();
  const block = (lesson.blocks ?? []).find((b) => b.kind === 'writing');
  if (block && block.body.trim().length <= 220) return block.body.trim();
  return lesson.objective;
}
/** M15: submit gate — 10 words of gibberish/repetition is not writing. */
export function writingSubmitGate(text: string): string | null {
  const words = text.trim().toLowerCase().split(/[^a-z']+/).filter(Boolean);
  if (words.length < 10) return t('writingSubmitMin', { v0: words.length });
  const unique = new Set(words).size;
  if (unique < 7) return t('writingSubmitUnique');
  if (!/[.!?]/.test(text)) return t('writingSubmitSentences');
  return null;
}

/** M1: pronunciation set bound to one level (20 phrases), falling
 *  back to nearest levels only when that level has too few. */
export function pronunciationSet<T extends { level?: string }>(
  phrases: T[], level: string | undefined, limit = 20,
): T[] {
  if (!level) return phrases.slice(0, limit);
  const exact = phrases.filter((p) => p.level === level);
  if (exact.length >= Math.min(limit, 5)) return exact.slice(0, limit);
  const target = cefrIndex(level);
  return [...phrases]
    .sort((a, b) => Math.abs(cefrIndex(a.level ?? 'A1') - target) - Math.abs(cefrIndex(b.level ?? 'A1') - target))
    .slice(0, limit);
}
/** M1: typed word match that respects word ORDER (LCS), not just
 *  presence — a scrambled phrase no longer scores 100. */
export function typedPhraseScore(phrase: string, attempt: string): number {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s']/g, '').split(/\s+/).filter(Boolean);
  const target = norm(phrase);
  const typed = norm(attempt);
  if (!target.length) return 0;
  const dp: number[] = new Array(typed.length + 1).fill(0);
  for (const w of target) {
    let prev = 0;
    for (let j = 0; j < typed.length; j += 1) {
      const keep = dp[j + 1];
      dp[j + 1] = w === typed[j] ? prev + 1 : Math.max(dp[j + 1], dp[j]);
      prev = keep;
    }
  }
  return Math.round((dp[typed.length] / target.length) * 100);
}

/** M7: plan benefit copy must match what is actually enforced —
 *  every A1–C1 course is open on Free; Premium differs in limits. */
export function honestPlanBenefits(benefits: string[], planId: string): string[] {
  const mapped = benefits.map((b) => {
    const low = b.toLowerCase();
    if (low.includes('core a1') || low.includes('core courses') || low.includes('starter')) {
      return t('planAllCourses');
    }
    if (low.trim() === 'all courses' || low.includes('all courses unlocked')) {
      return t('planHigherLimits');
    }
    // Activation copy (27 Dec 2026): the new server phrases, plus
    // the legacy Free "10 voice minutes per month" claim, which is
    // no longer true — Free voice is 20 minutes once after the
    // trial and never refills.
    if (low.includes('streak freeze')) return t('benefitStreakFreeze');
    if (low.includes('7-day') && low.includes('trial') && planId !== 'free') {
      return t('benefitPremiumTrial7');
    }
    if (planId === 'free' && low.includes('voice') && low.includes('minutes')) {
      return t('benefitFreeVoiceOnce');
    }
    return tPhrase(b);
  });
  const deduped = [...new Set(mapped)];
  if (planId === 'free' && !deduped.some((b) => b.includes('A1–C1'))) deduped.unshift(t('planAllCourses'));
  return deduped;
}

/** M8: credit measured active seconds, capped at twice the estimate
 *  (idle tab) and floored so a real finish still counts a little. */
export function lessonActiveSeconds(startedAtMs: number, nowMs: number, estimatedMinutes: number): number {
  const elapsed = Math.max(0, Math.round((nowMs - startedAtMs) / 1000));
  const cap = Math.max(120, Math.round(estimatedMinutes) * 120);
  return Math.min(cap, Math.max(30, elapsed));
}

/** L4: one reminder-time list everywhere (onboarding + settings). */
export const REMINDER_TIMES = ['07:00', '08:00', '12:30', '19:00', '20:30', '21:00'] as const;

/** Satu sumber default notifikasi (M1): sama persis dengan
 *  defaultNotificationPrefs() server — reminder 19:00 dan
 *  productUpdates OFF (marketing opt-in). Onboarding menampilkan
 *  reminderTime ini terpilih sebelum pengguna mengubahnya. */
export const DEFAULT_REMINDER_TIME = '19:00';
export const DEFAULT_NOTIFICATION_PREFS = {
  reminders: true,
  recommendations: true,
  subscription: true,
  productUpdates: false,
  reminderTime: DEFAULT_REMINDER_TIME,
} as const;

/** M11: group a 12-lesson course into its 4 modules of 3 (catalog
 *  order); smaller courses stay one unlabelled group. */
export function lessonModuleGroups<T>(lessons: T[]): { label: string | null; lessons: T[] }[] {
  if (lessons.length < 6) return [{ label: null, lessons }];
  const per = Math.ceil(lessons.length / 4);
  const groups: { label: string | null; lessons: T[] }[] = [];
  for (let i = 0; i < lessons.length; i += per) {
    groups.push({ label: t('moduleLabel', { v0: groups.length + 1 }), lessons: lessons.slice(i, i + per) });
  }
  return groups;
}

/** L8: step label can never read N > M after a re-import shrinks blocks. */
export function clampedStep(step: number, blockCount: number): number {
  if (blockCount <= 0) return 0;
  return Math.max(0, Math.min(step, blockCount - 1));
}

/* ---------- Doc 75: kacamata pengguna (pure, testable) ---------- */

/** Default UI language from the device (doc 72 P0-1): the first
 *  device locale we serve wins (id/in -> Indonesian, en -> English);
 *  a locale from Indonesia in another language (jv-ID, su-ID) or an
 *  Indonesian timezone falls back to Indonesian, our home market;
 *  anything else falls back to English. A saved in-app/server choice
 *  always wins over this — callers only use it when none exists. */
export function deviceLanguage(
  locales: readonly (string | null | undefined)[],
  timeZone?: string | null,
): 'id' | 'en' {
  for (const raw of locales) {
    const tag = (raw ?? '').trim().toLowerCase().replace(/_/g, '-');
    if (!tag) continue;
    const [primary, region] = tag.split('-');
    if (primary === 'id' || primary === 'in') return 'id';
    if (primary === 'en') return 'en';
    if (region === 'id') return 'id';
  }
  if (timeZone && /^Asia\/(Jakarta|Makassar|Jayapura|Pontianak)$/.test(timeZone)) return 'id';
  return 'en';
}

/** First-day Home (doc 72 P1-5): no lesson finished and no activity
 *  minutes yet this week. Onboarding XP alone does not count as
 *  activity, so a brand-new learner is not greeted by 0% metrics. */
export function isFirstDayHome(progress: {
  completedLessonIds: readonly string[];
  minutesToday: number;
  weeklyMinutes: readonly { minutes: number }[];
}): boolean {
  return progress.completedLessonIds.length === 0
    && progress.minutesToday <= 0
    && progress.weeklyMinutes.every((d) => d.minutes <= 0);
}

/** Monthly Premium price label for the Welcome/Create Account trial
 *  banners (doc 83): read from the plan data (API /plans, seed in
 *  demo) — never a hardcoded price in copy. Null when plan data is
 *  unavailable or has no paid monthly plan, so the banner simply
 *  shows its trial copy without inventing a price. */
export function monthlyPremiumPriceLabel(
  plans: readonly { amountMinor?: number; currency?: string; interval?: string }[] | null | undefined,
): string | null {
  const monthly = (plans ?? []).find(
    (p) => p.interval === 'month' && (p.amountMinor ?? 0) > 0 && p.currency);
  if (!monthly) return null;
  return formatPlanMoney(monthly.currency as string, monthly.amountMinor as number);
}

/** Trial banner body + after-trial monthly price when plan data is
 *  available (doc 83). The trial/speaking wording itself is
 *  unchanged; only the price sentence is appended. */
export function trialBannerBodyWithPrice(
  body: string,
  plans: readonly { amountMinor?: number; currency?: string; interval?: string }[] | null | undefined,
): string {
  const price = monthlyPremiumPriceLabel(plans);
  return price ? `${body} ${t('trialPriceAfterNote', { v0: price })}` : body;
}

/** Honest per-day framing for a paid IDR plan (doc 72 P1-8): the
 *  monthly price spread over 30 days / the yearly over 365, always
 *  stating the real one-time charge so it never reads as daily
 *  billing. Null for free or non-IDR plans (no invented framing). */
export function planPerDayLabel(plan: {
  amountMinor?: number; currency?: string; interval?: string;
}): string | null {
  const amount = plan.amountMinor ?? 0;
  if (amount <= 0 || plan.currency !== 'IDR') return null;
  if (plan.interval === 'month') {
    return t('planPerDayMonth', {
      v0: formatPlanMoney('IDR', Math.round(amount / 30)),
      v1: formatPlanMoney('IDR', amount),
    });
  }
  if (plan.interval === 'year') {
    return t('planPerDayYear', {
      v0: formatPlanMoney('IDR', Math.round(amount / 365)),
      v1: formatPlanMoney('IDR', amount),
    });
  }
  return null;
}

/** "300 voice minutes a month ≈ 10 minutes of speaking a day", read
 *  from the plan's own limit row — never a hardcoded quota claim. */
export function planVoicePerDayLabel(
  limits: readonly { label: string; value: string }[] | undefined,
): string | null {
  const row = (limits ?? []).find((l) => /voice|tutor minutes/i.test(l.label));
  const minutes = row ? Number((row.value.match(/\d+/) ?? [])[0]) : NaN;
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return t('planMinutesPerDay', { v0: minutes, v1: Math.round(minutes / 30) });
}

/** Date-of-birth parts (doc 72 P1-9): the form asks day/month/year
 *  in Indonesian order; the API still receives strict YYYY-MM-DD.
 *  Incomplete parts yield '' (the enter-your-date error); complete
 *  but impossible dates yield the ISO string so dateOfBirthError
 *  reports a real-calendar-date error. */
export function isoFromDobParts(day: string, month: string, year: string): string {
  const d = day.replace(/\D/g, ''), m = month.replace(/\D/g, ''), y = year.replace(/\D/g, '');
  if (!d || !m || y.length !== 4) return '';
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function dobPartsFromIso(iso: string): { day: string; month: string; year: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return m ? { day: m[3], month: m[2], year: m[1] } : { day: '', month: '', year: '' };
}

export interface LastVoiceSetup {
  modeId: string; scenarioId: string; difficulty: string;
  style: 'guided' | 'free-flow'; voice: string; accent: string;
  correction: 'gentle' | 'balanced' | 'detailed'; durationMinutes: number;
}

/** Parse the persisted last voice setup (doc 72 P1-6). Anything
 *  malformed returns null so the caller falls back to defaults —
 *  a corrupt draft must never block speaking. */
export function parseLastVoiceSetup(raw: string | null | undefined): LastVoiceSetup | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const str = (k: string) => (typeof v[k] === 'string' && (v[k] as string).trim() ? v[k] as string : null);
    const modeId = str('modeId'), scenarioId = str('scenarioId');
    if (!modeId || !scenarioId) return null;
    const difficulty = str('difficulty');
    const duration = Number(v.durationMinutes);
    return {
      modeId, scenarioId,
      difficulty: difficulty && ['A1', 'A2', 'B1', 'B2', 'C1'].includes(difficulty) ? difficulty : 'B1',
      style: v.style === 'free-flow' ? 'free-flow' : 'guided',
      voice: str('voice') ?? 'Warm',
      accent: str('accent') ?? 'American',
      correction: v.correction === 'gentle' || v.correction === 'detailed' ? v.correction : 'balanced',
      durationMinutes: [3, 5, 10].includes(duration) ? duration : 5,
    };
  } catch { return null; }
}

/* ---------- Activation: trial / one-time quota / streak freeze ----------
 * Decisions locked 27 Dec 2026: speaking still needs an account;
 * every new account gets a 7-day Premium trial from sign-up with no
 * card and no automatic charge; after the trial, 20 free voice
 * minutes once (never refills); Premium (incl. trial) gets 1
 * automatic streak freeze per local month; legal stays draft.
 * Pure view helpers so every surface tells the same story. */

export interface SubscriptionLike {
  planId: string;
  status?: string;
  isTrial?: boolean;
  trialEndsAt?: string | null;
  trialDaysLeft?: number;
  usage?: {
    voiceQuotaKind?: string;
    resetDate?: string | null;
  };
}

/** The free trial, however the payload spells it (status and/or
 *  isTrial) — old snapshots may carry only one of the two. */
export function isTrialSubscription(sub: SubscriptionLike | null | undefined): boolean {
  if (!sub) return false;
  return sub.isTrial === true || sub.status === 'trial';
}

/** Paid Premium (active or cancelled-but-still-in-period), never
 *  the free trial and never Free. */
export function isPaidPremium(sub: SubscriptionLike | null | undefined): boolean {
  if (!sub || sub.planId === 'free') return false;
  return !isTrialSubscription(sub);
}

/** "1 day" / "6 days" / "ends today" for the trial countdown. */
export function trialDaysLeftLabel(daysLeft: number | undefined): string {
  const days = Math.max(0, Math.floor(daysLeft ?? 0));
  if (days <= 0) return t('trialEndsToday');
  if (days === 1) return t('trialDayLeftOne');
  return t('trialDaysLeftMany', { v0: days });
}

export interface TrialBannerView {
  title: string;
  body: string;
  daysLeftLabel: string;
  endsLabel: string;
}

/** Home trial banner copy; null outside the trial. The first-day
 *  variant celebrates the start instead of counting down. */
export function trialBannerView(
  sub: SubscriptionLike | null | undefined,
  opts?: { firstDay?: boolean },
): TrialBannerView | null {
  if (!sub || !isTrialSubscription(sub)) return null;
  const endsLabel = sub.trialEndsAt ? formatDate(sub.trialEndsAt) : '';
  const daysLeftLabel = trialDaysLeftLabel(sub.trialDaysLeft);
  if (opts?.firstDay) {
    return {
      title: t('trialBannerFirstDayTitle'),
      body: t('trialBannerFirstDayBody', { v0: endsLabel }),
      daysLeftLabel,
      endsLabel,
    };
  }
  return {
    title: t('trialBannerTitle', { v0: daysLeftLabel }),
    body: t('trialBannerBody', { v0: endsLabel }),
    daysLeftLabel,
    endsLabel,
  };
}

/** "Premium Trial until 3 Jan 2027" for Profile badge/subtitle. */
export function premiumTrialUntilLabel(
  sub: SubscriptionLike | null | undefined,
): string | null {
  if (!sub || !isTrialSubscription(sub)) return null;
  const ends = sub.trialEndsAt ? formatDate(sub.trialEndsAt) : '';
  return ends ? t('premiumTrialUntil', { v0: ends }) : t('premiumTrialBadge');
}

export type VoiceQuotaKindView = 'trial' | 'one-time' | 'monthly';

/** Resolve the voice-quota regime: the server field wins; older
 *  payloads derive it (trial status, else Free = one-time after the
 *  trial era, paid = monthly) so copy never promises a refill the
 *  backend will not give. */
export function voiceQuotaKindOf(sub: SubscriptionLike | null | undefined): VoiceQuotaKindView {
  const kind = sub?.usage?.voiceQuotaKind;
  if (kind === 'trial' || kind === 'one-time' || kind === 'monthly') return kind;
  if (isTrialSubscription(sub)) return 'trial';
  if (!sub || sub.planId === 'free') return 'one-time';
  return 'monthly';
}

export interface VoiceQuotaView {
  kind: VoiceQuotaKindView;
  /** Screen subtitle under "Usage and quota". */
  subtitle: string;
  /** Hero explanation under the minutes-left number. */
  heroSubtitle: string;
  /** Unit line for the voice row ("x of y <unit>"). */
  unit: string;
  /** "How usage counts" banner body. */
  howBody: string;
  /** Shown when the voice limit is reached. */
  limitReachedNote: string;
  /** True only when a refill/reset date may be promised. */
  promisesRefill: boolean;
}

export function voiceQuotaView(sub: SubscriptionLike | null | undefined): VoiceQuotaView {
  const kind = voiceQuotaKindOf(sub);
  const resetDate = sub?.usage?.resetDate ?? null;
  if (kind === 'trial') {
    const ends = sub?.trialEndsAt ? formatDate(sub.trialEndsAt) : '';
    return {
      kind,
      subtitle: ends ? t('usageSubtitleTrial', { v0: ends }) : t('dailyLimitsResetAtMidnight'),
      heroSubtitle: t('usageVoiceTrialSub', { v0: ends }),
      unit: t('usageVoiceTrialUnit'),
      howBody: t('usageHowTrial'),
      limitReachedNote: t('limitReachedLessonsReviewsAndSavedWords'),
      promisesRefill: false,
    };
  }
  if (kind === 'one-time') {
    // The whole point of this branch: no reset/refill promise, ever.
    return {
      kind,
      subtitle: t('usageSubtitleOneTime'),
      heroSubtitle: t('usageVoiceOneTimeSub'),
      unit: t('usageVoiceOneTimeUnit'),
      howBody: t('usageHowOneTime'),
      limitReachedNote: t('usageLimitReachedOneTime'),
      promisesRefill: false,
    };
  }
  return {
    kind,
    subtitle: resetDate
      ? t('voiceQuotaResets', { v0: formatDate(resetDate) })
      : t('dailyLimitsResetAtMidnight'),
    heroSubtitle: t('usageVoiceMonthlySub'),
    unit: t('usageVoiceMonthlyUnit'),
    howBody: t('usageHowMonthly'),
    limitReachedNote: t('limitReachedLessonsReviewsAndSavedWords'),
    promisesRefill: true,
  };
}

export interface StreakFreezeLike {
  available: boolean;
  usedThisMonth: boolean;
  usedOn: string | null;
  resetDate: string | null;
}

export interface StreakFreezeView {
  state: 'available' | 'used' | 'free';
  /** Short status ("Available this month" / "Used on …"). */
  status: string;
  /** One-line row subtitle for SubscriptionManage. */
  rowSubtitle: string;
  /** Reset line for the Milestones card; null on Free. */
  resetLabel: string | null;
  /** Automatic-behaviour explanation. */
  note: string;
}

/** Streak-freeze copy for Milestones + SubscriptionManage. The
 *  server state wins; a missing payload derives from Premium-ness
 *  (available) vs Free (not included) instead of guessing usage. */
export function streakFreezeView(
  freeze: StreakFreezeLike | null | undefined,
  premium: boolean,
): StreakFreezeView {
  if (!premium && !freeze?.available && !freeze?.usedThisMonth) {
    return {
      state: 'free',
      status: t('streakFreezeFreeNote'),
      rowSubtitle: t('streakFreezeRowFree'),
      resetLabel: null,
      note: t('streakFreezeFreeNote'),
    };
  }
  const resetLabel = freeze?.resetDate
    ? t('streakFreezeResetOn', { v0: formatDate(freeze.resetDate) })
    : null;
  if (freeze?.usedThisMonth) {
    const usedLabel = freeze.usedOn
      ? t('streakFreezeUsedOn', { v0: formatDate(freeze.usedOn) })
      : t('streakFreezeUsedThisMonth');
    return {
      state: 'used',
      status: usedLabel,
      rowSubtitle: freeze.resetDate
        ? t('streakFreezeRowUsed', { v0: formatDate(freeze.resetDate) })
        : usedLabel,
      resetLabel,
      note: t('streakFreezeAutoNote'),
    };
  }
  return {
    state: 'available',
    status: t('streakFreezeAvailable'),
    rowSubtitle: t('streakFreezeRowAvailable'),
    resetLabel,
    note: t('streakFreezeAutoNote'),
  };
}

/** Legal draft banner gate: any version that names itself a draft
 *  ("0.3-draft", "0.1-draft", "draft-2") shows the banner; a final
 *  version ("1.0", "0.3") or a missing version does not. */
export function isDraftLegalVersion(version: string | null | undefined): boolean {
  if (!version) return false;
  return /(^|[-_\s.])draft($|[-_\s.])/i.test(version.trim());
}

/** premium_activated fires only on a real paid activation inside
 *  the session: previous state known and not paid, next state paid.
 *  The trial starting (Free -> trial, or first load already in
 *  trial) is NOT an activation; trial -> paid IS (conversion). */
export function isPremiumActivationTransition(
  prev: SubscriptionLike | null | undefined,
  next: SubscriptionLike | null | undefined,
): boolean {
  if (!prev || !next) return false;
  return !isPaidPremium(prev) && isPaidPremium(next);
}

/** Normalise the streak-freeze block shared by subscription and
 *  progress; anything malformed becomes the honest empty state. */
export function normalizeStreakFreeze(raw: unknown): StreakFreezeState {
  const v = (raw ?? {}) as Partial<StreakFreezeState>;
  return {
    available: v.available === true,
    usedThisMonth: v.usedThisMonth === true,
    usedOn: typeof v.usedOn === 'string' && v.usedOn ? v.usedOn : null,
    resetDate: typeof v.resetDate === 'string' && v.resetDate ? v.resetDate : null,
  };
}

const VOICE_QUOTA_KINDS: readonly string[] = ['trial', 'one-time', 'monthly'];

/**
 * Normalise GET /me/subscription (activation contract): status may
 * be 'trial', isTrial/trialEndsAt/trialDaysLeft describe the free
 * 7-day trial, usage.voiceQuotaKind names the quota regime and
 * usage.resetDate is null for the one-time free quota. Older
 * payloads/snapshots missing the new fields derive them from
 * plan/status instead of crashing or promising a refill.
 */
export function normalizeSubscription(raw: SubscriptionState): SubscriptionState {
  const planId = raw.planId || 'free';
  const premium = planId !== 'free';
  const isTrial = raw.isTrial === true || raw.status === 'trial';
  const status: SubscriptionState['status'] = isTrial
    ? 'trial'
    : raw.status === 'active' || raw.status === 'cancelled' || raw.status === 'free'
      ? raw.status
      : premium ? 'active' : 'free';
  const usage = raw.usage ?? ({} as SubscriptionState['usage']);
  const kind = usage.voiceQuotaKind;
  const voiceQuotaKind: VoiceQuotaKind = kind && VOICE_QUOTA_KINDS.includes(kind)
    ? kind
    : isTrial ? 'trial' : premium ? 'monthly' : 'one-time';
  return {
    ...raw,
    planId,
    status,
    isTrial,
    trialEndsAt: isTrial && typeof raw.trialEndsAt === 'string' && raw.trialEndsAt
      ? raw.trialEndsAt
      : null,
    trialDaysLeft: isTrial && typeof raw.trialDaysLeft === 'number'
      ? Math.max(0, Math.floor(raw.trialDaysLeft))
      : 0,
    streakFreeze: normalizeStreakFreeze(raw.streakFreeze),
    renewalDate: raw.renewalDate ?? null,
    accessUntil: raw.accessUntil ?? null,
    billingSource: raw.billingSource ?? '',
    usage: {
      ...usage,
      voiceQuotaKind,
      // One-time quota has no reset date; never surface a stale one.
      resetDate: voiceQuotaKind === 'one-time'
        ? null
        : typeof usage.resetDate === 'string' && usage.resetDate ? usage.resetDate : null,
    },
    invoices: raw.invoices ?? [],
  };
}

