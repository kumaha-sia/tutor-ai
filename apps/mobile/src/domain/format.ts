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
  savedAt: number;
}

export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];

export function parseOnboardingDraft(raw: string | null, now = Date.now()): OnboardingDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.savedAt !== 'number' || now - v.savedAt > DRAFT_MAX_AGE_MS) return null;
    const draft: OnboardingDraft = {
      goals: strArray(v.goals),
      experience: typeof v.experience === 'string' ? v.experience : '',
      dailyMinutes: typeof v.dailyMinutes === 'number' && v.dailyMinutes > 0 ? v.dailyMinutes : 10,
      interests: strArray(v.interests),
      notificationsChoice: v.notificationsChoice === 'enabled' || v.notificationsChoice === 'later' ? v.notificationsChoice : null,
      microphoneChoice: v.microphoneChoice === 'allowed' || v.microphoneChoice === 'text-only' ? v.microphoneChoice : null,
      completed: v.completed === true,
      savedAt: v.savedAt,
    };
    const hasAnswers = draft.goals.length > 0 || draft.experience !== '' || draft.interests.length > 0 || draft.completed;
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
  return { trusted: true, xpEarned: opts.historyXp ?? xpEarned, scorePercent };
}
