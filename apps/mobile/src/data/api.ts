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
  VoiceQuotaKind,
} from '../domain/types';
import {
  apiDownloadText, apiList, apiRequest, getAccessTokenExpiresAt,
  hasStoredSession, newIdempotencyKey, refreshSession, setSessionTokens,
  takeLastRefreshedSession,
} from './httpClient';
import { RepositoryError } from './repository';
import { AdaptiveState, ReviewGrade, VocabularyReviewResult } from '../domain/adaptive';
import { CheckoutOrder } from '../domain/checkout';
import {
  parsePushDeviceId, parsePushServerStatus,
  PushRegistrationPayload, PushServerStatus,
} from './pushCore';
import { AnalyticsEvent } from './analyticsCore';
import { registrationAttribution } from './attribution';

export type { CheckoutOrder } from '../domain/checkout';
import { Platform } from 'react-native';
import { deviceLabel, historyEntryView, normalizeStreakFreeze, normalizeSubscription } from '../domain/format';

export { normalizeStreakFreeze, normalizeSubscription } from '../domain/format';
import { t } from '../i18n/strings';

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
  /** Adaptive engine state (doc 52); null when it failed to load —
   *  the UI then says so honestly instead of inventing mastery. */
  adaptive: AdaptiveState | null;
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
  /** Q34-S1: answers already saved on the server for this attempt
   *  (displayed option indexes), restored cross-context. */
  answers?: Record<string, string>;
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
  sizeBytes?: number;
  contents?: string[];
}

/** Deterministic idempotency key for one user intent (QA29 S11):
 *  retries of the same support message/report reuse the key. */
function stableIdempotencyKey(intent: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < intent.length; i += 1) {
    h1 = Math.imul(h1 ^ intent.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + intent.charCodeAt(i), 31) >>> 0;
  }
  return `intent-${h1.toString(36)}-${h2.toString(36)}-${intent.length}`;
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
    streakFreeze: normalizeStreakFreeze(raw.streakFreeze),
    skills: (raw.skills ?? []).map((s) => ({ ...s, trend: s.trend ?? [] })),
    lessonStep: raw.lessonStep ?? {},
    completedLessonIds: raw.completedLessonIds ?? [],
  };
}

export interface LegalDocument {
  doc: 'terms' | 'privacy';
  version?: string;
  title?: string;
  body: string;
  updatedAt?: string;
}

/** Public legal documents (GET /v1/legal/{doc}, no auth): readable
 *  before sign-up from CreateAccount, draft banner included. */
export const legalApi = {
  async get(doc: 'terms' | 'privacy'): Promise<LegalDocument> {
    const raw = await apiRequest<LegalDocument>(`/legal/${doc}`, { auth: false });
    return { ...raw, doc };
  },
};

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
  async register(name: string, email: string, password: string, dateOfBirth: string): Promise<AuthSession> {
    // Atribusi UTM first-touch dari landing (doc 84); undefined di
    // native / tanpa kampanye — field tidak dikirim sama sekali.
    const attribution = registrationAttribution();
    const session = await apiRequest<RawSession>('/auth/register', {
      method: 'POST', auth: false,
      body: { name, email, password, dateOfBirth, ...thisDevice(), ...(attribution ? { attribution } : {}) },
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
  /** QA29 S12: sign out everywhere else in one action. */
  async revokeAllSessions(): Promise<{ revoked: number }> {
    return apiRequest('/auth/sessions', { method: 'DELETE' });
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
    return normalizeSubscription(
      await apiRequest<SubscriptionState>('/me/subscription'),
    );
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
  /**
   * Create a real gateway checkout (Midtrans hosted page: QRIS,
   * e-wallet, virtual account, card). 201 returns the order with
   * checkoutUrl to open via Linking; when the operator has not
   * configured the gateway the API answers 503
   * PAYMENT_NOT_CONFIGURED and nothing is charged. The caller owns
   * the Idempotency-Key so a retry of the same tap reuses it.
   * Premium activates only from the server's verified webhook —
   * never from this response alone.
   */
  async createCheckout(planId: string, idempotencyKey: string): Promise<CheckoutOrder> {
    return apiRequest<CheckoutOrder>('/me/subscription/checkout', {
      method: 'POST', body: { planId }, idempotencyKey,
    });
  },
  /** Poll one checkout order's server-side status after payment. */
  async checkoutOrder(orderId: string): Promise<CheckoutOrder> {
    return apiRequest<CheckoutOrder>(
      `/me/subscription/orders/${encodeURIComponent(orderId)}`,
    );
  },
  async recordConsent(kind: string, granted: boolean, policyVersion?: string): Promise<void> {
    // QA32 S1: omit policyVersion unless the caller read the current
    // policy text from the server — the server stamps its current
    // version; a made-up client default ('1') only produced 422s.
    await apiRequest('/me/consents', {
      method: 'POST',
      body: policyVersion ? { kind, granted, policyVersion } : { kind, granted },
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
    try {
      const raw = await apiRequest<{ text?: string }>(
        `/me/writing-drafts/${encodeURIComponent(lessonId)}`,
      );
      return raw.text ?? '';
    } catch (e) {
      // QA29 T6: no draft yet is an empty draft, not an error banner.
      if (e instanceof RepositoryError && (e.code === 'NOT_FOUND' || e.status === 404)) return '';
      throw e;
    }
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
      throw new RepositoryError('SERVICE_UNAVAILABLE', t('errExportNotReady'));
    }
    const path = (result.downloadPath ?? `/v1/me/data-export/${result.requestId}/download`)
      .replace(/^\/v1/, '');
    return apiDownloadText(`${path}?token=${encodeURIComponent(result.downloadToken)}`);
  },
  async deleteAccount(password: string): Promise<void> {
    await apiRequest('/me', { method: 'DELETE', body: { password, confirm: true } });
    await setSessionTokens(null);
  },
  /**
   * Push devices (docs/bmad/63): register/refresh this device's Expo
   * token. Idempotent server-side; the token itself is never returned.
   * Resolves to the device id when the response carries one.
   */
  async registerPushDevice(payload: PushRegistrationPayload): Promise<string | null> {
    const raw = await apiRequest<unknown>('/me/push-devices', {
      method: 'PUT', body: payload,
    });
    return parsePushDeviceId(raw);
  },
  /** Revoke one push device (logout / opt-out). */
  async deletePushDevice(deviceId: string): Promise<void> {
    await apiRequest(`/me/push-devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
    });
  },
  /** Server push configuration + this account's devices (no tokens). */
  async pushStatus(): Promise<PushServerStatus> {
    const raw = await apiRequest<unknown>('/me/push-status');
    const parsed = parsePushServerStatus(raw);
    if (!parsed) {
      throw new RepositoryError('SERVICE_UNAVAILABLE', t('pushStatusError'));
    }
    return parsed;
  },
  /**
   * Product analytics batch (docs/bmad/63). Consent-gated on the
   * server as well as the client; callers treat failure as droppable.
   */
  async sendAnalyticsEvents(events: AnalyticsEvent[]): Promise<void> {
    await apiRequest('/analytics/events', {
      method: 'POST', body: { events },
    });
  },
  async sendSupportMessage(message: string): Promise<{ id: string; status: string }> {
    // QA29 S11: stable key per message text — a retry/double-tap
    // replays instead of stacking duplicate support rows.
    return apiRequest('/support/messages', {
      method: 'POST', body: { message },
      idempotencyKey: stableIdempotencyKey(`support:${message}`),
    });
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
    results, conversations, devices, adaptive,
  ] = await Promise.all([
    secondary<PreferencesPayload>('preferences', () => userApi.preferences(), {}),
    secondary<VocabularyItem[]>('saved vocabulary', () => apiList('/me/saved-vocabulary'), []),
    secondary<string[]>('bookmarks', () => userApi.bookmarks(), []),
    secondary<AppNotification[]>('notifications', () => apiList('/me/notifications'), []),
    secondary<HistoryEntry[]>('history', async () =>
      (await apiList<Parameters<typeof historyEntryView>[0]>('/me/history'))
        .map((h) => historyEntryView(h) as HistoryEntry), []),
    secondary<AssessmentResult[]>('assessment results', () => apiList('/assessments/results'), []),
    secondary<Conversation[]>('conversations', () => apiList('/conversations'), []),
    secondary<SessionState['devices']>('devices', () => authApi.sessions(), []),
    secondary<AdaptiveState | null>('adaptive', () => adaptiveApi.get(), null),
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
    adaptive,
    warnings,
  };
}

export const lessonApi = {
  async start(lessonId: string): Promise<{
    lessonId: string; step?: number; state?: string;
    answers?: Record<string, string>;
  }> {
    return apiRequest(`/me/lessons/${encodeURIComponent(lessonId)}/start`, {
      method: 'POST', body: {}, idempotencyKey: newIdempotencyKey(),
    });
  },
  /** Q34-S1: autosave one lesson answer server-side so it survives
   *  a fresh browser/device, not only the local draft. */
  async saveAnswer(lessonId: string, questionId: string, value: string): Promise<void> {
    await apiRequest(
      `/me/lessons/${encodeURIComponent(lessonId)}/answers/${encodeURIComponent(questionId)}`,
      { method: 'PUT', body: { value } },
    );
  },
  /** Q34-S1: discard the server draft (fresh retry after a scored
   *  attempt) so revealed answers are never restored as a draft. */
  async clearAnswers(lessonId: string): Promise<void> {
    await apiRequest(`/me/lessons/${encodeURIComponent(lessonId)}/answers`, {
      method: 'DELETE',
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
      // QA29 S11: same report intent = same key (retry-safe).
      idempotencyKey: stableIdempotencyKey(`report:${targetId}:${reason}`),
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
    tutorReply: { id: string; text: string; correction?: string; explanation?: string; at: string };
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


/** Adaptive engine (doc 52): server-computed mastery, next-lesson
 *  recommendations with localized reasons, and the SRS review deck. */
export const adaptiveApi = {
  async get(limit = 50): Promise<AdaptiveState> {
    return apiRequest<AdaptiveState>(`/me/adaptive?limit=${limit}`);
  },
  /** Grade one due word. The caller owns the Idempotency-Key so a
   *  retry of the same tap replays instead of shifting the schedule
   *  twice (doc 52). */
  async reviewVocabulary(
    id: string, grade: ReviewGrade, idempotencyKey: string,
  ): Promise<VocabularyReviewResult> {
    return apiRequest<VocabularyReviewResult>(
      `/me/vocabulary-reviews/${encodeURIComponent(id)}`,
      { method: 'POST', body: { grade }, idempotencyKey },
    );
  },
};
