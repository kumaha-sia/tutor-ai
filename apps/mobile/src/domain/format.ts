// Pure formatting / draft-validation helpers (unit-tested, no RN imports).
// One consistent date style across the app (audit S9): en-GB day-month
// for dates, 24h clock for times, never raw ISO or US m/d/Y.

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
  return d.toLocaleDateString('en-GB', opts);
}

/** "24 Dec 2026, 15:05" in the device timezone; '' when invalid. */
export function formatDateTime(value: string): string {
  const d = parseDate(value);
  if (!d) return '';
  return `${d.toLocaleDateString('en-GB', DATE_OPTS)}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

/** "15:05" device-local; '' when invalid. */
export function formatTime(value: string): string {
  const d = parseDate(value);
  if (!d) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Whole minutes, never "8.116666666666667 min" (audit S9). */
export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 min';
  if (minutes < 1) return '<1 min';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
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

/** Real device label for the session list (audit S5), from platform +
 *  user agent instead of a hardcoded "LERIVO mobile (mobile)". */
export function deviceLabel(platformOS: string, userAgent = '', osVersion = ''): { deviceName: string; platform: string } {
  if (platformOS === 'web') {
    const ua = userAgent;
    const browser = /Edg\//.test(ua) ? 'Edge'
      : /OPR\/|Opera/.test(ua) ? 'Opera'
      : /Firefox\//.test(ua) ? 'Firefox'
      : /Chrome\/|Chromium\//.test(ua) ? 'Chrome'
      : /Safari\//.test(ua) ? 'Safari' : 'Web browser';
    const os = /Windows/.test(ua) ? 'Windows'
      : /Android/.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
      : /Linux/.test(ua) ? 'Linux' : '';
    return { deviceName: os ? `${browser} on ${os}` : browser, platform: 'web' };
  }
  if (platformOS === 'android') return { deviceName: osVersion ? `Android ${osVersion} app` : 'Android app', platform: 'android' };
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
  lesson: { id: string; locked?: boolean; prerequisiteLessonId?: string; blocks?: unknown[] },
  completedIds: string[],
  courseLessonIds?: string[],
): { locked: boolean; prerequisiteLessonId?: string } {
  if (completedIds.includes(lesson.id)) return { locked: false };
  if (lesson.locked) return { locked: true, prerequisiteLessonId: lesson.prerequisiteLessonId };
  if (courseLessonIds) {
    const i = courseLessonIds.indexOf(lesson.id);
    if (i > 0 && !completedIds.includes(courseLessonIds[i - 1])) {
      return { locked: true, prerequisiteLessonId: courseLessonIds[i - 1] };
    }
  }
  return { locked: false };
}

/** T1: reminder preview copy from the chosen goal only — the account
 *  does not exist yet, so no minutes can be "done". */
export function onboardingReminderCopy(dailyMinutes: number): { title: string; body: string } {
  const goal = Number.isFinite(dailyMinutes) && dailyMinutes > 0 ? Math.round(dailyMinutes) : 10;
  return {
    title: `Your daily goal: ${goal} minutes a day`,
    body: `One gentle reminder a day. A short lesson gets you started toward your ${goal} minutes.`,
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
  if (source === 'self-estimate') return `${level} (provisional self-estimate)`;
  return level === 'Pre-A1' ? 'Not placed yet (provisional)' : `${level} (provisional)`;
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
  if (name.trim().length < 2) return 'Enter your name.';
  if ([...name.trim()].length > PROFILE_NAME_MAX) {
    return `Name is too long (max ${PROFILE_NAME_MAX} characters).`;
  }
  return undefined;
}

/** Q36-R2: empty and too-long are different mistakes with
 *  different fixes; never tell a filled message it is required.
 *  Counted in code points to match the server's rune count. */
export function supportMessageError(message: string): string | undefined {
  const trimmed = message.trim();
  if (trimmed === '') return 'Message is required.';
  if ([...trimmed].length > SUPPORT_MESSAGE_MAX) {
    return `Message is too long (max ${SUPPORT_MESSAGE_MAX} characters).`;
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
    badge: left === 0 ? 'Used up' : `${left} left`,
    body: `${row.used} of ${row.limit} ${row.unit}.`,
    showBigNumber: false,
    pct: row.limit > 0 ? Math.min(100, (row.used / row.limit) * 100) : 0,
  };
}

/** S2: assessments are cooldown-bound, never "Unlimited ∞". */
export function assessmentUsageView(used: number): { badge: string; body: string } {
  return {
    badge: 'Cooldown rules',
    body: `${used} completed assessments. Placement: retake 14 days after submitting (abandoning never locks you out); skill checks and lesson quizzes any time.`,
  };
}

/** S4: appearance preview from the learner's real state. */
export function appearancePreview(opts: {
  levelLabel: string; dailyGoalMinutes: number; minutesToday: number; themeMode: string;
}): { title: string; subtitle: string; badges: string[]; progress: number } {
  const goal = Math.max(1, opts.dailyGoalMinutes);
  const notPlaced = opts.levelLabel.startsWith('Not placed');
  return {
    title: notPlaced ? 'Level not placed yet' : `Level ${opts.levelLabel}`,
    subtitle: `${opts.minutesToday} of ${goal} minutes today · ${opts.themeMode} theme`,
    badges: [notPlaced ? 'Not placed' : opts.levelLabel.split(' ')[0], `${goal} min/day`, opts.themeMode],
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
  if (display.length <= 4) return { eyebrow: `LEVEL ${display} · XP`, sub: null };
  return { eyebrow: 'LEVEL · XP', sub: display };
}

/** PF04: the week card badge is a check only when today's goal is
 *  actually met; otherwise a neutral pending marker. */
export function homeWeekBadge(minutesToday: number, goalMinutes: number): 'met' | 'pending' {
  return goalMinutes > 0 && minutesToday >= goalMinutes ? 'met' : 'pending';
}

/** PF04: daily-goal button says Start until a lesson is really in
 *  progress — "Continue" for a brand-new learner is a false claim. */
export function homeDailyGoalButtonLabel(nextLessonId: string | null | undefined, inProgressLessonId: string | null | undefined): string {
  if (!nextLessonId) return 'Browse lessons';
  return inProgressLessonId === nextLessonId ? 'Continue lesson' : 'Start lesson';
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
      headline: 'Typed words match the phrase.',
      note: `Every typed word is in place. Focus to keep: ${focus}. (Typed check — not a voice score.)`,
    };
  }
  if (score >= 60) {
    return {
      headline: 'Most typed words match.',
      note: `Check the missing typed words, then try again. Focus: ${focus}.`,
    };
  }
  return {
    headline: 'Keep going — compare typed words.',
    note: `Type the phrase and compare your typed words, then retry. Focus: ${focus}.`,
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
        : raw.type === 'onboarding' ? 'Plan created' : undefined),
    lessonId: raw.lessonId,
    icon: icons[raw.type] ?? 'time-outline',
  };
}

/** R4: the inbox count is unread, and says so. */
export function inboxLabel(unread: number): string {
  return unread > 0 ? `Inbox · ${unread} unread` : 'Inbox';
}

export function plural(n: number, singular: string, pluralForm?: string): string {
  return `${n} ${n === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

/** R5: no "goal(s)". */
export function goalCountLabel(n: number): string {
  return n === 0
    ? 'No onboarding goals yet.'
    : `${plural(n, 'goal')} selected during onboarding.`;
}

export function weeklyGoalLabel(met: number, days: number): string {
  return `${met} of ${days} days met the goal · incl. today`;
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
  return 'Includes profile, onboarding, progress, assessments, saved words, '
    + 'writing drafts, conversations, voice transcripts, activity, XP, '
    + 'subscription and sessions. Never includes your password or tokens.';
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
  if (value === 'Assessments') return 'Checks';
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

/** Q34-R2: the scroll hint hugs the right edge as a small chevron
 *  disc instead of a centred pill, so it can never cover a CTA
 *  label in the middle of the fold. */
export function scrollHintPlacement(hasFooter: boolean): {
  right: number; bottom: number; size: number;
} {
  return { right: 14, bottom: hasFooter ? 118 : 104, size: 38 };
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
    ? `Account not deleted. ${detail}`
    : 'Account not deleted. Check your password and try again.';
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
  if (words < 10) return 'Write at least 10 words before requesting feedback.';
  if (words > 500) return `Feedback covers up to 500 words — this draft is ${words}. Shorten it or split it, then ask again. Your draft is kept.`;
  return null;
}

export type WritingDraftStatus = 'saving' | 'saved' | 'error';

/** Honest autosave label: never claim "saved" before the server
 *  confirmed, and say plainly when a save failed. */
export function writingDraftHint(
  status: WritingDraftStatus | undefined, words: number, loaded: boolean,
): string {
  if (!loaded) return `${words} words · Loading your saved draft…`;
  if (status === 'saving') return `${words} words · Saving draft…`;
  if (status === 'error') return `${words} words · Draft not saved yet — check your connection and tap Retry save.`;
  if (status === 'saved') return `${words} words · Draft saved`;
  return `${words} words · Start typing — autosave is on`;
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
      ? 'No prerequisites — start at the first lesson.'
      : `Finish ${prev} first, or take the placement test to start at ${course.levelFrom}.`;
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
  if (!dateOfBirth.trim()) return 'Enter your date of birth (YYYY-MM-DD). LERIVO is for ages 16 and over.';
  const age = ageOnDate(dateOfBirth, now);
  if (age === null) return 'Use a real date in YYYY-MM-DD format, for example 2008-05-17.';
  if (age < MINIMUM_AGE_YEARS) return 'LERIVO is for ages 16 and over, so this account cannot be created yet.';
  if (age > 120) return 'Check the year — that date of birth looks incorrect.';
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
  if (level) return `${level} assessment`;
  return typeId.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
export function assessmentResultView(result: {
  typeId: string; scorePercent: number; estimatedLevel: string; scoringNote?: string;
}): { headline: string; subline: string; pastLabel: string; celebrate: boolean; scoringNote?: string } {
  const level = levelAssessmentLevel(result.typeId);
  const celebrate = result.scorePercent >= 70;
  if (level) {
    const reached = result.scorePercent >= 70;
    return {
      headline: `${level} assessment · ${result.scorePercent}/100`,
      subline: reached
        ? `You reached the ${level} check mark. This practice result does not change your estimated level.`
        : `Not at the ${level} check mark yet (70/100). This practice result does not change your estimated level.`,
      pastLabel: `${level} check ${reached ? 'reached' : 'not reached yet'}`,
      celebrate,
      // Level banks are MCQ-only: a rubric/open-answer note is wrong.
      scoringNote: undefined,
    };
  }
  const updates = result.typeId === 'placement' || result.typeId === 'periodic-review';
  return {
    headline: updates
      ? `Level ${result.estimatedLevel} · ${result.scorePercent}/100`
      : `${assessmentTypeLabel(result.typeId)} · ${result.scorePercent}/100`,
    subline: updates
      ? 'A learning estimate — not official CEFR certification.'
      : 'A practice score — it does not change your estimated level.',
    pastLabel: updates ? `Estimated level ${result.estimatedLevel}` : 'Practice score',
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
    type.timed ? ASSESSMENT_TIMED_RULE : 'Untimed — take as long as you need.',
    'You can go back and change answers before submitting.',
  ];
  if (type.retakePolicy?.trim()) lines.push(type.retakePolicy.trim());
  if (level) {
    lines.push(`Multiple-choice questions for the ${level} course material. The result says whether ${level} is reached; it does not set a new estimated level.`);
  } else {
    if (type.skills.includes('listening')) lines.push('Listening questions show a transcript (no lesson audio yet).');
    if (type.skills.includes('speaking') || type.skills.includes('writing')) {
      lines.push('Spoken/written answers are typed and rubric-scored, labelled as such.');
    }
    lines.push(type.affectsPath
      ? 'Your result updates your estimated level and learning path.'
      : 'Practice only — your path does not change.');
  }
  return lines;
}
/** M14: honest description overrides for seeded types whose server
 *  copy promises something the bank is not. */
export function assessmentDescriptionCopy(type: { id: string; description: string }): string {
  if (type.id === 'lesson-quiz') return 'Review questions from the lesson material — a fixed practice set, not your personal recent lessons.';
  if (type.id === 'skill-check') return 'A short check of grammar and vocabulary.';
  const level = levelAssessmentLevel(type.id);
  if (level) return `Check the ${level} course material: score 70/100 or more to reach the ${level} mark.`;
  return type.description;
}

/** H1/M9: the active course follows the in-progress lesson, else the
 *  course at (or nearest below) the estimated level with open
 *  lessons, else the first course with open lessons. */
export interface CourseLike { id: string; levelFrom: string; levelTo?: string; lessonIds: string[] }
export interface LessonLike { id: string; courseId: string; level: string }
export function pickActiveCourse<T extends CourseLike>(
  courses: T[], completedIds: string[], inProgressLessonId: string | null | undefined,
  estimatedLevel: string,
): T | undefined {
  if (!courses.length) return undefined;
  const inProgress = inProgressLessonId
    ? courses.find((c) => c.lessonIds.includes(inProgressLessonId)) : undefined;
  if (inProgress) return inProgress;
  const open = courses.filter((c) => c.lessonIds.some((id) => !completedIds.includes(id)));
  const pool = open.length ? open : courses;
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
    if (!course) return undefined;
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

/** H3: honest practice label when an imported lesson's kind promises
 *  a skill its blocks do not practise. Null when blocks match kind. */
export function lessonKindHonesty(lesson: {
  kind: string; blocks?: { kind: string }[]; transcript?: string; article?: string; vocabularyIds?: string[];
}): { title: string; body: string } | null {
  const kinds = new Set((lesson.blocks ?? []).map((b) => b.kind));
  switch (lesson.kind) {
    case 'listening':
      if (lesson.transcript || kinds.has('audio') || kinds.has('dialogue')) return null;
      return { title: 'Transcript practice', body: 'This listening lesson has no audio yet — you read the text and answer questions. It is reading practice until audio arrives, and your score is labelled that way here.' };
    case 'speaking':
      if (kinds.has('speaking')) return null;
      return { title: 'Speaking topic, typed practice', body: 'This lesson has no speaking block yet — you read and answer questions about the topic. For spoken practice, use a live voice session in AI Tutor.' };
    case 'vocabulary':
      if (kinds.has('vocabulary') || (lesson.vocabularyIds?.length ?? 0) > 0) return null;
      return { title: 'Words in context', body: 'This vocabulary lesson teaches words inside the text and questions; there is no separate word list for it yet. Words at this level are on the course page.' };
    case 'reading':
      if (lesson.article) return null;
      return { title: 'Short reading', body: 'This reading lesson is a short text with questions — there is no full article for it yet.' };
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
  if (words.length < 10) return `Write at least 10 words to submit (${words.length}/10).`;
  const unique = new Set(words).size;
  if (unique < 7) return 'Use more different words — repeated words do not count as a finished piece of writing.';
  if (!/[.!?]/.test(text)) return 'Write full sentences ending with . ! or ? before submitting.';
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
      return 'All A1–C1 courses';
    }
    if (low.trim() === 'all courses' || low.includes('all courses unlocked')) {
      return 'Higher voice, text tutor and writing limits';
    }
    return b;
  });
  const deduped = [...new Set(mapped)];
  if (planId === 'free' && !deduped.some((b) => b.includes('A1–C1'))) deduped.unshift('All A1–C1 courses');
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

/** M11: group a 12-lesson course into its 4 modules of 3 (catalog
 *  order); smaller courses stay one unlabelled group. */
export function lessonModuleGroups<T>(lessons: T[]): { label: string | null; lessons: T[] }[] {
  if (lessons.length < 6) return [{ label: null, lessons }];
  const per = Math.ceil(lessons.length / 4);
  const groups: { label: string | null; lessons: T[] }[] = [];
  for (let i = 0; i < lessons.length; i += per) {
    groups.push({ label: `Module ${groups.length + 1}`, lessons: lessons.slice(i, i + per) });
  }
  return groups;
}

/** L8: step label can never read N > M after a re-import shrinks blocks. */
export function clampedStep(step: number, blockCount: number): number {
  if (blockCount <= 0) return 0;
  return Math.max(0, Math.min(step, blockCount - 1));
}
