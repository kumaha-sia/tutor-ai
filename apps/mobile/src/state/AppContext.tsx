// Global app state.
//
// Demo mode (EXPO_PUBLIC_DEMO_MODE=1, explicit only): seeded in-memory
// state exactly as before, nothing persists.
// API mode (default): state starts empty and honest (no seed user, zero
// progress) and is filled by bootstrap from the LERIVO API after a real
// session exists (docs/bmad/04-api-contract.md). Mutations that the
// server owns (lesson completion XP, assessment results, entitlement,
// usage) are never decided locally; a dead API surfaces as
// error/offline state, never as sample data.
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  AccessibilityPrefs, AppNotification, AssessmentResult, Conversation,
  HistoryEntry, LearningPrefs, NotificationPrefs, OnboardingAnswers,
  PrivacyPrefs, ProgressState, SessionState, SkillKey, SubscriptionState,
  ThemeMode, UserProfile,
} from '../domain/types';
import { seedConversations, seedHistory, seedUser } from '../data/seed';
import { DEMO_MODE, repository } from '../data/index';
import {
  AuthSession, BootstrapData, DataExportResult, PreferencesPayload, adaptiveApi, authApi,
  emptyProgress, errorMessage, fetchBootstrap, lessonApi, normalizeStreakFreeze,
  normalizeSubscription, userApi,
} from '../data/api';
import {
  AdaptiveState, ReviewGrade, VocabularyReviewResult, applyReviewResult,
} from '../domain/adaptive';
import { newIdempotencyKey } from '../data/httpClient';
import { setAppLanguage, setConnectivityHandler, setSessionExpiredHandler } from '../data/httpClient';
import { appLanguageKey, bootstrapSnapshotKey, clearDraft, onboardingDraftKey, readDraft, readDraftSync, reducedMotionKey, writeDraft } from '../data/localDrafts';
import { DEFAULT_NOTIFICATION_PREFS, avatarInitials, consentToggleAfterFailure, deviceLanguage, isPremiumActivationTransition, isTrialSubscription, parseBootstrapSnapshot, parseOnboardingDraft, serializeBootstrapSnapshot } from '../domain/format';
import { RepositoryError } from '../data/repository';
import { DEFAULT_THEME_MODE } from '../theme/tokens';
import { setCurrentLanguage, t } from '../i18n/strings';
import { AccessibilityInfo, Platform } from 'react-native';
import {
  initialPushUiState, PushUiKind, PushUiState, resolvePushUiKind,
} from '../data/pushCore';
import {
  addPushTokenRefreshListener, easProjectId, fetchExpoPushToken,
  getPushPermission, isNativePushPlatform, registerPushDevice,
  requestPushPermission, revokePushDevice, setPendingPushToken,
  storedPushDeviceId, takePendingPushToken,
} from '../data/push';
import {
  flushAnalytics, setAnalyticsConsent, trackAnalyticsEvent,
} from '../data/analytics';
import { scoreBucket } from '../data/analyticsCore';

export interface ToastState { id: number; message: string; kind: 'success' | 'info' | 'error' }

export type BootStatus = 'demo' | 'loading' | 'signed-out' | 'ready' | 'error';

export interface AppState {
  user: UserProfile;
  session: SessionState;
  emailVerified: boolean;
  verificationRequired: boolean;
  bootStatus: BootStatus;
  bootError: string | null;
  onboarding: OnboardingAnswers;
  progress: ProgressState;
  savedVocabularyIds: string[];
  bookmarkedLessonIds: string[];
  subscription: SubscriptionState;
  conversations: Conversation[];
  history: HistoryEntry[];
  assessmentResults: AssessmentResult[];
  notifications: AppNotification[];
  notificationPrefs: NotificationPrefs;
  learningPrefs: LearningPrefs;
  accessibility: AccessibilityPrefs;
  privacy: PrivacyPrefs;
  themeMode: ThemeMode;
  offline: boolean;
  writingDrafts: Record<string, string>;
  /** PF10: per-lesson autosave truth (saving/saved/error). */
  writingDraftStatus: Record<string, 'saving' | 'saved' | 'error'>;
  reportedContent: string[];
  toast: ToastState | null;
  /** Persistent notice (e.g. session expired) shown on Welcome until dismissed. */
  sessionNotice: string | null;
  /** True when onboarding answers were restored from a local draft
   *  after a refresh/restart (audit T2) — shown, never silent. */
  onboardingRestored: boolean;
  /** QA32 S3: when the shown data was last loaded from the server
   *  (offline snapshot restore); null when live. */
  snapshotSavedAt: number | null;
  /** Adaptive engine state from the server (doc 52/54); null in demo
   *  mode or when it has not loaded — never invented locally. */
  adaptive: AdaptiveState | null;
  adaptiveError: string | null;
  /** Honest push status for this device (docs/bmad/65); refreshed
   *  from GET /v1/me/push-status + local OS permission. */
  push: PushUiState;
}

const SKILL_KEYS: SkillKey[] = ['speaking', 'listening', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'];

const demoSkills = (): ProgressState['skills'] => [
  { skill: 'speaking', score: 62, trend: [48, 52, 55, 58, 62], evidence: t('copy6TutorConversationsLastFeedback21Dec'), nextStep: t('freeTalkFor5MinutesToday') },
  { skill: 'listening', score: 58, trend: [44, 49, 51, 55, 58], evidence: t('airportAndVoicemailLessonsCompleted'), nextStep: t('listeningLabCatchActionItems') },
  { skill: 'reading', score: 71, trend: [60, 63, 66, 69, 71], evidence: t('mainIdeaQuestionsMostlyCorrect'), nextStep: t('readOneB1ArticleThisWeek') },
  { skill: 'writing', score: 54, trend: [40, 45, 47, 51, 54], evidence: t('twoGuidedDraftsWithRevisions'), nextStep: t('writeAPoliteRequestEmail') },
  { skill: 'vocabulary', score: 66, trend: [52, 57, 60, 63, 66], evidence: t('savedWordsReviewedInQuizzes'), nextStep: t('saveAndReview5NewWords') },
  { skill: 'grammar', score: 60, trend: [46, 50, 54, 57, 60], evidence: t('skillCheck80100On20Dec'), nextStep: t('presentPerfectVsPastSimple') },
  { skill: 'pronunciation', score: 57, trend: [42, 47, 50, 54, 57], evidence: t('phrasePracticeClarityImproving'), nextStep: t('practisePoliteRequestIntonation') },
];

/** OS reduced-motion preference, read synchronously on web so the
 *  first paint already honours it (audit 71 B4). Native resolves async
 *  in AppProvider. An explicit in-app choice (local draft) wins. */
export function osReducedMotionSync(): boolean {
  const explicit = readDraftSync(reducedMotionKey);
  if (explicit === '1') return true;
  if (explicit === '0') return false;
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

/** Device locale for the first-run UI language (doc 72 P0-1): web
 *  navigator languages, native Intl locale; Indonesian timezone is
 *  the home-market fallback. Only a default — a saved in-app or
 *  server language choice always wins over it. */
export function deviceLanguageSync(): 'id' | 'en' {
  const locales: string[] = [];
  let timeZone: string | null = null;
  try {
    const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator;
    if (nav?.languages?.length) locales.push(...nav.languages);
    else if (nav?.language) locales.push(nav.language);
  } catch { /* no navigator (native): Intl below */ }
  try {
    const opts = Intl.DateTimeFormat().resolvedOptions();
    if (opts.locale) locales.push(opts.locale);
    timeZone = opts.timeZone ?? null;
  } catch { /* Intl unavailable: market fallback in deviceLanguage */ }
  return deviceLanguage(locales, timeZone);
}

const defaultPrefs = () => ({
  notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS } as NotificationPrefs,
  learningPrefs: { dailyGoalMinutes: 10, topics: [] as string[], targetAccent: 'American', correctionStyle: 'balanced' as const, difficulty: 'A1' as const } as LearningPrefs,
  accessibility: { appLanguage: deviceLanguageSync(), learningLanguage: 'English', subtitles: true, textScale: 1, reducedMotion: osReducedMotionSync(), captions: true, audioSpeed: 1 } as AccessibilityPrefs,
  privacy: { analyticsConsent: false, recordingRetention: 'session-only' as const, aiProcessingConsent: false, marketingConsent: false } as PrivacyPrefs,
});

const emptyOnboarding = (): OnboardingAnswers => ({
  goals: [], experience: '', dailyMinutes: 10, interests: [],
  notificationsChoice: null, microphoneChoice: null, completed: false,
});

/** Honest signed-out state for API mode: nobody, zero progress. */
const emptyState = (): AppState => ({
  user: {
    id: '', name: '', email: '', avatarInitials: '', locale: 'id-ID',
    estimatedLevel: 'Pre-A1', joinedAt: '',
  },
  session: { signedIn: false, email: null, expiresAt: null, devices: [] },
  emailVerified: false,
  verificationRequired: false,
  bootStatus: 'loading',
  bootError: null,
  onboarding: emptyOnboarding(),
  progress: emptyProgress(),
  savedVocabularyIds: [],
  bookmarkedLessonIds: [],
  subscription: {
    planId: 'free', status: 'free', isTrial: false, trialEndsAt: null,
    trialDaysLeft: 0,
    streakFreeze: { available: false, usedThisMonth: false, usedOn: null, resetDate: null },
    renewalDate: null, billingSource: '',
    usage: {
      tutorMinutesUsed: 0, tutorMinutesLimit: 0, voiceMinutesUsed: 0,
      voiceMinutesLimit: 0, assessmentsUsed: 0, assessmentsLimit: 0,
      voiceQuotaKind: 'one-time', resetDate: null,
    },
    invoices: [],
  },
  conversations: [],
  history: [],
  assessmentResults: [],
  notifications: [],
  ...defaultPrefs(),
  themeMode: DEFAULT_THEME_MODE,
  offline: false,
  writingDrafts: {},
  writingDraftStatus: {},
  reportedContent: [],
  toast: null,
  sessionNotice: null,
  onboardingRestored: false,
  snapshotSavedAt: null,
  adaptive: null,
  adaptiveError: null,
  push: initialPushUiState(),
});

// Demo trial dates are relative to "now" so the trial banner,
// Profile badge and quota copy always show a live trial instead of
// a stale hardcoded date (activation demo state).
const demoIsoPlusDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
const demoFreezeResetDate = (): string => {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
};
const demoTrialFreeze = () => ({
  available: true, usedThisMonth: false, usedOn: null,
  resetDate: demoFreezeResetDate(),
});

const demoState = (): AppState => ({
  ...emptyState(),
  user: { ...seedUser },
  session: {
    signedIn: false, email: null, expiresAt: null,
    devices: [
      { id: 'dev-1', name: 'This device', lastActive: t('now'), current: true },
      { id: 'dev-2', name: 'Android phone', lastActive: t('copy2DaysAgo'), current: false },
    ],
  },
  emailVerified: true,
  bootStatus: 'demo',
  progress: {
    xp: 1240, xpGoal: 1820, milestonesEarned: 3, streakDays: 12, minutesToday: 6,
    speakingMinutes: 384, speakingGrowthPercent: 32,
    weeklySpeakingMinutes: [
      { day: 'Mon', minutes: 38 }, { day: 'Tue', minutes: 30 }, { day: 'Wed', minutes: 52 },
      { day: 'Thu', minutes: 44 }, { day: 'Fri', minutes: 68 }, { day: 'Sat', minutes: 58 },
      { day: 'Sun', minutes: 94 },
    ],
    sessionsThisWeek: 12, wordsLearned: 340, avgScore: 92,
    weeklyMinutes: [
      { day: 'Mon', minutes: 12 }, { day: 'Tue', minutes: 10 }, { day: 'Wed', minutes: 15 },
      { day: 'Thu', minutes: 8 }, { day: 'Fri', minutes: 14 }, { day: 'Sat', minutes: 20 }, { day: 'Sun', minutes: 6 },
    ],
    monthlyMinutes: [
      { week: 'Week 1', minutes: 64 }, { week: 'Week 2', minutes: 72 },
      { week: 'Week 3', minutes: 58 }, { week: 'Week 4', minutes: 85 },
    ],
    completedLessonIds: ['l-daily-1', 'l-travel-1'],
    inProgressLessonId: 'l-daily-2',
    lessonStep: { 'l-daily-2': 1 },
    streakFreeze: demoTrialFreeze(),
    skills: demoSkills(),
  },
  savedVocabularyIds: ['v-confident', 'v-schedule'],
  // Demo mirrors a new account inside its 7-day Premium trial
  // (5 days left): Premium slug, status 'trial', trial quota kind,
  // streak freeze available — same shape the API returns.
  subscription: {
    planId: 'premium', planName: 'Premium Monthly', status: 'trial',
    isTrial: true, trialEndsAt: demoIsoPlusDays(5), trialDaysLeft: 5,
    streakFreeze: demoTrialFreeze(),
    renewalDate: null, accessUntil: demoIsoPlusDays(5), billingSource: 'Trial',
    usage: {
      tutorMinutesUsed: 7, tutorMinutesLimit: 300, voiceMinutesUsed: 42, voiceMinutesLimit: 300,
      assessmentsUsed: 1, assessmentsLimit: 0, assessmentsUnlimited: false,
      textMessagesUsedToday: 7, textMessagesLimitPerDay: 300,
      writingFeedbackUsedToday: 1, writingFeedbackLimitPerDay: 100,
      voiceQuotaKind: 'trial', resetDate: demoIsoPlusDays(5).slice(0, 10),
    },
    invoices: [],
  },
  conversations: [...seedConversations],
  history: [...seedHistory],
  notifications: [
    { id: 'n1', title: t('yourDailyGoalIsClose'), body: t('oneShortLessonFinishesTodaySGoal'), at: t('today0800'), read: false, kind: 'reminder' },
    { id: 'n2', title: t('newRecommendation'), body: t('grammarEssentialsMatchesYourRecentSkillCheck'), at: t('yesterday'), read: false, kind: 'recommendation' },
  ],
  learningPrefs: { dailyGoalMinutes: 10, topics: ['Daily life', 'Career'], targetAccent: 'American', correctionStyle: 'balanced', difficulty: 'B1' },
  privacy: { analyticsConsent: false, recordingRetention: 'session-only', aiProcessingConsent: true, marketingConsent: false },
  push: { ...initialPushUiState(), kind: 'demo' as const },
});

const initialState = (): AppState => {
  if (DEMO_MODE) {
    // Doc 54: the saved language applies before first render in demo
    // too, so Accept-Language/UI never start in the wrong language.
    const demo = demoState();
    const saved = readDraftSync(appLanguageKey);
    const lang = saved === 'id' || saved === 'en' ? saved : demo.accessibility.appLanguage;
    demo.accessibility = { ...demo.accessibility, appLanguage: lang };
    setAppLanguage(lang);
    setCurrentLanguage(lang);
    // Design-review preview only (?firstDay=1, demo build): the
    // brand-new learner Home state, zero activity (doc 75).
    try {
      if (typeof window !== 'undefined'
        && new URLSearchParams(window.location.search).get('firstDay') === '1') {
        demo.progress = {
          ...emptyProgress(), xp: 10, xpGoal: 500,
          streakFreeze: demoTrialFreeze(),
        };
        demo.subscription = {
          ...demo.subscription,
          trialEndsAt: demoIsoPlusDays(7), trialDaysLeft: 7,
          accessUntil: demoIsoPlusDays(7),
          usage: {
            ...demo.subscription.usage,
            voiceMinutesUsed: 0, tutorMinutesUsed: 0,
            textMessagesUsedToday: 0, writingFeedbackUsedToday: 0,
            resetDate: demoIsoPlusDays(7).slice(0, 10),
          },
        };
        demo.conversations = [];
        demo.history = [];
        demo.notifications = [];
        demo.savedVocabularyIds = [];
        demo.user = { ...demo.user, estimatedLevel: 'Pre-A1' };
      }
    } catch { /* preview param is optional */ }
    return demo;
  }
  const base = emptyState();
  // Refresh mid-onboarding must not silently lose answers (audit T2):
  // restore the local draft before first render on web.
  const savedLang = readDraftSync(appLanguageKey);
  const initialLang = savedLang === 'id' || savedLang === 'en'
    ? savedLang : base.accessibility.appLanguage;
  base.accessibility = { ...base.accessibility, appLanguage: initialLang };
  setAppLanguage(initialLang);
  setCurrentLanguage(initialLang);
  const draft = parseOnboardingDraft(readDraftSync(onboardingDraftKey));
  if (draft) {
    const { savedAt: _savedAt, reminderTime, ...answers } = draft;
    base.onboarding = answers;
    base.onboardingRestored = true;
    // PF02: reminder time chosen pre-account survives refresh too.
    if (reminderTime) base.notificationPrefs = { ...base.notificationPrefs, reminderTime };
    base.learningPrefs = { ...base.learningPrefs, dailyGoalMinutes: answers.dailyMinutes };
  }
  return base;
};

export interface AppActions {
  showToast: (message: string, kind?: ToastState['kind']) => void;
  dismissToast: () => void;
  clearSessionNotice: () => void;
  setOnboarding: (patch: Partial<OnboardingAnswers>) => void;
  clearOnboardingDraft: () => void;
  /** Demo-only local sign-in. API mode uses completeSignIn. */
  signIn: (email: string, name?: string) => void;
  /** API mode: adopt an auth session, submit onboarding draft, bootstrap. */
  completeSignIn: (session: AuthSession) => Promise<void>;
  /** API mode: re-run session restore + bootstrap (Splash retry). */
  retryBootstrap: () => Promise<void>;
  /** API mode: reload user state from the server. */
  refreshBootstrap: () => Promise<void>;
  signOut: () => Promise<void>;
  revokeDevice: (id: string) => Promise<boolean>;
  revokeAllDevices: () => Promise<void>;
  updateUser: (patch: Partial<UserProfile>) => Promise<boolean>;
  addXp: (amount: number, minutes: number) => void;
  completeLesson: (
    lessonId: string, xp: number, minutes: number, title: string,
    answers?: { questionId: string; value: string }[],
    durationSeconds?: number,
  ) => Promise<{
    firstTime: boolean; xpEarned: number; passed: boolean;
    scorePercent?: number;
    answers?: { questionId: string; correct: boolean; correctIndex?: number; explanation?: string }[];
  }>;
  startLesson: (lessonId: string) => void;
  setLessonStep: (lessonId: string, step: number) => void;
  /** PF11: resolves to the saved state after the server confirms. */
  toggleSavedVocabulary: (id: string) => Promise<boolean>;
  /** Doc 54: refetch GET /v1/me/adaptive (mastery/recommendations/deck). */
  refreshAdaptive: () => Promise<boolean>;
  /** Doc 54: grade one due word; resolves with the server schedule. */
  reviewVocabulary: (id: string, grade: ReviewGrade) => Promise<VocabularyReviewResult>;
  toggleBookmark: (lessonId: string) => Promise<boolean>;
  bumpSkill: (skill: SkillKey, delta: number) => void;
  addConversation: (conversation: Conversation) => void;
  addHistory: (entry: Omit<HistoryEntry, 'id' | 'date'>) => void;
  addAssessmentResult: (result: AssessmentResult) => void;
  setPlan: (planId: string) => void;
  cancelSubscription: (reason?: string) => Promise<{ status: string; accessUntil?: string | null; manageUrl?: string | null }>;
  uncancelSubscription: () => Promise<void>;
  loadWritingDraft: (lessonId: string) => Promise<string>;
  /** PF10: flush the current draft to the server now (before submit). */
  saveWritingDraftNow: (lessonId: string) => Promise<void>;
  sendSupportMessage: (message: string) => Promise<boolean>;
  setAiProcessingConsent: (granted: boolean) => Promise<void>;
  /** QA32 S1: analytics/marketing consent, recorded server-side;
   *  the toggle reverts if the save fails. */
  setConsent: (kind: 'analytics' | 'marketing', granted: boolean) => Promise<void>;
  restorePurchase: () => boolean;
  useTutorMinutes: (minutes: number, voice: boolean) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  setNotificationPrefs: (patch: Partial<NotificationPrefs>) => void;
  /** Re-read server push-status + OS permission into state.push. */
  refreshPushStatus: () => Promise<PushUiKind>;
  /**
   * The user turned reminders on: ask the OS (native only, only when
   * a projectId exists), fetch the Expo token, and register it when
   * signed in. Pre-account (onboarding) the token is held in memory
   * and registered right after sign-in. Never nags on failure.
   */
  enablePushReminders: () => Promise<PushUiKind>;
  setLearningPrefs: (patch: Partial<LearningPrefs>) => void;
  setAccessibility: (patch: Partial<AccessibilityPrefs>) => void;
  setPrivacy: (patch: Partial<PrivacyPrefs>) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setOffline: (offline: boolean) => void;
  setWritingDraft: (lessonId: string, text: string) => void;
  reportContent: (id: string, reason?: string) => Promise<boolean>;
  requestDataExport: (password: string) => Promise<DataExportResult | null>;
  deleteAccountData: (password?: string) => Promise<{ ok: boolean; error?: string }>;
  resetDemo: () => void;
}

const AppContext = createContext<{ state: AppState; actions: AppActions } | null>(null);

let uidCounter = 100;
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(uidCounter += 1)}`;
const today = () => new Date().toISOString().slice(0, 10);
// Transport failures that mean "server unreachable/slow/waking" — all
// surface the offline banner with its retry, not just a dead network.
const isOfflineError = (e: unknown) => e instanceof RepositoryError
  && (e.code === 'NETWORK_OFFLINE' || e.code === 'NETWORK_TIMEOUT' || e.code === 'SERVER_WAKING');

export function AppProvider({ children }: React.PropsWithChildren) {
  const [state, setState] = useState<AppState>(initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True once reducedMotion came from an explicit in-app toggle or a
  // stored server preference; OS changes then no longer override it.
  const reducedMotionExplicit = useRef(readDraftSync(reducedMotionKey) !== null);
  // True once the language came from an explicit toggle or the server
  // preference; the async native restore below then never overrides.
  const languageExplicit = useRef(readDraftSync(appLanguageKey) !== null);
  const pendingPrefs = useRef<PreferencesPayload>({});
  // Owner of queued prefs/drafts: work queued by account A must never
  // flush into account B on the same device (audit H-8).
  const pendingPrefsOwner = useRef<string | null>(null);
  const prefsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // PF10: draft saves are chained per lesson so a slow older save can
  // never land after (and overwrite) a newer one on the server.
  const draftSaveChain = useRef<Record<string, Promise<void>>>({});
  const draftSaveSeq = useRef<Record<string, number>>({});
  // PF11: save/unsave taps are chained per word so fast double taps
  // reach the server in tap order.
  const vocabToggleChain = useRef<Record<string, Promise<unknown>>>({});
  const vocabToggleSeq = useRef<Record<string, number>>({});
  // Doc 54: one Idempotency-Key per review intent (word+dueAt+grade);
  // a retry after a network failure replays, never double-shifts SRS.
  const reviewIntentKeys = useRef<Record<string, string>>({});

  const clearPendingWork = useCallback(() => {
    if (prefsTimer.current) { clearTimeout(prefsTimer.current); prefsTimer.current = null; }
    pendingPrefs.current = {};
    pendingPrefsOwner.current = null;
    for (const timer of Object.values(draftTimers.current)) clearTimeout(timer);
    draftTimers.current = {};
  }, []);

  const patch = useCallback((fn: (s: AppState) => AppState) => setState(fn), []);

  const showToast = useCallback((message: string, kind: ToastState['kind'] = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    patch((s) => ({ ...s, toast: { id: Date.now(), message, kind } }));
    // Errors stay readable (audit 71 B1); success/info stay brief.
    toastTimer.current = setTimeout(
      () => patch((s) => ({ ...s, toast: null })), kind === 'error' ? 7000 : 3200);
  }, [patch]);

  const applyBootstrap = useCallback((data: BootstrapData, session?: AuthSession, snapshotSavedAt: number | null = null) => {
    // QA32 S3: keep the last-loaded state so an offline reload can
    // restore it (with an honest banner) instead of Welcome. The
    // snapshot is cleared on sign-out/session-expiry/delete.
    if (!DEMO_MODE && snapshotSavedAt === null) {
      try {
        const raw = serializeBootstrapSnapshot(data);
        if (raw.length < 400000) writeDraft(bootstrapSnapshotKey, raw);
      } catch { /* storage full: offline restore just unavailable */ }
    }
    if (data.preferences.accessibility
      && 'reducedMotion' in data.preferences.accessibility) {
      reducedMotionExplicit.current = true;
    }
    const bootLang = data.preferences.accessibility?.appLanguage;
    if (bootLang === 'id' || bootLang === 'en') { languageExplicit.current = true; setAppLanguage(bootLang); setCurrentLanguage(bootLang); writeDraft(appLanguageKey, bootLang); }
    patch((s) => ({
      ...s,
      user: data.user,
      emailVerified: data.emailVerified,
      verificationRequired: data.verificationRequired,
      bootStatus: 'ready',
      bootError: null,
      sessionNotice: null,
      offline: snapshotSavedAt !== null,
      snapshotSavedAt,
      session: {
        signedIn: true,
        email: data.user.email,
        expiresAt: session?.accessTokenExpiresAt ?? authApi.accessTokenExpiresAt(),
        devices: data.devices,
      },
      onboarding: data.onboarding,
      progress: data.progress
        ? { ...data.progress, streakFreeze: normalizeStreakFreeze(data.progress.streakFreeze) }
        : data.progress,
      subscription: normalizeSubscription(data.subscription),
      savedVocabularyIds: data.savedVocabularyIds,
      bookmarkedLessonIds: data.bookmarkedLessonIds,
      notifications: data.notifications,
      history: data.history,
      assessmentResults: data.assessmentResults,
      // Server list is the truth (text + voice); never keep local ghosts.
      conversations: data.conversations,
      learningPrefs: { ...s.learningPrefs, ...(data.preferences.learning ?? {}) },
      notificationPrefs: { ...s.notificationPrefs, ...(data.preferences.notifications ?? {}) },
      accessibility: { ...s.accessibility, ...(data.preferences.accessibility ?? {}) },
      privacy: { ...s.privacy, ...(data.preferences.privacy ?? {}) },
      themeMode: data.preferences.themeMode ?? s.themeMode,
      // Snapshot restore keeps the last-loaded adaptive state (the
      // offline banner already says it is not live); a live bootstrap
      // replaces it, including with null when the endpoint failed.
      adaptive: data.adaptive ?? (snapshotSavedAt !== null ? s.adaptive : null),
      adaptiveError: data.adaptive ? null : s.adaptiveError,
    }));
    if (data.warnings.length && session) {
      showToast(t('someDataCouldNotLoad', { v0: data.warnings[0] }), 'info');
    }
  }, [patch, showToast]);

  const flushPrefs = useCallback(async (force = false, forUserId?: string) => {
    if (prefsTimer.current) { clearTimeout(prefsTimer.current); prefsTimer.current = null; }
    const pending = pendingPrefs.current;
    const owner = pendingPrefsOwner.current;
    pendingPrefs.current = {};
    pendingPrefsOwner.current = null;
    if (!Object.keys(pending).length || DEMO_MODE || (!force && !stateRef.current.session.signedIn)) return;
    // Queued by a different account than the one now signed in: drop it
    // instead of writing A's preferences into B's account (H-8). A null
    // owner is the pre-account register flow (same person, just created).
    const currentId = forUserId ?? stateRef.current.user.id;
    if (owner && currentId && owner !== currentId) return;
    try {
      await userApi.patchPreferences(pending);
      // Doc 54: a language change syncs the server preference
      // (accessibility.appLanguage — server mirrors uiLanguage/locale,
      // doc 52); refetch adaptive so its localized reasons follow.
      if (pending.accessibility?.appLanguage) {
        const adaptive = await adaptiveApi.get().catch(() => null);
        if (adaptive) patch((s) => ({ ...s, adaptive, adaptiveError: null }));
      }
    } catch (e) {
      if (isOfflineError(e)) patch((s) => ({ ...s, offline: true }));
      showToast(t('preferencesNotSaved', { v0: errorMessage(e) }), 'error');
    }
  }, [patch, showToast]);

  const queuePrefs = useCallback((part: PreferencesPayload) => {
    if (DEMO_MODE) return;
    pendingPrefsOwner.current = stateRef.current.session.signedIn ? stateRef.current.user.id : null;
    pendingPrefs.current = {
      ...pendingPrefs.current,
      ...part,
      learning: { ...pendingPrefs.current.learning, ...part.learning },
      notifications: { ...pendingPrefs.current.notifications, ...part.notifications },
      accessibility: { ...pendingPrefs.current.accessibility, ...part.accessibility },
      privacy: { ...pendingPrefs.current.privacy, ...part.privacy },
    };
    if (prefsTimer.current) clearTimeout(prefsTimer.current);
    prefsTimer.current = setTimeout(() => { void flushPrefs(); }, 600);
  }, [flushPrefs]);

  const completeSignIn = useCallback(async (session: AuthSession) => {
    const draft = stateRef.current.onboarding;
    patch((s) => ({
      ...s,
      user: session.user,
      emailVerified: session.emailVerified,
      verificationRequired: session.verificationRequired,
      bootStatus: 'loading',
      bootError: null,
      session: {
        ...s.session, signedIn: true, email: session.user.email,
        expiresAt: session.accessTokenExpiresAt,
      },
    }));
    try {
      await flushPrefs(true, session.user.id);
      const data = await fetchBootstrap();
      // Submit the pre-account onboarding draft once, if the server has
      // no completed onboarding yet.
      if (draft.completed && !data.onboarding.completed) {
        data.onboarding = await userApi.submitOnboarding(draft);
        await userApi.patchPreferences({
          notifications: {
            reminders: draft.notificationsChoice === 'enabled',
            reminderTime: stateRef.current.notificationPrefs.reminderTime,
          },
          learning: { dailyGoalMinutes: draft.dailyMinutes },
        }).catch(() => undefined);
        clearDraft(onboardingDraftKey);
        const refreshed = await fetchBootstrap().catch(() => null);
        if (refreshed) {
          applyBootstrap(refreshed, session);
          // Consent gate syncs from the fresh preferences first; the
          // event only queues when analytics consent is really on.
          setAnalyticsConsent(
            refreshed.preferences.privacy?.analyticsConsent ?? false,
          );
          trackAnalyticsEvent('onboarding_completed', {
            platform: Platform.OS,
            locale: refreshed.preferences.accessibility?.appLanguage,
          });
          return;
        }
        setAnalyticsConsent(data.preferences.privacy?.analyticsConsent ?? false);
        trackAnalyticsEvent('onboarding_completed', { platform: Platform.OS });
      } else if (data.onboarding.completed) {
        // Server already has onboarding: a stale local draft must not
        // resurface for the next person on this device.
        clearDraft(onboardingDraftKey);
      }
      applyBootstrap(data, session);
    } catch (e) {
      patch((s) => ({
        ...s, bootStatus: 'error', bootError: errorMessage(e),
        offline: isOfflineError(e) ? true : s.offline,
      }));
      throw e;
    }
  }, [applyBootstrap, flushPrefs, patch]);

  const retryBootstrap = useCallback(async () => {
    if (DEMO_MODE) return;
    patch((s) => ({ ...s, bootStatus: 'loading', bootError: null }));
    try {
      const session = await authApi.restore();
      if (session && session.verificationRequired && !session.emailVerified) {
        // Email delivery is configured and verification is required:
        // do not enter the app until B3 succeeds. When delivery is not
        // configured the server sets verificationRequired=false and
        // the app is not gated (doc 21 §5.2).
        patch((s) => ({
          ...s, user: session.user, emailVerified: false,
          verificationRequired: true, bootStatus: 'signed-out', offline: false,
          session: { ...s.session, signedIn: true, email: session.user.email, expiresAt: session.accessTokenExpiresAt },
        }));
        return;
      }
      if (!session) {
        // Keep sessionNotice (expired/rejected token, audit S8) and any
        // restored onboarding draft instead of wiping them silently.
        patch((s) => ({
          ...emptyState(), bootStatus: 'signed-out', themeMode: s.themeMode,
          accessibility: s.accessibility, sessionNotice: s.sessionNotice,
          onboarding: s.onboarding, onboardingRestored: s.onboardingRestored,
          // PF02: keep pre-account reminder choice restored from draft.
          notificationPrefs: s.notificationPrefs,
          // PF01: restore() just succeeded, so the server IS reachable;
          // keeping offline:true left the Retry banner up forever.
          offline: false,
        }));
        return;
      }
      await completeSignIn(session);
    } catch (e) {
      // QA32 S3: offline reload with a stored session restores the
      // last-loaded snapshot into the real app (banner says so);
      // Welcome is only for genuinely signed-out learners.
      if (isOfflineError(e)) {
        const snap = parseBootstrapSnapshot<BootstrapData>(readDraftSync(bootstrapSnapshotKey))
          ?? parseBootstrapSnapshot<BootstrapData>(await readDraft(bootstrapSnapshotKey));
        if (snap) {
          applyBootstrap(snap.data, undefined, snap.savedAt);
          return;
        }
      }
      patch((s) => ({
        ...s, bootStatus: 'error', bootError: errorMessage(e),
        offline: isOfflineError(e) ? true : s.offline,
      }));
    }
  }, [applyBootstrap, completeSignIn, patch]);

  const refreshBootstrap = useCallback(async () => {
    if (DEMO_MODE) return;
    try {
      const data = await fetchBootstrap();
      applyBootstrap(data);
    } catch (e) {
      // A failed banner retry must keep the banner up (callers show
      // the failure state); success clears offline via applyBootstrap.
      if (isOfflineError(e)) patch((s) => ({ ...s, offline: true }));
      throw e;
    }
  }, [applyBootstrap, patch]);

  // Reduced motion follows the OS until the learner chooses in-app
  // (audit 71 B4): web matchMedia + native AccessibilityInfo, live.
  useEffect(() => {
    const applyOs = (reduced: boolean) => {
      if (reducedMotionExplicit.current) return;
      patch((s) => (s.accessibility.reducedMotion === reduced ? s
        : { ...s, accessibility: { ...s.accessibility, reducedMotion: reduced } }));
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined'
      && typeof window.matchMedia === 'function') {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      applyOs(query.matches);
      const onChange = (e: MediaQueryListEvent) => applyOs(e.matches);
      query.addEventListener?.('change', onChange);
      return () => query.removeEventListener?.('change', onChange);
    }
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => { if (alive) applyOs(reduced); })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', applyOs);
    return () => { alive = false; sub.remove(); };
  }, [patch]);

  // Native saved language restores async (SecureStore has no sync
  // read): until it lands the device-locale default shows; a saved
  // choice then wins, unless the learner already toggled this
  // session or the server preference arrived first (doc 75).
  useEffect(() => {
    if (languageExplicit.current) return;
    let alive = true;
    void readDraft(appLanguageKey).then((saved) => {
      if (!alive || languageExplicit.current) return;
      if (saved !== 'id' && saved !== 'en') return;
      languageExplicit.current = true;
      setAppLanguage(saved);
      setCurrentLanguage(saved);
      patch((s) => (s.accessibility.appLanguage === saved ? s
        : { ...s, accessibility: { ...s.accessibility, appLanguage: saved } }));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [patch]);

  // Startup: restore persisted session (API mode only).
  const startedRef = useRef(false);
  useEffect(() => {
    if (DEMO_MODE || startedRef.current) return;
    startedRef.current = true;
    void retryBootstrap();
  }, [retryBootstrap]);

  // Refresh-token rejection mid-session: clear user data honestly,
  // cancel every queued timer so nothing flushes into the next account.
  useEffect(() => {
    if (DEMO_MODE) return;
    setSessionExpiredHandler(() => {
      // No valid session: analytics gate closes and queued events are
      // dropped. The push device id stays local; the server reassigns
      // or prunes the token on the next sign-in (docs/bmad/65).
      setAnalyticsConsent(false);
      clearPendingWork();
      clearDraft(onboardingDraftKey);
      clearDraft(bootstrapSnapshotKey);
      setState((s) => ({
        ...emptyState(), bootStatus: 'signed-out',
        themeMode: s.themeMode, accessibility: s.accessibility,
        sessionNotice: t('yourSessionExpiredSoYouWereSigned'),
      }));
    });
    // Any real request's transport failure/success updates the
    // offline banner (S8), signed-out screens included. The
    // cold-start health ping is excluded (doc 80): its ignored
    // result finishing late must not light a stale banner.
    setConnectivityHandler((online) => {
      patch((s) => (s.offline === !online ? s : { ...s, offline: !online }));
    });
    return () => { setSessionExpiredHandler(null); setConnectivityHandler(null); };
  }, [clearPendingWork, patch]);

  // Browser online/offline events + native onboarding-draft restore.
  useEffect(() => {
    if (DEMO_MODE) return undefined;
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
      if (!navigator.onLine) patch((s) => ({ ...s, offline: true }));
      const onOffline = () => patch((s) => ({ ...s, offline: true }));
      const onOnline = () => {
        // Back online with snapshot data on screen: refresh for
        // real instead of silently calling stale data live (S3).
        if (stateRef.current.snapshotSavedAt !== null) {
          void refreshBootstrap().catch(() => undefined);
        } else {
          patch((s) => ({ ...s, offline: false }));
        }
      };
      window.addEventListener('offline', onOffline);
      window.addEventListener('online', onOnline);
      return () => {
        window.removeEventListener('offline', onOffline);
        window.removeEventListener('online', onOnline);
      };
    }
    // Native: secure-store draft load is async (web restored sync above).
    void readDraft(onboardingDraftKey).then((raw) => {
      const draft = parseOnboardingDraft(raw);
      if (!draft || stateRef.current.session.signedIn) return;
      const { savedAt: _savedAt, reminderTime, ...answers } = draft;
      patch((s) => (s.onboarding.goals.length || s.onboarding.completed
        ? s
        : {
            ...s, onboarding: answers, onboardingRestored: true,
            notificationPrefs: reminderTime
              ? { ...s.notificationPrefs, reminderTime } : s.notificationPrefs,
          }));
    });
    return undefined;
  }, [patch, refreshBootstrap]);

  // PF10: one chained save per lesson; status reflects the latest
  // save only, failures are visible (never a silent "autosaved").
  const enqueueDraftSave = useCallback((lessonId: string, text: string, owner: string): Promise<void> => {
    const seq = (draftSaveSeq.current[lessonId] ?? 0) + 1;
    draftSaveSeq.current[lessonId] = seq;
    const run = async () => {
      if (!stateRef.current.session.signedIn || stateRef.current.user.id !== owner) return;
      try {
        await lessonApi.saveWritingDraft(lessonId, text);
        if (draftSaveSeq.current[lessonId] === seq) {
          patch((s) => ({ ...s, writingDraftStatus: { ...s.writingDraftStatus, [lessonId]: 'saved' as const } }));
        }
      } catch (e) {
        if (draftSaveSeq.current[lessonId] === seq) {
          patch((s) => ({
            ...s,
            writingDraftStatus: { ...s.writingDraftStatus, [lessonId]: 'error' as const },
            offline: isOfflineError(e) ? true : s.offline,
          }));
        }
        throw e;
      }
    };
    const chained = (draftSaveChain.current[lessonId] ?? Promise.resolve()).then(run, run);
    draftSaveChain.current[lessonId] = chained.catch(() => undefined);
    return chained;
  }, [patch]);

  const refreshAdaptive = useCallback(async (): Promise<boolean> => {
    if (DEMO_MODE || !stateRef.current.session.signedIn) return false;
    try {
      const adaptive = await adaptiveApi.get();
      patch((s) => ({ ...s, adaptive, adaptiveError: null }));
      return true;
    } catch (e) {
      patch((s) => ({
        ...s, adaptiveError: errorMessage(e),
        offline: isOfflineError(e) ? true : s.offline,
      }));
      return false;
    }
  }, [patch]);

  // ---- Push notifications (docs/bmad/65) ----
  const applyPushState = useCallback((next: PushUiState): PushUiKind => {
    patch((s) => ({ ...s, push: next }));
    return next.kind;
  }, [patch]);

  const refreshPushStatus = useCallback(async (): Promise<PushUiKind> => {
    if (DEMO_MODE) {
      return applyPushState({ ...initialPushUiState(), kind: 'demo' });
    }
    const permission = await getPushPermission();
    const projectId = easProjectId();
    if (!stateRef.current.session.signedIn) {
      return applyPushState({
        kind: resolvePushUiKind({
          demo: false, platform: Platform.OS, projectId, permission,
          serverConfigured: null, deviceRegistered: false,
        }),
        serverConfigured: null, deviceRegistered: false, permission,
      });
    }
    try {
      const [status, deviceId] = await Promise.all([
        userApi.pushStatus(), storedPushDeviceId(),
      ]);
      const deviceRegistered = Boolean(
        deviceId && status.devices.some((d) => d.id === deviceId),
      );
      return applyPushState({
        kind: resolvePushUiKind({
          demo: false, platform: Platform.OS, projectId, permission,
          serverConfigured: status.configured, deviceRegistered,
        }),
        serverConfigured: status.configured, deviceRegistered, permission,
      });
    } catch {
      // Honest error state; preferences themselves are already saved.
      return applyPushState({
        kind: 'error', serverConfigured: null,
        deviceRegistered: stateRef.current.push.deviceRegistered, permission,
      });
    }
  }, [applyPushState]);

  const enablePushReminders = useCallback(async (): Promise<PushUiKind> => {
    if (DEMO_MODE) return refreshPushStatus();
    const projectId = easProjectId();
    if (!isNativePushPlatform() || !projectId) {
      // Web / build without EAS projectId: honest status, no OS prompt
      // wasted on a token we could not fetch or register.
      const permission = await getPushPermission();
      return applyPushState({
        kind: resolvePushUiKind({
          demo: false, platform: Platform.OS, projectId, permission,
          serverConfigured: stateRef.current.push.serverConfigured,
          deviceRegistered: stateRef.current.push.deviceRegistered,
        }),
        serverConfigured: stateRef.current.push.serverConfigured,
        deviceRegistered: stateRef.current.push.deviceRegistered,
        permission,
      });
    }
    try {
      let permission = await getPushPermission();
      if (permission === 'undetermined') {
        permission = await requestPushPermission();
      }
      if (permission !== 'granted') {
        return applyPushState({
          kind: resolvePushUiKind({
            demo: false, platform: Platform.OS, projectId, permission,
            serverConfigured: stateRef.current.push.serverConfigured,
            deviceRegistered: stateRef.current.push.deviceRegistered,
          }),
          serverConfigured: stateRef.current.push.serverConfigured,
          deviceRegistered: stateRef.current.push.deviceRegistered,
          permission,
        });
      }
      const token = await fetchExpoPushToken(projectId);
      if (!stateRef.current.session.signedIn) {
        // Onboarding, pre-account: hold the token in memory only;
        // the post-sign-in sync registers it (see effect below).
        setPendingPushToken(token);
        return applyPushState({
          kind: 'unknown', serverConfigured: null,
          deviceRegistered: false, permission,
        });
      }
      await registerPushDevice(token, stateRef.current.accessibility.appLanguage);
      return refreshPushStatus();
    } catch {
      return applyPushState({
        kind: 'error',
        serverConfigured: stateRef.current.push.serverConfigured,
        deviceRegistered: stateRef.current.push.deviceRegistered,
        permission: stateRef.current.push.permission,
      });
    }
  }, [applyPushState, refreshPushStatus]);

  // Post-sign-in sync (once per account): analytics consent gate,
  // app_opened, and push registration when reminders are already on
  // and permission was granted earlier — never a fresh OS prompt.
  const pushSyncForUser = useRef<string | null>(null);
  const appOpenedForUser = useRef<string | null>(null);
  // premium_activated: hanya aktivasi berbayar nyata dalam sesi ini.
  // Awal trial (free -> trial, atau muat pertama sudah trial) BUKAN
  // aktivasi; trial -> berbayar adalah konversi dan tetap terhitung.
  const prevSubscriptionRef = useRef<SubscriptionState | null>(null);
  useEffect(() => {
    if (!state.session.signedIn || state.bootStatus !== 'ready') return;
    const prev = prevSubscriptionRef.current;
    const next = state.subscription;
    prevSubscriptionRef.current = next;
    if (isPremiumActivationTransition(prev, next)) {
      trackAnalyticsEvent('premium_activated', { planId: next.planId, source: 'checkout' });
    }
  }, [state.session.signedIn, state.bootStatus, state.subscription]);
  useEffect(() => {
    const signedIn = state.session.signedIn && state.bootStatus === 'ready';
    setAnalyticsConsent(
      !DEMO_MODE && signedIn && state.privacy.analyticsConsent,
    );
    if (DEMO_MODE || !signedIn || !state.user.id) return;
    if (state.privacy.analyticsConsent && appOpenedForUser.current !== state.user.id) {
      appOpenedForUser.current = state.user.id;
      trackAnalyticsEvent('app_opened', {
        platform: Platform.OS,
        locale: state.accessibility.appLanguage,
      });
    }
    if (state.snapshotSavedAt !== null) return; // offline snapshot: no live calls
    if (pushSyncForUser.current === state.user.id) return;
    pushSyncForUser.current = state.user.id;
    void (async () => {
      const pending = takePendingPushToken();
      const projectId = easProjectId();
      if (
        stateRef.current.notificationPrefs.reminders
        && isNativePushPlatform() && projectId
      ) {
        try {
          const permission = await getPushPermission();
          if (permission === 'granted') {
            const token = pending ?? await fetchExpoPushToken(projectId);
            await registerPushDevice(
              token, stateRef.current.accessibility.appLanguage,
            );
          }
        } catch { /* status refresh below reports honestly */ }
      }
      await refreshPushStatus();
    })();
  }, [
    state.session.signedIn, state.bootStatus, state.user.id,
    state.privacy.analyticsConsent, state.accessibility.appLanguage,
    state.snapshotSavedAt, refreshPushStatus,
  ]);

  // Expo token rotation: re-register silently while signed in with
  // reminders on. The listener itself never prompts.
  useEffect(() => {
    if (DEMO_MODE) return undefined;
    return addPushTokenRefreshListener((token) => {
      if (!stateRef.current.session.signedIn) {
        setPendingPushToken(token);
        return;
      }
      if (!stateRef.current.notificationPrefs.reminders) return;
      void registerPushDevice(token, stateRef.current.accessibility.appLanguage)
        .then(() => refreshPushStatus())
        .catch(() => undefined);
    });
  }, [refreshPushStatus]);

  const actions = useMemo<AppActions>(() => ({
    showToast,
    dismissToast: () => patch((s) => ({ ...s, toast: null })),
    clearSessionNotice: () => patch((s) => ({ ...s, sessionNotice: null })),
    setOnboarding: (p) => {
      const next = { ...stateRef.current.onboarding, ...p };
      // Persist every answer so refresh/restart cannot lose it (T2).
      if (!DEMO_MODE && !stateRef.current.session.signedIn) {
        writeDraft(onboardingDraftKey, JSON.stringify({ ...next, reminderTime: stateRef.current.notificationPrefs.reminderTime, savedAt: Date.now() }));
      }
      patch((s) => ({
        ...s, onboarding: next,
        learningPrefs: p.dailyMinutes ? { ...s.learningPrefs, dailyGoalMinutes: p.dailyMinutes } : s.learningPrefs,
      }));
    },
    clearOnboardingDraft: () => {
      clearDraft(onboardingDraftKey);
      patch((s) => ({ ...s, onboarding: emptyOnboarding(), onboardingRestored: false }));
    },
    signIn: (email, name) => {
      if (!DEMO_MODE) return; // API mode must go through completeSignIn.
      patch((s) => ({
        ...s,
        user: { ...s.user, email, name: name ?? s.user.name, avatarInitials: avatarInitials(name ?? s.user.name) },
        session: { ...s.session, signedIn: true, email, expiresAt: t('sessionValidUntilYouSignOut') },
      }));
    },
    completeSignIn,
    retryBootstrap,
    refreshBootstrap,
    signOut: async () => {
      if (DEMO_MODE) {
        setAnalyticsConsent(false);
        patch((s) => ({ ...s, session: { ...s.session, signedIn: false, email: null, expiresAt: null } }));
        return;
      }
      clearPendingWork();
      clearDraft(onboardingDraftKey);
      clearDraft(bootstrapSnapshotKey);
      // Revoke this device's push registration and flush analytics
      // while the session is still valid — bounded so a dead server
      // cannot hang sign-out (docs/bmad/65).
      await Promise.race([
        Promise.allSettled([revokePushDevice(), flushAnalytics()]),
        new Promise((resolve) => { setTimeout(resolve, 4000); }),
      ]);
      setAnalyticsConsent(false);
      setPendingPushToken(null);
      pushSyncForUser.current = null;
      appOpenedForUser.current = null;
      try { await authApi.logout(); } catch { /* local sign-out still happens */ }
      setState((s) => ({
        ...emptyState(), bootStatus: 'signed-out',
        themeMode: s.themeMode, accessibility: s.accessibility,
      }));
    },
    revokeDevice: async (id) => {
      if (!DEMO_MODE) {
        try { await authApi.revokeSession(id); } catch (e) {
          showToast(errorMessage(e, t('couldNotRevokeThatDevice')), 'error');
          return false;
        }
      }
      patch((s) => ({ ...s, session: { ...s.session, devices: s.session.devices.filter((d) => d.id !== id) } }));
      return true;
    },
    revokeAllDevices: async () => {
      if (!DEMO_MODE) {
        try { await authApi.revokeAllSessions(); } catch (e) {
          showToast(errorMessage(e, t('couldNotRevokeOtherDevices')), 'error');
          return;
        }
      }
      patch((s) => ({
        ...s,
        session: { ...s.session, devices: s.session.devices.filter((d) => d.current) },
      }));
      showToast(t('otherDevicesSignedOut'), 'info');
    },
    updateUser: async (p) => {
      if (DEMO_MODE) { patch((s) => ({ ...s, user: { ...s.user, ...p } })); return false; }
      // PF14: email is not changed server-side (no re-verification
      // flow yet). Report it to the caller so the screen shows ONE
      // honest toast — previously this toast was immediately
      // overwritten by the screen's "Profile saved." and the user
      // never learned their email stayed the same.
      const emailChanged = p.email !== undefined && p.email !== stateRef.current.user.email;
      const updated = await userApi.updateProfile({ name: p.name, locale: p.locale });
      patch((s) => ({ ...s, user: updated }));
      return emailChanged;
    },
    addXp: (amount, minutes) => {
      if (!DEMO_MODE) return; // XP is decided by the server.
      patch((s) => ({
        ...s,
        progress: { ...s.progress, xp: s.progress.xp + amount, minutesToday: s.progress.minutesToday + minutes },
      }));
    },
    completeLesson: async (lessonId, xp, minutes, title, answers = [], durationSeconds) => {
      if (DEMO_MODE) {
        const firstTime = !stateRef.current.progress.completedLessonIds.includes(lessonId);
        const xpEarned = firstTime ? xp : Math.round(xp / 4);
        patch((s) => ({
          ...s,
          progress: {
            ...s.progress,
            xp: s.progress.xp + xpEarned,
            minutesToday: s.progress.minutesToday + (durationSeconds ? Math.max(1, Math.round(durationSeconds / 60)) : minutes),
            completedLessonIds: firstTime ? [...s.progress.completedLessonIds, lessonId] : s.progress.completedLessonIds,
            inProgressLessonId: s.progress.inProgressLessonId === lessonId ? null : s.progress.inProgressLessonId,
          },
          history: [{ id: uid('h'), date: today(), title, type: 'lesson' as const, durationMinutes: minutes, scoreLabel: t('completed'), xpEarned, lessonId }, ...s.history],
        }));
        trackAnalyticsEvent('lesson_completed', {
          lessonId, firstCompletion: firstTime, passed: true,
        });
        return { firstTime, xpEarned, passed: true };
      }
      const result = await lessonApi.complete(lessonId, answers, durationSeconds ?? Math.max(1, minutes) * 60);
      try {
        const data = await fetchBootstrap();
        applyBootstrap(data);
      } catch {
        // Completion succeeded; apply the server's partial progress.
        patch((s) => ({
          ...s,
          progress: {
            ...s.progress,
            xp: result.progress?.xp ?? s.progress.xp + result.xpEarned,
            streakDays: result.progress?.streakDays ?? s.progress.streakDays,
            minutesToday: result.progress?.minutesToday ?? s.progress.minutesToday,
            // Only a passed lesson is completed; a failed attempt
            // stays in progress so the learner can retry.
            completedLessonIds: result.passed && !s.progress.completedLessonIds.includes(lessonId)
              ? [...s.progress.completedLessonIds, lessonId] : s.progress.completedLessonIds,
            inProgressLessonId: result.passed && s.progress.inProgressLessonId === lessonId
              ? null : s.progress.inProgressLessonId,
          },
        }));
      }
      if (result.passed) {
        trackAnalyticsEvent('lesson_completed', {
          lessonId,
          firstCompletion: result.firstCompletion,
          passed: true,
          scoreBucket: scoreBucket(result.scorePercent),
        });
      }
      return {
        firstTime: result.firstCompletion, xpEarned: result.xpEarned,
        passed: result.passed, scorePercent: result.scorePercent,
        answers: result.answers,
      };
    },
    startLesson: (lessonId) => {
      trackAnalyticsEvent('lesson_started', { lessonId, source: 'lesson' });
      if (DEMO_MODE) return;
      lessonApi.start(lessonId)
        .then((r) => {
          if (typeof r.step === 'number') {
            patch((s) => ({
              ...s,
              progress: {
                ...s.progress, inProgressLessonId: lessonId,
                lessonStep: { ...s.progress.lessonStep, [lessonId]: r.step as number },
              },
            }));
          }
        })
        .catch((e) => {
          if (isOfflineError(e)) patch((s) => ({ ...s, offline: true }));
          showToast(t('lessonProgressCouldNotBeSaved', { v0: errorMessage(e) }), 'error');
        });
    },
    setLessonStep: (lessonId, step) => {
      patch((s) => ({
        ...s, progress: { ...s.progress, inProgressLessonId: lessonId, lessonStep: { ...s.progress.lessonStep, [lessonId]: step } },
      }));
      if (!DEMO_MODE) {
        lessonApi.saveStep(lessonId, step).catch((e) => {
          if (isOfflineError(e)) patch((s) => ({ ...s, offline: true }));
          showToast(t('stepCouldNotBeSaved', { v0: errorMessage(e) }), 'error');
        });
      }
    },
    toggleSavedVocabulary: (id) => {
      const saved = stateRef.current.savedVocabularyIds.includes(id);
      const next = !saved;
      patch((s) => ({
        ...s, savedVocabularyIds: saved ? s.savedVocabularyIds.filter((v) => v !== id) : [...s.savedVocabularyIds, id],
      }));
      if (DEMO_MODE) return Promise.resolve(next);
      const seq = (vocabToggleSeq.current[id] ?? 0) + 1;
      vocabToggleSeq.current[id] = seq;
      const run = async (): Promise<boolean> => {
        try {
          await lessonApi.setSavedVocabulary(id, next);
          // Saving registers the word in the SRS deck (due now);
          // unsaving removes its schedule (doc 52).
          void refreshAdaptive();
          return next;
        } catch (e) {
          // Roll back only when no newer tap has superseded this one.
          if (vocabToggleSeq.current[id] === seq) {
            patch((s) => ({
              ...s,
              savedVocabularyIds: saved
                ? (s.savedVocabularyIds.includes(id) ? s.savedVocabularyIds : [...s.savedVocabularyIds, id])
                : s.savedVocabularyIds.filter((v) => v !== id),
              offline: isOfflineError(e) ? true : s.offline,
            }));
          }
          showToast(t('savedWordsNotUpdated', { v0: errorMessage(e) }), 'error');
          throw e;
        }
      };
      const chained = (vocabToggleChain.current[id] ?? Promise.resolve()).then(run, run);
      vocabToggleChain.current[id] = chained.catch(() => undefined);
      return chained;
    },
    refreshAdaptive,
    reviewVocabulary: async (id, grade) => {
      if (DEMO_MODE) throw new RepositoryError('SERVICE_UNAVAILABLE', t('adaptiveUnavailableDemo'));
      const due = stateRef.current.adaptive?.dueReviews.find((d) => d.id === id);
      const intent = `${id}|${due?.dueAt ?? ''}|${grade}`;
      const key = reviewIntentKeys.current[intent]
        ?? (reviewIntentKeys.current[intent] = newIdempotencyKey());
      const result = await adaptiveApi.reviewVocabulary(id, grade, key);
      delete reviewIntentKeys.current[intent];
      if (!result.replayed) {
        trackAnalyticsEvent('review_completed', {
          source: 'review', passed: grade > 0,
        });
      }
      // Apply the server result immediately, then refetch the whole
      // adaptive state (mastery vocabulary evidence changed too).
      patch((s) => (s.adaptive
        ? { ...s, adaptive: applyReviewResult(s.adaptive, result) } : s));
      void refreshAdaptive();
      return result;
    },
    toggleBookmark: async (lessonId) => {
      const bookmarked = stateRef.current.bookmarkedLessonIds.includes(lessonId);
      patch((s) => ({
        ...s, bookmarkedLessonIds: bookmarked ? s.bookmarkedLessonIds.filter((v) => v !== lessonId) : [...s.bookmarkedLessonIds, lessonId],
      }));
      if (DEMO_MODE) return !bookmarked;
      try {
        await lessonApi.setBookmark(lessonId, !bookmarked);
        return !bookmarked;
      } catch (e) {
        patch((s) => ({
          ...s,
          bookmarkedLessonIds: bookmarked ? [...s.bookmarkedLessonIds, lessonId] : s.bookmarkedLessonIds.filter((v) => v !== lessonId),
          offline: isOfflineError(e) ? true : s.offline,
        }));
        showToast(t('bookmarkNotUpdated', { v0: errorMessage(e) }), 'error');
        throw e;
      }
    },
    bumpSkill: (skill, delta) => {
      if (!DEMO_MODE) return; // Skill scores come from server evidence.
      patch((s) => ({
        ...s,
        progress: { ...s.progress, skills: s.progress.skills.map((sk) => sk.skill === skill ? { ...sk, score: Math.max(0, Math.min(100, sk.score + delta)) } : sk) },
      }));
    },
    addConversation: (conversation) => {
      if (!DEMO_MODE) return; // Conversations are server records.
      patch((s) => ({ ...s, conversations: [conversation, ...s.conversations] }));
    },
    addHistory: (entry) => {
      if (!DEMO_MODE) return; // History is written by the server.
      patch((s) => ({ ...s, history: [{ ...entry, id: uid('h'), date: today() }, ...s.history] }));
    },
    addAssessmentResult: (result) => patch((s) => ({
      ...s,
      assessmentResults: [result, ...s.assessmentResults.filter((r) => r.id !== result.id)],
      user: result.typeId === 'placement' || result.typeId === 'periodic-review'
        ? { ...s.user, estimatedLevel: result.estimatedLevel } : s.user,
      subscription: DEMO_MODE
        ? { ...s.subscription, usage: { ...s.subscription.usage, assessmentsUsed: s.subscription.usage.assessmentsUsed + 1 } }
        : s.subscription,
    })),
    setPlan: (planId) => {
      if (!DEMO_MODE) {
        // Entitlement only changes via gateway payment + the
        // server's verified webhook; never fake it locally.
        showToast(t('checkoutIsNotAvailableInThisBuild'), 'error');
        return;
      }
      patch((s) => {
        const pro = planId !== 'free';
        const renewalDate = pro
          ? (planId === 'premium-annual' ? '2027-12-24' : '2027-01-24')
          : null;
        return {
          ...s,
          subscription: {
            planId,
            planName: planId === 'premium-annual' ? 'Premium Annual'
              : pro ? 'Premium Monthly' : 'Free',
            status: pro ? 'active' : 'free',
            // Buying during the demo trial ends the trial state,
            // exactly like the server conversion.
            isTrial: false, trialEndsAt: null, trialDaysLeft: 0,
            streakFreeze: pro
              ? { available: true, usedThisMonth: false, usedOn: null, resetDate: demoFreezeResetDate() }
              : { available: false, usedThisMonth: false, usedOn: null, resetDate: null },
            renewalDate,
            accessUntil: renewalDate,
            billingSource: pro ? t('demoCheckoutNoPaymentProcessed') : 'None (Free plan)',
            usage: {
              ...s.subscription.usage,
              tutorMinutesLimit: pro ? 300 : 30, voiceMinutesLimit: pro ? 300 : 20,
              textMessagesLimitPerDay: pro ? 300 : 30,
              writingFeedbackLimitPerDay: pro ? 100 : 10,
              // Free after the trial is the one-time quota: no refill.
              voiceQuotaKind: pro ? 'monthly' : 'one-time',
              resetDate: pro ? renewalDate : null,
            },
            invoices: pro ? [{ id: 'preview-receipt', date: today(), amountLabel: planId === 'premium-annual' ? 'Rp399.000' : 'Rp49.000', status: 'Preview receipt' }, ...s.subscription.invoices] : s.subscription.invoices,
          },
          progress: {
            ...s.progress,
            streakFreeze: pro
              ? { available: true, usedThisMonth: false, usedOn: null, resetDate: demoFreezeResetDate() }
              : { available: false, usedThisMonth: false, usedOn: null, resetDate: null },
          },
          notifications: [{ id: uid('n'), title: pro ? t('proIsActive') : t('youAreOnFree'), body: pro ? t('fullVoiceSessionsAndProTutorModes') : t('theStarterCourseRemainsAvailable'), at: t('justNow'), read: false, kind: 'subscription' as const }, ...s.notifications],
        };
      });
    },
    cancelSubscription: async (reason) => {
      if (DEMO_MODE) {
        // Trial tidak bisa dibatalkan (server: 422) — tidak ada
        // tagihan, trial berakhir sendiri.
        if (isTrialSubscription(stateRef.current.subscription)) {
          showToast(t('trialNoCancelNote'), 'info');
          return {
            status: 'trial',
            accessUntil: stateRef.current.subscription.trialEndsAt ?? null,
          };
        }
        patch((s) => ({ ...s, subscription: { ...s.subscription, status: 'cancelled' } }));
        return { status: 'cancelled', accessUntil: stateRef.current.subscription.renewalDate };
      }
      const result = await userApi.cancelSubscription(reason);
      await refreshBootstrap().catch(() => undefined);
      return result;
    },
    uncancelSubscription: async () => {
      if (DEMO_MODE) {
        if (stateRef.current.subscription.status !== 'cancelled') return;
        patch((s) => ({ ...s, subscription: { ...s.subscription, status: 'active' } }));
        return;
      }
      await userApi.uncancelSubscription();
      await refreshBootstrap().catch(() => undefined);
    },
    loadWritingDraft: async (lessonId) => {
      if (DEMO_MODE) return stateRef.current.writingDrafts[lessonId] ?? '';
      const text = await userApi.writingDraft(lessonId);
      // PF10: server truth wins even when empty — a draft cleared on
      // another device must not resurrect from local state.
      patch((s) => ({
        ...s,
        writingDrafts: { ...s.writingDrafts, [lessonId]: text },
        writingDraftStatus: { ...s.writingDraftStatus, [lessonId]: 'saved' as const },
      }));
      return text;
    },
    sendSupportMessage: async (message) => {
      if (DEMO_MODE) return false;
      try {
        await userApi.sendSupportMessage(message);
        return true;
      } catch (e) {
        showToast(errorMessage(e, t('supportMessageCouldNotBeSent')), 'error');
        return false;
      }
    },
    setAiProcessingConsent: async (granted) => {
      const previous = stateRef.current.privacy.aiProcessingConsent;
      patch((s) => ({ ...s, privacy: { ...s.privacy, aiProcessingConsent: granted } }));
      if (DEMO_MODE) return;
      try {
        await userApi.recordConsent('ai_processing', granted); // server records its current policy version
        queuePrefs({ privacy: { aiProcessingConsent: granted } });
      } catch (e) {
        patch((s) => ({
          ...s,
          privacy: { ...s.privacy, aiProcessingConsent: consentToggleAfterFailure(previous) },
          offline: isOfflineError(e) ? true : s.offline,
        }));
        showToast(t('aIConsentNotSaved', { v0: errorMessage(e) }), 'error');
        throw e;
      }
    },
    setConsent: async (kind, granted) => {
      const key = kind === 'analytics' ? 'analyticsConsent' : 'marketingConsent';
      const previous = stateRef.current.privacy[key];
      const previousProductUpdates = stateRef.current.notificationPrefs.productUpdates;
      // Opting out of analytics drops the queued events immediately,
      // before the server round-trip (docs/bmad/65).
      if (kind === 'analytics') {
        setAnalyticsConsent(
          granted && !DEMO_MODE && stateRef.current.session.signedIn,
        );
      }
      patch((s) => ({
        ...s,
        privacy: { ...s.privacy, [key]: granted },
        notificationPrefs: kind === 'marketing'
          ? { ...s.notificationPrefs, productUpdates: granted } : s.notificationPrefs,
      }));
      if (DEMO_MODE) return;
      try {
        await userApi.recordConsent(kind, granted);
        // M1: marketing consent juga menulis pref productUpdates ke
        // server, supaya toggle notifikasi dan consent tidak berbeda
        // sesudah bootstrap berikutnya.
        queuePrefs(kind === 'marketing'
          ? { privacy: { [key]: granted }, notifications: { productUpdates: granted } }
          : { privacy: { [key]: granted } });
      } catch (e) {
        // QA32 S1: revert — the switch must match the server record.
        if (kind === 'analytics') {
          setAnalyticsConsent(
            consentToggleAfterFailure(previous) && !DEMO_MODE
            && stateRef.current.session.signedIn,
          );
        }
        patch((s) => ({
          ...s,
          privacy: { ...s.privacy, [key]: consentToggleAfterFailure(previous) },
          notificationPrefs: kind === 'marketing'
            ? { ...s.notificationPrefs, productUpdates: previousProductUpdates }
            : s.notificationPrefs,
          offline: isOfflineError(e) ? true : s.offline,
        }));
        showToast(t('consentNotSaved', { v0: kind === 'analytics' ? t('analytics') : t('marketing'), v1: errorMessage(e) }), 'error');
      }
    },
    restorePurchase: () => {
      if (!DEMO_MODE) {
        showToast(t('restoreNeedsAStorePurchaseReceiptWhich'), 'info');
        return false;
      }
      return stateRef.current.subscription.invoices.length > 0;
    },
    useTutorMinutes: (minutes, voice) => {
      if (!DEMO_MODE) return; // Quota is metered by the server.
      patch((s) => ({
        ...s,
        subscription: {
          ...s.subscription,
          usage: {
            ...s.subscription.usage,
            tutorMinutesUsed: s.subscription.usage.tutorMinutesUsed + minutes,
            textMessagesUsedToday: (s.subscription.usage.textMessagesUsedToday ?? 0) + minutes,
            voiceMinutesUsed: s.subscription.usage.voiceMinutesUsed + (voice ? minutes : 0),
          },
        },
      }));
    },
    markNotificationRead: (id) => {
      patch((s) => ({ ...s, notifications: s.notifications.map((n) => n.id === id ? { ...n, read: true } : n) }));
      if (!DEMO_MODE) {
        lessonApi.markNotificationRead(id).catch((e) => {
          showToast(t('notificationNotUpdated', { v0: errorMessage(e) }), 'error');
        });
      }
    },
    markAllNotificationsRead: () => {
      patch((s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
      if (!DEMO_MODE) {
        lessonApi.markAllNotificationsRead().catch((e) => {
          showToast(t('notificationsNotUpdated', { v0: errorMessage(e) }), 'error');
        });
      }
    },
    setNotificationPrefs: (p) => {
      patch((s) => ({ ...s, notificationPrefs: { ...s.notificationPrefs, ...p } }));
      queuePrefs({ notifications: p });
      // PF02: pre-account reminder choices ride in the onboarding
      // draft so a refresh at the notifications step keeps them.
      if (!DEMO_MODE && !stateRef.current.session.signedIn && p.reminderTime) {
        writeDraft(onboardingDraftKey, JSON.stringify({
          ...stateRef.current.onboarding, reminderTime: p.reminderTime, savedAt: Date.now(),
        }));
      }
    },
    refreshPushStatus,
    enablePushReminders,
    setLearningPrefs: (p) => {
      patch((s) => ({ ...s, learningPrefs: { ...s.learningPrefs, ...p } }));
      queuePrefs({ learning: p });
    },
    setAccessibility: (p) => {
      if (typeof p.reducedMotion === 'boolean') {
        // In-app toggle wins over the OS preference from now on.
        reducedMotionExplicit.current = true;
        writeDraft(reducedMotionKey, p.reducedMotion ? '1' : '0');
      }
      if (p.appLanguage === 'id' || p.appLanguage === 'en') {
        languageExplicit.current = true;
        setAppLanguage(p.appLanguage);
        setCurrentLanguage(p.appLanguage);
        writeDraft(appLanguageKey, p.appLanguage);
      }
      patch((s) => ({ ...s, accessibility: { ...s.accessibility, ...p } }));
      queuePrefs({ accessibility: p });
    },
    setPrivacy: (p) => {
      patch((s) => ({ ...s, privacy: { ...s.privacy, ...p } }));
      queuePrefs({ privacy: p });
    },
    setThemeMode: (mode) => {
      patch((s) => ({ ...s, themeMode: mode }));
      queuePrefs({ themeMode: mode });
    },
    setOffline: (offline) => {
      if (!DEMO_MODE) return; // Real connectivity only; no demo switch.
      repository.setOffline(offline);
      patch((s) => ({ ...s, offline }));
    },
    setWritingDraft: (lessonId, text) => {
      patch((s) => ({
        ...s,
        writingDrafts: { ...s.writingDrafts, [lessonId]: text },
        writingDraftStatus: DEMO_MODE ? s.writingDraftStatus
          : { ...s.writingDraftStatus, [lessonId]: 'saving' as const },
      }));
      if (!DEMO_MODE) {
        const owner = stateRef.current.user.id;
        if (draftTimers.current[lessonId]) clearTimeout(draftTimers.current[lessonId]);
        draftTimers.current[lessonId] = setTimeout(() => {
          // Never save account A's draft into account B (H-8).
          if (!stateRef.current.session.signedIn || stateRef.current.user.id !== owner) return;
          void enqueueDraftSave(lessonId, text, owner).catch(() => undefined);
        }, 800);
      }
    },
    saveWritingDraftNow: async (lessonId) => {
      if (DEMO_MODE) return;
      if (draftTimers.current[lessonId]) {
        clearTimeout(draftTimers.current[lessonId]);
        delete draftTimers.current[lessonId];
      }
      const owner = stateRef.current.user.id;
      const text = stateRef.current.writingDrafts[lessonId] ?? '';
      await enqueueDraftSave(lessonId, text, owner);
    },
    reportContent: async (id, reason) => {
      if (DEMO_MODE) {
        patch((s) => ({ ...s, reportedContent: [...s.reportedContent, id] }));
        return true;
      }
      try {
        await lessonApi.reportContent(id, reason);
        patch((s) => ({ ...s, reportedContent: [...s.reportedContent, id] }));
        return true;
      } catch (e) {
        showToast(t('reportNotSent', { v0: errorMessage(e) }), 'error');
        return false;
      }
    },
    requestDataExport: async (password) => {
      if (DEMO_MODE) return null;
      // Throws on failure (e.g. 429 one-per-day) so the screen keeps
      // any ready download banner and shows the error (audit S2).
      return userApi.requestDataExport(password);
    },
    deleteAccountData: async (password) => {
      if (DEMO_MODE) {
        repository.setOffline(false);
        setState(demoState());
        return { ok: true };
      }
      if (!password) {
        return { ok: false, error: t('enterYourPasswordToDeleteYourAccount') };
      }
      try {
        await userApi.deleteAccount(password);
        setAnalyticsConsent(false);
        setPendingPushToken(null);
        clearPendingWork();
        clearDraft(onboardingDraftKey);
        clearDraft(bootstrapSnapshotKey);
        setState((s) => ({
          ...emptyState(), bootStatus: 'signed-out',
          themeMode: s.themeMode, accessibility: s.accessibility,
          sessionNotice: t('yourAccountAndLearningDataWereDeleted'),
        }));
        return { ok: true };
      } catch (e) {
        // Q34-R3: return the failure so the screen shows it inline
        // next to the form — a toast alone can sit outside the fold,
        // and toast+inline would duplicate the same error.
        const error = errorMessage(e, t('accountDeletionFailed'));
        return { ok: false, error };
      }
    },
    resetDemo: () => {
      if (!DEMO_MODE) {
        refreshBootstrap()
          .then(() => showToast(t('dataRefreshedFromTheServer'), 'info'))
          .catch((e) => showToast(errorMessage(e, t('refreshFailed')), 'error'));
        return;
      }
      repository.setOffline(false);
      setState(demoState());
    },
  }), [applyBootstrap, clearPendingWork, completeSignIn, enablePushReminders, enqueueDraftSave, patch, queuePrefs, refreshAdaptive, refreshBootstrap, refreshPushStatus, retryBootstrap, showToast]);

  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used within AppProvider');
  return value;
}

export function useStrings() {
  // Subscribe to app state so a language change re-renders callers;
  // t() itself reads the current language set by the provider actions.
  useApp();
  return t;
}

/** Async data hook with loading/error/retry for repository calls. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  React.useEffect(() => {
    let alive = true;
    setLoading(true); setError(null);
    loadRef.current()
      .then((result) => { if (alive) { setData(result); setLoading(false); } })
      .catch((e: unknown) => { if (alive) { setError(errorMessage(e)); setLoading(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, retry };
}

export { SKILL_KEYS };
