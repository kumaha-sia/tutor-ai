// Typed API services for auth, user bootstrap, onboarding, lesson
// completion, and server-scored assessment attempts.
// Contract: docs/bmad/04-api-contract.md (canonical endpoint names).
import {
  AccessibilityPrefs, AppNotification, AssessmentQuestion, AssessmentResult,
  AssessmentTypeId, Conversation, HistoryEntry, LearningPrefs,
  NotificationPrefs, OnboardingAnswers, PrivacyPrefs, ProgressState,
  SessionState, SkillKey, SubscriptionState, ThemeMode, UserProfile,
  VocabularyItem,
} from '../domain/types';
import {
  apiList, apiRequest, getAccessTokenExpiresAt, hasStoredSession,
  newIdempotencyKey, refreshSession, setSessionTokens, takeLastRefreshedSession,
} from './httpClient';
import { RepositoryError } from './repository';

export interface AuthSession {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  user: UserProfile;
  emailVerified: boolean;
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
  onboarding: OnboardingAnswers;
  progress: ProgressState;
  subscription: SubscriptionState;
  savedVocabularyIds: string[];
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
  xpEarned: number;
  scorePercent?: number;
  answers?: { questionId: string; correct: boolean; correctIndex?: number; explanation?: string }[];
  progress?: { xp: number; streakDays: number; minutesToday: number };
}

export interface AssessmentAttemptStart {
  attemptId: string;
  typeId: AssessmentTypeId;
  questions: AssessmentQuestion[];
  timeLimitSeconds?: number | null;
}

export interface AssessmentReviewItem {
  question: AssessmentQuestion;
  yourAnswer: string;
  correct: boolean | null;
  correctIndex?: number;
  acceptedAnswers?: string[];
  explanation?: string;
  pointsEarned: number;
}

const initialsOf = (name: string) =>
  name.split(' ').map((w) => w[0]).filter(Boolean).join('').slice(0, 2).toUpperCase();

export function normaliseUser(user: Partial<UserProfile> & { email: string }): UserProfile {
  const name = user.name ?? '';
  return {
    id: user.id ?? '',
    name,
    email: user.email,
    avatarInitials: user.avatarInitials || initialsOf(name) || '—',
    locale: user.locale ?? 'id-ID',
    estimatedLevel: user.estimatedLevel ?? 'Pre-A1',
    joinedAt: user.joinedAt ?? '',
  };
}

const SKILLS: SkillKey[] = ['speaking', 'listening', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'];

/** Fill any progress fields the server omitted with honest zeros. */
export function normaliseProgress(
  raw: (Partial<ProgressState> & {
    lessons?: { lessonId: string; state?: string }[];
  }) | null | undefined,
): ProgressState {
  const p = raw ?? {};
  // Subset-backend tolerance: progress.lessons[{lessonId,state}]
  // instead of completedLessonIds (contract 04 remains primary).
  const subsetCompleted = (p.lessons ?? [])
    .filter((l) => l.state === 'selesai' || l.state === 'completed')
    .map((l) => l.lessonId);
  const skills = SKILLS.map((skill) => {
    const found = (p.skills ?? []).find((s) => s.skill === skill);
    return found ?? { skill, score: 0, trend: [], evidence: '', nextStep: '' };
  });
  return {
    xp: p.xp ?? 0,
    xpGoal: p.xpGoal ?? 0,
    gems: p.gems ?? 0,
    streakDays: p.streakDays ?? 0,
    speakingMinutes: p.speakingMinutes ?? 0,
    speakingGrowthPercent: p.speakingGrowthPercent ?? 0,
    weeklySpeakingMinutes: p.weeklySpeakingMinutes ?? [],
    sessionsThisWeek: p.sessionsThisWeek ?? 0,
    wordsLearned: p.wordsLearned ?? 0,
    avgScore: p.avgScore ?? 0,
    minutesToday: p.minutesToday ?? 0,
    weeklyMinutes: p.weeklyMinutes ?? [],
    monthlyMinutes: p.monthlyMinutes ?? [],
    completedLessonIds: p.completedLessonIds ?? subsetCompleted,
    inProgressLessonId: p.inProgressLessonId ?? null,
    lessonStep: p.lessonStep ?? {},
    skills,
  };
}

export function normaliseSubscription(
  raw: (Partial<SubscriptionState> & {
    quota?: { grantedSeconds?: number; limitSeconds?: number; settledSeconds?: number; availableSeconds?: number };
    source?: string; periodEnd?: string; resetDate?: string;
  }) | null | undefined,
): SubscriptionState {
  const s = raw ?? {};
  // Subset-backend tolerance: quota in voice seconds, source/periodEnd
  // instead of billingSource/renewalDate (contract 04 remains primary).
  const quotaLimitMin = s.quota ? Math.ceil((s.quota.limitSeconds ?? s.quota.grantedSeconds ?? 0) / 60) : 0;
  const quotaUsedMin = s.quota ? Math.ceil((s.quota.settledSeconds ?? 0) / 60) : 0;
  return {
    planId: s.planId ?? 'free',
    status: s.status ?? 'free',
    renewalDate: s.renewalDate ?? (s.periodEnd ? s.periodEnd.slice(0, 10) : null),
    billingSource: s.billingSource ?? s.source ?? '',
    usage: {
      tutorMinutesUsed: s.usage?.tutorMinutesUsed ?? quotaUsedMin,
      tutorMinutesLimit: s.usage?.tutorMinutesLimit ?? quotaLimitMin,
      voiceMinutesUsed: s.usage?.voiceMinutesUsed ?? quotaUsedMin,
      voiceMinutesLimit: s.usage?.voiceMinutesLimit ?? quotaLimitMin,
      assessmentsUsed: s.usage?.assessmentsUsed ?? 0,
      assessmentsLimit: s.usage?.assessmentsLimit ?? 0,
      resetDate: s.usage?.resetDate ?? s.resetDate ?? '',
    },
    invoices: s.invoices ?? [],
  };
}

const emptyOnboarding = (): OnboardingAnswers => ({
  goals: [], experience: '', dailyMinutes: 10, interests: [],
  notificationsChoice: null, microphoneChoice: null, completed: false,
});

function normaliseOnboarding(
  raw: (Partial<OnboardingAnswers> & {
    onboardingStatus?: string;
    profile?: { goal?: string; selfLevel?: string; dailyTargetMinutes?: number; onboardingStatus?: string };
  }) | null | undefined,
): OnboardingAnswers {
  const base: OnboardingAnswers = {
    goals: raw?.goals ?? [],
    experience: raw?.experience ?? '',
    dailyMinutes: raw?.dailyMinutes ?? 10,
    interests: raw?.interests ?? [],
    notificationsChoice: raw?.notificationsChoice ?? null,
    microphoneChoice: raw?.microphoneChoice ?? null,
    completed: raw?.completed ?? false,
  };
  // Subset-backend tolerance: profile{goal,selfLevel,dailyTargetMinutes}
  // + onboardingStatus instead of the contract 04 answer shape.
  const profile = raw?.profile;
  if (profile) {
    if (!base.goals.length && profile.goal) base.goals = [profile.goal];
    if (!base.experience && profile.selfLevel) base.experience = profile.selfLevel;
    if (profile.dailyTargetMinutes) base.dailyMinutes = profile.dailyTargetMinutes;
  }
  const status = raw?.onboardingStatus ?? profile?.onboardingStatus;
  if (status === 'selesai' || status === 'completed') base.completed = true;
  return base;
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

async function adoptSession(session: AuthSession): Promise<AuthSession> {
  await setSessionTokens(session);
  return {
    ...session,
    // Absent (subset backend without email verification) is not the
    // same as explicitly unverified.
    emailVerified: session.emailVerified ?? true,
    onboardingCompleted: session.onboardingCompleted ?? false,
    user: normaliseUser(session.user),
  };
}

export const authApi = {
  async register(name: string, email: string, password: string): Promise<AuthSession> {
    const session = await apiRequest<AuthSession>('/auth/register', {
      method: 'POST', auth: false, body: { name, email, password },
      idempotencyKey: newIdempotencyKey(),
    });
    return adoptSession(session);
  },
  async login(email: string, password: string): Promise<AuthSession> {
    const session = await apiRequest<AuthSession>('/auth/login', {
      method: 'POST', auth: false,
      body: { email, password, deviceName: 'LERIVO mobile', platform: 'mobile' },
    });
    return adoptSession(session);
  },
  /** Restore a persisted session via refresh-token rotation. */
  async restore(): Promise<AuthSession | null> {
    if (!(await hasStoredSession())) return null;
    const ok = await refreshSession();
    if (!ok) return null;
    const session = takeLastRefreshedSession() as unknown as AuthSession | null;
    if (!session) return null;
    return {
      ...session,
      emailVerified: session.emailVerified ?? true,
      onboardingCompleted: session.onboardingCompleted ?? false,
      user: normaliseUser(session.user),
    };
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
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await apiRequest('/auth/reset-password', {
      method: 'POST', auth: false, body: { token, newPassword },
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
  accessTokenExpiresAt: getAccessTokenExpiresAt,
};

export const userApi = {
  async me(): Promise<{ user: UserProfile; emailVerified: boolean }> {
    const raw = await apiRequest<UserProfile & { emailVerified?: boolean }>('/me');
    return { user: normaliseUser(raw), emailVerified: raw.emailVerified ?? true };
  },
  async updateProfile(patch: { name?: string; locale?: string }): Promise<UserProfile> {
    const raw = await apiRequest<UserProfile>('/me', { method: 'PATCH', body: patch });
    return normaliseUser(raw);
  },
  async onboarding(): Promise<OnboardingAnswers> {
    return normaliseOnboarding(await apiRequest<Partial<OnboardingAnswers>>('/me/onboarding'));
  },
  async submitOnboarding(answers: OnboardingAnswers): Promise<OnboardingAnswers> {
    try {
      const raw = await apiRequest<Partial<OnboardingAnswers>>('/me/onboarding', {
        method: 'PUT', body: answers, idempotencyKey: newIdempotencyKey(),
      });
      return normaliseOnboarding(raw ?? answers);
    } catch (e) {
      // Subset backend rejects unknown contract fields; retry with its
      // profile shape so onboarding still lands on the server.
      if (!(e instanceof RepositoryError) || e.code !== 'VALIDATION_ERROR') throw e;
      const levelByExperience: Record<string, string> = {
        beginner: 'A1', elementary: 'A2', intermediate: 'B1',
        upper: 'B2', advanced: 'C1', unsure: 'A1',
      };
      await apiRequest('/me/onboarding', {
        method: 'PUT',
        body: {
          goal: answers.goals[0] ?? 'daily',
          selfLevel: levelByExperience[answers.experience] ?? 'A1',
          dailyTargetMinutes: answers.dailyMinutes,
          timezone: 'Asia/Jakarta',
          uiLanguage: 'id',
          completed: answers.completed,
        },
      });
      return answers;
    }
  },
  async preferences(): Promise<PreferencesPayload> {
    return (await apiRequest<PreferencesPayload>('/me/preferences')) ?? {};
  },
  async patchPreferences(patch: PreferencesPayload): Promise<void> {
    await apiRequest('/me/preferences', { method: 'PATCH', body: patch });
  },
  async progress(): Promise<ProgressState> {
    return normaliseProgress(await apiRequest<Partial<ProgressState>>('/me/progress'));
  },
  async subscription(): Promise<SubscriptionState> {
    return normaliseSubscription(await apiRequest<Partial<SubscriptionState>>('/me/subscription'));
  },
  async cancelSubscription(): Promise<{ manageUrl?: string }> {
    return (await apiRequest<{ manageUrl?: string }>('/me/subscription/cancel', {
      method: 'POST', body: {}, idempotencyKey: newIdempotencyKey(),
    })) ?? {};
  },
  async recordConsent(kind: string, granted: boolean): Promise<void> {
    await apiRequest('/me/consents', {
      method: 'POST', body: { kind, granted, policyVersion: '1' },
    });
  },
  async requestDataExport(): Promise<{ requestId?: string; status?: string }> {
    return (await apiRequest('/me/data-export', { method: 'POST', body: {} })) ?? {};
  },
  async deleteAccount(password: string): Promise<void> {
    await apiRequest('/me', { method: 'DELETE', body: { password, confirm: true } });
    await setSessionTokens(null);
  },
};

/**
 * Bootstrap the signed-in user's state from the API. Core slices
 * (profile/onboarding/progress/entitlement/preferences) must succeed or
 * the whole bootstrap fails honestly; secondary slices degrade to empty
 * with a recorded warning instead of seed data.
 * Note: contract 04 has no GET for bookmarked lesson ids, so bookmarks
 * start empty each session until the contract adds one (gap).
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
  const [preferences, saved, notifications, history, results, conversations, devices] = await Promise.all([
    secondary<PreferencesPayload>('preferences', () => userApi.preferences(), {}),
    secondary<VocabularyItem[]>('saved vocabulary', () => apiList('/me/saved-vocabulary'), []),
    secondary<AppNotification[]>('notifications', () => apiList('/me/notifications'), []),
    secondary<HistoryEntry[]>('history', () => apiList('/me/history'), []),
    secondary<AssessmentResult[]>('assessment results', () => apiList('/assessments/results'), []),
    secondary<Conversation[]>('conversations', () => apiList('/conversations'), []),
    secondary<SessionState['devices']>('devices', () => authApi.sessions(), []),
  ]);
  return {
    user: me.user,
    emailVerified: me.emailVerified,
    onboarding,
    progress,
    subscription,
    savedVocabularyIds: saved.map((v) => v.id),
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
  async start(lessonId: string): Promise<{ lessonId: string; step?: number }> {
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
    try {
      return await apiRequest(`/me/lessons/${encodeURIComponent(lessonId)}/complete`, {
        method: 'POST',
        body: { answers, durationSeconds },
        idempotencyKey: newIdempotencyKey(),
      });
    } catch (e) {
      if (!(e instanceof RepositoryError) || e.status !== 404) throw e;
      // Subset backend: completion is a lesson attempt scored server-side
      // (POST /lessons/{id}/attempts -> POST /attempts/{id}/submit).
      const attempt = await apiRequest<{ attemptId: string }>(
        `/lessons/${encodeURIComponent(lessonId)}/attempts`,
        { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() },
      );
      const submitted = await apiRequest<{
        firstCompletion?: boolean; xpAwarded?: number; scorePercent?: number;
        answers?: { exerciseId: string; correct: boolean; correctIndex?: number; explanation?: string }[];
      }>(`/attempts/${encodeURIComponent(attempt.attemptId)}/submit`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: {
          answers: answers.map((a) => ({
            exerciseId: a.questionId,
            selectedIndex: Number.parseInt(a.value, 10),
          })).filter((a) => Number.isFinite(a.selectedIndex)),
        },
      });
      return {
        lessonId,
        firstCompletion: submitted.firstCompletion ?? false,
        xpEarned: submitted.xpAwarded ?? 0,
        scorePercent: submitted.scorePercent,
        answers: (submitted.answers ?? []).map((a) => ({
          questionId: a.exerciseId, correct: a.correct,
          correctIndex: a.correctIndex, explanation: a.explanation,
        })),
      };
    }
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

export function errorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (e instanceof RepositoryError) {
    const availableAt = e.details?.availableAt;
    if (e.code === 'RETAKE_NOT_ALLOWED' && typeof availableAt === 'string') {
      return `${e.message} Available again at ${availableAt}.`;
    }
    return e.message;
  }
  return e instanceof Error ? e.message : fallback;
}

/** Per-field validation messages from a VALIDATION_ERROR, if present. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (e instanceof RepositoryError && e.details && typeof e.details.fields === 'object' && e.details.fields) {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(e.details.fields as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  }
  return {};
}
