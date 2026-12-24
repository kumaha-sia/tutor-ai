// Typed API services for the real LERIVO backend (docs/bmad/21).
// The server now returns the full contract shapes (profile with
// emailVerified/verificationRequired/estimatedLevel, full progress,
// full subscription usage, onboarding answers), so the old client-side
// subset normalisation (invented Pre-A1 level, zero progress, duplicated
// voice usage as "tutor minutes", onboarding retry with a subset body)
// is gone: what the server sends is what the UI shows.
import {
  AccessibilityPrefs, AppNotification, AssessmentQuestion, AssessmentResult,
  AssessmentTypeId, Conversation, ConversationSetup, HistoryEntry,
  LearningPrefs, Milestone, NotificationPrefs, OnboardingAnswers,
  PrivacyPrefs, ProgressState, SessionState, SkillKey, SkillProgress,
  SubscriptionState, ThemeMode, UserProfile, VocabularyItem,
} from '../domain/types';
import {
  apiDownloadText, apiList, apiRequest, getAccessTokenExpiresAt,
  hasStoredSession, newIdempotencyKey, refreshSession, setSessionTokens,
  takeLastRefreshedSession,
} from './httpClient';
import { RepositoryError } from './repository';
import { Platform } from 'react-native';
import { deviceLabel } from '../domain/format';

export interface AuthSession {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  user: UserProfile;
  emailVerified: boolean;
  verificationRequired: boolean;
  onboardingCompleted: boolean;
}

export interface PreferencesPayload {
  learning?: Partial<LearningPrefs>;
  accessibility?: Partial<AccessibilityPrefs>;
  notifications?: Partial<NotificationPrefs>;
  privacy?: Partial<PrivacyPrefs>;
  themeMode?: ThemeMode;
}

export interface BootstrapData {
  user: UserProfile;
  emailVerified: boolean;
  verificationRequired: boolean;
  onboarding: OnboardingAnswers;
  progress: ProgressState;
  subscription: SubscriptionState;
  savedVocabularyIds: string[];
  bookmarkedLessonIds: string[];
  notifications: AppNotification[];
  history: HistoryEntry[];
  assessmentResults: AssessmentResult[];
  conversations: Conversation[];
  devices: SessionState['devices'];
  preferences: PreferencesPayload;
  /** Secondary endpoints that failed; core data still loaded. */
  warnings: string[];
}

export interface CompleteLessonResult {
  lessonId: string;
  firstCompletion: boolean;
  passed: boolean;
  xpEarned: number;
  scorePercent?: number;
  answers?: {
    questionId: string; correct: boolean; correctIndex?: number;
    explanation?: string; answered?: boolean;
  }[];
  progress?: { xp: number; streakDays?: number; minutesToday?: number };
}

export interface AssessmentAttemptStart {
  attemptId: string;
  typeId: AssessmentTypeId;
  questions: AssessmentQuestion[];
  timeLimitSeconds?: number | null;
  deadlineAt?: string | null;
}

export interface AssessmentReviewItem {
  question: AssessmentQuestion;
  yourAnswer: string;
  correct: boolean | null;
  correctIndex?: number;
  acceptedAnswers?: string[];
  pairs?: { left: string; right: string }[];
  explanation?: string;
  pointsEarned: number;
}

export interface ConversationEndResult {
  id: string;
  status: string;
  summary: string;
  xpEarned: number;
  learnerTurns: number;
  corrections: number;
  durationMinutes: number;
}

export interface DataExportResult {
  requestId: string;
  status: string;
  downloadToken?: string;
  downloadPath?: string;
  expiresAt?: string;
}

const SKILLS: SkillKey[] = ['speaking', 'listening', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'];

/** Empty progress for the signed-out state only — never shown as data. */
export function emptyProgress(): ProgressState {
  return {
    xp: 0, xpGoal: 0, milestonesEarned: 0, streakDays: 0,
    speakingMinutes: 0, speakingGrowthPercent: 0, weeklySpeakingMinutes: [],
    sessionsThisWeek: 0, wordsLearned: 0, avgScore: 0, minutesToday: 0,
    weeklyMinutes: [], monthlyMinutes: [], completedLessonIds: [],
    inProgressLessonId: null, lessonStep: {},
    skills: SKILLS.map((skill) => ({ skill, score: 0, trend: [], evidence: '', nextStep: '' })),
  };
}

function toProgress(raw: ProgressState & { gems?: number }): ProgressState {
  return {
    ...raw,
    // Server sends both; milestonesEarned is the honest name.
    milestonesEarned: raw.milestonesEarned ?? raw.gems ?? 0,
    skills: (raw.skills ?? []).map((s) => ({ ...s, trend: s.trend ?? [] })),
    lessonStep: raw.lessonStep ?? {},
    completedLessonIds: raw.completedLessonIds ?? [],
  };
}

/** Strip any answer key a payload should not contain (defence in depth). */
export function stripQuestionKey<T extends AssessmentQuestion>(q: T): T {
  const { correctIndex: _ci, acceptedAnswers: _aa, explanation: _ex, pairs, ...rest } = q;
  const out = { ...rest } as T;
  if (pairs && !out.matchingLeft) {
    out.matchingLeft = pairs.map((p) => p.left);
    out.matchingRight = pairs.map((p) => p.right);
  }
  return out;
}

type RawSession = Omit<AuthSession, 'verificationRequired'> & {
  verificationRequired?: boolean;
};

function adoptSession(session: RawSession): AuthSession {
  return {
    ...session,
    emailVerified: session.emailVerified ?? session.user.emailVerified ?? false,
    verificationRequired:
      session.verificationRequired ?? session.user.verificationRequired ?? false,
    onboardingCompleted: session.onboardingCompleted ?? false,
  };
}

async function storeSession(session: RawSession): Promise<AuthSession> {
  await setSessionTokens(session);
  return adoptSession(session);
}

/** Device timezone for onboarding (never a hardcoded zone). */
export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Real device label for the session list (audit S5). */
function thisDevice(): { deviceName: string; platform: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent ?? '' : '';
  return deviceLabel(Platform.OS, ua, String(Platform.Version ?? ''));
}

export const authApi = {
  async register(name: string, email: string, password: string): Promise<AuthSession> {
    const session = await apiRequest<RawSession>('/auth/register', {
      method: 'POST', auth: false, body: { name, email, password, ...thisDevice() },
      idempotencyKey: newIdempotencyKey(),
    });
    return storeSession(session);
  },
  async login(email: string, password: string): Promise<AuthSession> {
    const session = await apiRequest<RawSession>('/auth/login', {
      method: 'POST', auth: false,
      body: { email, password, ...thisDevice() },
    });
    return storeSession(session);
  },
  /** Restore a persisted session via refresh-token rotation. */
  async restore(): Promise<AuthSession | null> {
    if (!(await hasStoredSession())) return null;
    const ok = await refreshSession();
    if (!ok) return null;
    const session = takeLastRefreshedSession() as unknown as RawSession | null;
    if (!session) return null;
    return adoptSession(session);
  },
  async logout(): Promise<void> {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      await setSessionTokens(null);
    }
  },
  async verifyEmail(code: string): Promise<{ emailVerified: boolean }> {
    return apiRequest('/auth/verify-email', { method: 'POST', body: { code } });
  },
  async resendVerification(): Promise<void> {
    await apiRequest('/auth/verify-email/resend', { method: 'POST', body: {} });
  },
  async forgotPassword(email: string): Promise<void> {
    await apiRequest('/auth/forgot-password', { method: 'POST', auth: false, body: { email } });
  },
  /** Reset needs email + 6-digit code (doc 21 §5.1). */
  async resetPassword(email: string, code: string, newPassword: string): Promise<void> {
    await apiRequest('/auth/reset-password', {
      method: 'POST', auth: false, body: { email, code, newPassword },
    });
    await setSessionTokens(null);
  },
  async sessions(): Promise<SessionState['devices']> {
    const result = await apiRequest<{ items?: SessionState['devices'] }>('/auth/sessions');
    return result.items ?? [];
  },
  async revokeSession(id: string): Promise<void> {
    await apiRequest(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await apiRequest('/auth/change-password', {
      method: 'POST', body: { currentPassword, newPassword },
    });
  },
  async reauth(password: string): Promise<{ reauthToken: string; expiresAt: string }> {
    return apiRequest('/auth/reauth', { method: 'POST', body: { password } });
  },
  accessTokenExpiresAt: getAccessTokenExpiresAt,
};

export const userApi = {
  async me(): Promise<{ user: UserProfile; emailVerified: boolean; verificationRequired: boolean }> {
    const raw = await apiRequest<UserProfile>('/me');
    return {
      user: raw,
      emailVerified: raw.emailVerified ?? false,
      verificationRequired: raw.verificationRequired ?? false,
    };
  },
  async updateProfile(patch: { name?: string; locale?: string }): Promise<UserProfile> {
    return apiRequest<UserProfile>('/me', { method: 'PATCH', body: patch });
  },
  async onboarding(): Promise<OnboardingAnswers> {
    return apiRequest<OnboardingAnswers>('/me/onboarding');
  },
  async submitOnboarding(answers: OnboardingAnswers): Promise<OnboardingAnswers> {
    // Full contract shape is stored by the server now (doc 21); the
    // device timezone rides along so reminders/progress use local days.
    return apiRequest<OnboardingAnswers>('/me/onboarding', {
      method: 'PUT',
      body: { ...answers, timezone: deviceTimezone() },
      idempotencyKey: newIdempotencyKey(),
    });
  },
  async preferences(): Promise<PreferencesPayload> {
    return (await apiRequest<PreferencesPayload>('/me/preferences')) ?? {};
  },
  async patchPreferences(patch: PreferencesPayload): Promise<void> {
    await apiRequest('/me/preferences', { method: 'PATCH', body: patch });
  },
  async progress(): Promise<ProgressState> {
    return toProgress(await apiRequest<ProgressState & { gems?: number }>('/me/progress'));
  },
  async subscription(): Promise<SubscriptionState> {
    return apiRequest<SubscriptionState>('/me/subscription');
  },
  async cancelSubscription(reason?: string): Promise<{
    status: string; accessUntil?: string | null; manageUrl?: string | null;
  }> {
    return apiRequest('/me/subscription/cancel', {
      method: 'POST', body: { reason: reason ?? '' }, idempotencyKey: newIdempotencyKey(),
    });
  },
  async uncancelSubscription(): Promise<{ status: string; accessUntil?: string | null }> {
    return apiRequest('/me/subscription/uncancel', {
      method: 'POST', body: {}, idempotencyKey: newIdempotencyKey(),
    });
  },
  async recordConsent(kind: string, granted: boolean, policyVersion = '1'): Promise<void> {
    await apiRequest('/me/consents', {
      method: 'POST', body: { kind, granted, policyVersion },
    });
  },
  async milestones(): Promise<Milestone[]> {
    return apiList<Milestone>('/me/milestones');
  },
  async skillDetail(skill: string): Promise<SkillProgress> {
    const raw = await apiRequest<SkillProgress>(`/me/skills/${encodeURIComponent(skill)}`);
    return { ...raw, trend: raw.trend ?? [] };
  },
  async bookmarks(): Promise<string[]> {
    const raw = await apiRequest<{ lessonIds?: string[]; items?: { lessonId: string }[] }>('/me/bookmarks?limit=100');
    return raw.lessonIds ?? (raw.items ?? []).map((i) => i.lessonId);
  },
  async writingDraft(lessonId: string): Promise<string> {
    const raw = await apiRequest<{ text?: string }>(
      `/me/writing-drafts/${encodeURIComponent(lessonId)}`,
    );
    return raw.text ?? '';
  },
  async requestDataExport(password: string): Promise<DataExportResult> {
    return apiRequest<DataExportResult>('/me/data-export', {
      method: 'POST', body: { password },
    });
  },
  async dataExportStatus(requestId: string): Promise<{ status: string; downloaded?: boolean; expiresAt?: string }> {
    return apiRequest(`/me/data-export/${encodeURIComponent(requestId)}`);
  },
  /** One-time download of the export bundle JSON (token from POST). */
  async downloadDataExport(result: DataExportResult): Promise<string> {
    if (!result.downloadToken) {
      throw new RepositoryError('SERVICE_UNAVAILABLE', 'The export is not ready to download yet.');
    }
    const path = (result.downloadPath ?? `/v1/me/data-export/${result.requestId}/download`)
      .replace(/^\/v1/, '');
    return apiDownloadText(`${path}?token=${encodeURIComponent(result.downloadToken)}`);
  },
  async deleteAccount(password: string): Promise<void> {
    await apiRequest('/me', { method: 'DELETE', body: { password, confirm: true } });
    await setSessionTokens(null);
  },
  async sendSupportMessage(message: string): Promise<{ id: string; status: string }> {
    return apiRequest('/support/messages', { method: 'POST', body: { message } });
  },
};

/**
 * Bootstrap the signed-in user's state from the API. Core slices
 * (profile/onboarding/progress/entitlement) must succeed or the whole
 * bootstrap fails honestly; secondary slices degrade to empty with a
 * recorded warning instead of seed data. Bookmarks now load from
 * GET /me/bookmarks, so they survive restarts.
 */
export async function fetchBootstrap(): Promise<BootstrapData> {
  const [me, onboarding, progress, subscription] = await Promise.all([
    userApi.me(),
    userApi.onboarding(),
    userApi.progress(),
    userApi.subscription(),
  ]);
  const warnings: string[] = [];
  const secondary = async <T>(label: string, load: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await load(); } catch (e) {
      warnings.push(`${label}: ${e instanceof Error ? e.message : 'failed to load'}`);
      return fallback;
    }
  };
  const [
    preferences, saved, bookmarkedLessonIds, notifications, history,
    results, conversations, devices,
  ] = await Promise.all([
    secondary<PreferencesPayload>('preferences', () => userApi.preferences(), {}),
    secondary<VocabularyItem[]>('saved vocabulary', () => apiList('/me/saved-vocabulary'), []),
    secondary<string[]>('bookmarks', () => userApi.bookmarks(), []),
    secondary<AppNotification[]>('notifications', () => apiList('/me/notifications'), []),
    secondary<HistoryEntry[]>('history', () => apiList('/me/history'), []),
    secondary<AssessmentResult[]>('assessment results', () => apiList('/assessments/results'), []),
    secondary<Conversation[]>('conversations', () => apiList('/conversations'), []),
    secondary<SessionState['devices']>('devices', () => authApi.sessions(), []),
  ]);
  return {
    user: me.user,
    emailVerified: me.emailVerified,
    verificationRequired: me.verificationRequired,
    onboarding,
    progress,
    subscription,
    savedVocabularyIds: saved.map((v) => v.id),
    bookmarkedLessonIds,
    notifications,
    history,
    assessmentResults: results,
    conversations,
    devices,
    preferences,
    warnings,
  };
}

export const lessonApi = {
  async start(lessonId: string): Promise<{ lessonId: string; step?: number; state?: string }> {
    return apiRequest(`/me/lessons/${encodeURIComponent(lessonId)}/start`, {
      method: 'POST', body: {}, idempotencyKey: newIdempotencyKey(),
    });
  },
  async saveStep(lessonId: string, step: number): Promise<void> {
    await apiRequest(`/me/lessons/${encodeURIComponent(lessonId)}/step`, {
      method: 'PUT', body: { step },
    });
  },
  async complete(
    lessonId: string,
    answers: { questionId: string; value: string }[],
    durationSeconds: number,
  ): Promise<CompleteLessonResult> {
    return apiRequest(`/me/lessons/${encodeURIComponent(lessonId)}/complete`, {
      method: 'POST',
      body: { answers, durationSeconds },
      idempotencyKey: newIdempotencyKey(),
    });
  },
  async setSavedVocabulary(id: string, saved: boolean): Promise<void> {
    await apiRequest(`/me/saved-vocabulary/${encodeURIComponent(id)}`, {
      method: saved ? 'PUT' : 'DELETE', body: saved ? {} : undefined,
    });
  },
  async setBookmark(lessonId: string, bookmarked: boolean): Promise<void> {
    await apiRequest(`/me/bookmarks/${encodeURIComponent(lessonId)}`, {
      method: bookmarked ? 'PUT' : 'DELETE', body: bookmarked ? {} : undefined,
    });
  },
  async saveWritingDraft(lessonId: string, text: string): Promise<void> {
    await apiRequest(`/me/writing-drafts/${encodeURIComponent(lessonId)}`, {
      method: 'PUT', body: { text },
    });
  },
  async reportContent(targetId: string, reason = 'Reported from the app'): Promise<void> {
    await apiRequest('/reports', {
      method: 'POST',
      body: { targetType: 'content', targetId, reason },
      idempotencyKey: newIdempotencyKey(),
    });
  },
  async markNotificationRead(id: string): Promise<void> {
    await apiRequest(`/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', body: {} });
  },
  async markAllNotificationsRead(): Promise<void> {
    await apiRequest('/me/notifications/read-all', { method: 'POST', body: {} });
  },
};

/** Text tutor conversations (server-owned; XP only from /end). */
export const conversationApi = {
  async create(setup: ConversationSetup): Promise<Conversation> {
    return apiRequest<Conversation>('/conversations', {
      method: 'POST', body: { setup }, idempotencyKey: newIdempotencyKey(),
    });
  },
  async get(id: string): Promise<Conversation> {
    return apiRequest<Conversation>(`/conversations/${encodeURIComponent(id)}`);
  },
  async sendMessage(
    id: string, text: string, regenerate = false,
  ): Promise<{
    learnerMessage?: { id: string; text: string; at: string };
    tutorReply: { text: string; correction?: string; explanation?: string };
  }> {
    return apiRequest(`/conversations/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: regenerate ? { text, regenerate: true } : { text },
      idempotencyKey: newIdempotencyKey(),
    });
  },
  async end(id: string): Promise<ConversationEndResult> {
    return apiRequest(`/conversations/${encodeURIComponent(id)}/end`, {
      method: 'POST', body: {}, idempotencyKey: newIdempotencyKey(),
    });
  },
};

export const assessmentApi = {
  async startAttempt(typeId: AssessmentTypeId): Promise<AssessmentAttemptStart> {
    const raw = await apiRequest<AssessmentAttemptStart>('/assessments/attempts', {
      method: 'POST', body: { typeId }, idempotencyKey: newIdempotencyKey(),
    });
    return { ...raw, questions: (raw.questions ?? []).map((q) => stripQuestionKey(q)) };
  },
  async saveAnswer(attemptId: string, questionId: string, value: string): Promise<void> {
    await apiRequest(
      `/assessments/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(questionId)}`,
      { method: 'PUT', body: { value } },
    );
  },
  async submitAttempt(attemptId: string): Promise<AssessmentResult> {
    return apiRequest(`/assessments/attempts/${encodeURIComponent(attemptId)}/submit`, {
      method: 'POST', body: {}, idempotencyKey: newIdempotencyKey(),
    });
  },
  async abandonAttempt(attemptId: string): Promise<void> {
    await apiRequest(`/assessments/attempts/${encodeURIComponent(attemptId)}/abandon`, {
      method: 'POST', body: {},
    });
  },
  async result(resultId: string): Promise<AssessmentResult> {
    return apiRequest(`/assessments/results/${encodeURIComponent(resultId)}`);
  },
  async review(resultId: string): Promise<AssessmentReviewItem[]> {
    const raw = await apiRequest<{ items?: AssessmentReviewItem[] } | AssessmentReviewItem[]>(
      `/assessments/results/${encodeURIComponent(resultId)}/review`,
    );
    return Array.isArray(raw) ? raw : raw.items ?? [];
  },
};

export { errorMessage, fieldErrors, isConsentRequired } from './errorCopy';

