// Global app state (in-memory demo). All mutations screens perform go
// through these actions so XP/progress/settings/subscription changes are
// visible across screens. Nothing persists across restarts — there is no
// storage dependency in this build (documented honestly in README).
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
  AccessibilityPrefs, AppNotification, AssessmentResult, Conversation,
  HistoryEntry, LearningPrefs, NotificationPrefs, OnboardingAnswers,
  PrivacyPrefs, ProgressState, SessionState, SkillKey, SubscriptionState,
  ThemeMode, UserProfile,
} from '../domain/types';
import { seedConversations, seedHistory, seedUser } from '../data/seed';
import { repository } from '../data/mockRepository';
import { StringKey, strings } from '../i18n/strings';

export interface ToastState { id: number; message: string; kind: 'success' | 'info' | 'error' }

export interface AppState {
  user: UserProfile;
  session: SessionState;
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
  reportedContent: string[];
  toast: ToastState | null;
}

const initialSkills = (): ProgressState['skills'] => [
  { skill: 'speaking', score: 62, trend: [48, 52, 55, 58, 62], evidence: '6 tutor conversations, last feedback 21 Dec.', nextStep: 'Free Talk for 5 minutes today.' },
  { skill: 'listening', score: 58, trend: [44, 49, 51, 55, 58], evidence: 'Airport and voicemail lessons completed.', nextStep: 'Listening Lab: catch action items.' },
  { skill: 'reading', score: 71, trend: [60, 63, 66, 69, 71], evidence: 'Main-idea questions mostly correct.', nextStep: 'Read one B1 article this week.' },
  { skill: 'writing', score: 54, trend: [40, 45, 47, 51, 54], evidence: 'Two guided drafts with revisions.', nextStep: 'Write a polite request email.' },
  { skill: 'vocabulary', score: 66, trend: [52, 57, 60, 63, 66], evidence: 'Saved words reviewed in quizzes.', nextStep: 'Save and review 5 new words.' },
  { skill: 'grammar', score: 60, trend: [46, 50, 54, 57, 60], evidence: 'Skill check 80/100 on 20 Dec.', nextStep: 'Present perfect vs past simple.' },
  { skill: 'pronunciation', score: 57, trend: [42, 47, 50, 54, 57], evidence: 'Phrase practice clarity improving.', nextStep: 'Practise polite-request intonation.' },
];

const initialState = (): AppState => ({
  user: { ...seedUser },
  session: {
    signedIn: false, email: null, expiresAt: null,
    devices: [
      { id: 'dev-1', name: 'This device (demo)', lastActive: 'Now', current: true },
      { id: 'dev-2', name: 'Android phone', lastActive: '2 days ago', current: false },
    ],
  },
  onboarding: { goals: [], experience: '', dailyMinutes: 10, interests: [], notificationsChoice: null, microphoneChoice: null, completed: false },
  progress: {
    xp: 1240, xpGoal: 1820, gems: 420, streakDays: 12, minutesToday: 6,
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
    skills: initialSkills(),
  },
  savedVocabularyIds: ['v-confident', 'v-schedule'],
  bookmarkedLessonIds: [],
  subscription: {
    planId: 'free', status: 'free', renewalDate: null, billingSource: 'None (Free plan)',
    usage: { tutorMinutesUsed: 7, tutorMinutesLimit: 10, voiceMinutesUsed: 4, voiceMinutesLimit: 10, assessmentsUsed: 1, assessmentsLimit: 3, resetDate: '2027-01-01' },
    invoices: [],
  },
  conversations: [...seedConversations],
  history: [...seedHistory],
  assessmentResults: [],
  notifications: [
    { id: 'n1', title: 'Your daily goal is close', body: '6 of 10 minutes done. One short lesson finishes today.', at: 'Today, 08:00', read: false, kind: 'reminder' },
    { id: 'n2', title: 'New recommendation', body: 'Grammar Essentials matches your recent skill check.', at: 'Yesterday', read: false, kind: 'recommendation' },
  ],
  notificationPrefs: { reminders: true, recommendations: true, subscription: true, productUpdates: false, reminderTime: '08:00' },
  learningPrefs: { dailyGoalMinutes: 10, topics: ['Daily life', 'Career'], targetAccent: 'American', correctionStyle: 'balanced', difficulty: 'B1' },
  accessibility: { appLanguage: 'en', learningLanguage: 'English', subtitles: true, textScale: 1, reducedMotion: false, captions: true, audioSpeed: 1 },
  privacy: { analyticsConsent: false, recordingRetention: 'session-only', aiProcessingConsent: true, marketingConsent: false },
  themeMode: 'system',
  offline: false,
  writingDrafts: {},
  reportedContent: [],
  toast: null,
});

export interface AppActions {
  showToast: (message: string, kind?: ToastState['kind']) => void;
  dismissToast: () => void;
  setOnboarding: (patch: Partial<OnboardingAnswers>) => void;
  signIn: (email: string, name?: string) => void;
  signOut: () => void;
  revokeDevice: (id: string) => void;
  updateUser: (patch: Partial<UserProfile>) => void;
  addXp: (amount: number, minutes: number) => void;
  completeLesson: (lessonId: string, xp: number, minutes: number, title: string) => boolean;
  setLessonStep: (lessonId: string, step: number) => void;
  toggleSavedVocabulary: (id: string) => void;
  toggleBookmark: (lessonId: string) => void;
  bumpSkill: (skill: SkillKey, delta: number) => void;
  addConversation: (conversation: Conversation) => void;
  addHistory: (entry: Omit<HistoryEntry, 'id' | 'date'>) => void;
  addAssessmentResult: (result: AssessmentResult) => void;
  setPlan: (planId: string) => void;
  cancelSubscription: () => void;
  restorePurchase: () => boolean;
  useTutorMinutes: (minutes: number, voice: boolean) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  setNotificationPrefs: (patch: Partial<NotificationPrefs>) => void;
  setLearningPrefs: (patch: Partial<LearningPrefs>) => void;
  setAccessibility: (patch: Partial<AccessibilityPrefs>) => void;
  setPrivacy: (patch: Partial<PrivacyPrefs>) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setOffline: (offline: boolean) => void;
  setWritingDraft: (lessonId: string, text: string) => void;
  reportContent: (id: string) => void;
  deleteAccountData: () => void;
  resetDemo: () => void;
}

const AppContext = createContext<{ state: AppState; actions: AppActions } | null>(null);

let uidCounter = 100;
export const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(uidCounter += 1)}`;
const today = () => new Date().toISOString().slice(0, 10);

export function AppProvider({ children }: React.PropsWithChildren) {
  const [state, setState] = useState<AppState>(initialState);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const patch = useCallback((fn: (s: AppState) => AppState) => setState(fn), []);

  const actions = useMemo<AppActions>(() => ({
    showToast: (message, kind = 'success') => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      patch((s) => ({ ...s, toast: { id: Date.now(), message, kind } }));
      toastTimer.current = setTimeout(() => patch((s) => ({ ...s, toast: null })), 3200);
    },
    dismissToast: () => patch((s) => ({ ...s, toast: null })),
    setOnboarding: (p) => patch((s) => ({
      ...s, onboarding: { ...s.onboarding, ...p },
      learningPrefs: p.dailyMinutes ? { ...s.learningPrefs, dailyGoalMinutes: p.dailyMinutes } : s.learningPrefs,
    })),
    signIn: (email, name) => patch((s) => ({
      ...s,
      user: { ...s.user, email, name: name ?? s.user.name, avatarInitials: (name ?? s.user.name).split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() },
      session: { ...s.session, signedIn: true, email, expiresAt: 'Session valid for this demo run' },
    })),
    signOut: () => patch((s) => ({ ...s, session: { ...s.session, signedIn: false, email: null, expiresAt: null } })),
    revokeDevice: (id) => patch((s) => ({ ...s, session: { ...s.session, devices: s.session.devices.filter((d) => d.id !== id) } })),
    updateUser: (p) => patch((s) => ({ ...s, user: { ...s.user, ...p } })),
    addXp: (amount, minutes) => patch((s) => ({
      ...s,
      progress: { ...s.progress, xp: s.progress.xp + amount, minutesToday: s.progress.minutesToday + minutes },
    })),
    completeLesson: (lessonId, xp, minutes, title) => {
      let firstTime = false;
      patch((s) => {
        firstTime = !s.progress.completedLessonIds.includes(lessonId);
        return {
          ...s,
          progress: {
            ...s.progress,
            xp: s.progress.xp + (firstTime ? xp : Math.round(xp / 4)),
            minutesToday: s.progress.minutesToday + minutes,
            completedLessonIds: firstTime ? [...s.progress.completedLessonIds, lessonId] : s.progress.completedLessonIds,
            inProgressLessonId: s.progress.inProgressLessonId === lessonId ? null : s.progress.inProgressLessonId,
          },
          history: [{ id: uid('h'), date: today(), title, type: 'lesson' as const, durationMinutes: minutes, scoreLabel: 'Completed', xpEarned: firstTime ? xp : Math.round(xp / 4), lessonId }, ...s.history],
        };
      });
      return firstTime;
    },
    setLessonStep: (lessonId, step) => patch((s) => ({
      ...s, progress: { ...s.progress, inProgressLessonId: lessonId, lessonStep: { ...s.progress.lessonStep, [lessonId]: step } },
    })),
    toggleSavedVocabulary: (id) => patch((s) => ({
      ...s, savedVocabularyIds: s.savedVocabularyIds.includes(id) ? s.savedVocabularyIds.filter((v) => v !== id) : [...s.savedVocabularyIds, id],
    })),
    toggleBookmark: (lessonId) => patch((s) => ({
      ...s, bookmarkedLessonIds: s.bookmarkedLessonIds.includes(lessonId) ? s.bookmarkedLessonIds.filter((v) => v !== lessonId) : [...s.bookmarkedLessonIds, lessonId],
    })),
    bumpSkill: (skill, delta) => patch((s) => ({
      ...s,
      progress: { ...s.progress, skills: s.progress.skills.map((sk) => sk.skill === skill ? { ...sk, score: Math.max(0, Math.min(100, sk.score + delta)) } : sk) },
    })),
    addConversation: (conversation) => patch((s) => ({ ...s, conversations: [conversation, ...s.conversations] })),
    addHistory: (entry) => patch((s) => ({ ...s, history: [{ ...entry, id: uid('h'), date: today() }, ...s.history] })),
    addAssessmentResult: (result) => patch((s) => ({
      ...s,
      assessmentResults: [result, ...s.assessmentResults],
      user: result.typeId === 'placement' || result.typeId === 'periodic-review' ? { ...s.user, estimatedLevel: result.estimatedLevel } : s.user,
      subscription: { ...s.subscription, usage: { ...s.subscription.usage, assessmentsUsed: s.subscription.usage.assessmentsUsed + 1 } },
    })),
    setPlan: (planId) => patch((s) => {
      const pro = planId !== 'free';
      return {
        ...s,
        subscription: {
          planId, status: pro ? 'active' : 'free',
          renewalDate: pro ? (planId === 'pro-annual' ? '2027-12-23' : '2027-01-23') : null,
          billingSource: pro ? 'Demo checkout (no payment processed)' : 'None (Free plan)',
          usage: {
            ...s.subscription.usage,
            tutorMinutesLimit: pro ? 300 : 10, voiceMinutesLimit: pro ? 300 : 10, assessmentsLimit: pro ? 30 : 3,
          },
          invoices: pro ? [{ id: uid('inv'), date: today(), amountLabel: planId === 'pro-annual' ? '$59.99 (demo)' : '$9.99 (demo)', status: 'Demo receipt' }, ...s.subscription.invoices] : s.subscription.invoices,
        },
        notifications: [{ id: uid('n'), title: pro ? 'Pro is active (demo)' : 'You are on Free', body: pro ? 'All courses and full voice sessions are unlocked in this demo.' : 'Core courses remain available.', at: 'Just now', read: false, kind: 'subscription' as const }, ...s.notifications],
      };
    }),
    cancelSubscription: () => patch((s) => ({
      ...s, subscription: { ...s.subscription, status: 'cancelled' },
    })),
    restorePurchase: () => {
      let restored = false;
      patch((s) => { restored = s.subscription.invoices.length > 0; return s; });
      return restored;
    },
    useTutorMinutes: (minutes, voice) => patch((s) => ({
      ...s,
      subscription: {
        ...s.subscription,
        usage: {
          ...s.subscription.usage,
          tutorMinutesUsed: s.subscription.usage.tutorMinutesUsed + minutes,
          voiceMinutesUsed: s.subscription.usage.voiceMinutesUsed + (voice ? minutes : 0),
        },
      },
    })),
    markNotificationRead: (id) => patch((s) => ({ ...s, notifications: s.notifications.map((n) => n.id === id ? { ...n, read: true } : n) })),
    markAllNotificationsRead: () => patch((s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) })),
    setNotificationPrefs: (p) => patch((s) => ({ ...s, notificationPrefs: { ...s.notificationPrefs, ...p } })),
    setLearningPrefs: (p) => patch((s) => ({ ...s, learningPrefs: { ...s.learningPrefs, ...p } })),
    setAccessibility: (p) => patch((s) => ({ ...s, accessibility: { ...s.accessibility, ...p } })),
    setPrivacy: (p) => patch((s) => ({ ...s, privacy: { ...s.privacy, ...p } })),
    setThemeMode: (mode) => patch((s) => ({ ...s, themeMode: mode })),
    setOffline: (offline) => { repository.setOffline(offline); patch((s) => ({ ...s, offline })); },
    setWritingDraft: (lessonId, text) => patch((s) => ({ ...s, writingDrafts: { ...s.writingDrafts, [lessonId]: text } })),
    reportContent: (id) => patch((s) => ({ ...s, reportedContent: [...s.reportedContent, id] })),
    deleteAccountData: () => { repository.setOffline(false); setState(initialState()); },
    resetDemo: () => { repository.setOffline(false); setState(initialState()); },
  }), [patch]);

  const value = useMemo(() => ({ state, actions }), [state, actions]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used within AppProvider');
  return value;
}

export function useStrings() {
  const { state } = useApp();
  const dict = strings[state.accessibility.appLanguage];
  return (key: StringKey) => dict[key];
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
      .catch((e: unknown) => { if (alive) { setError(e instanceof Error ? e.message : 'Something went wrong.'); setLoading(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, retry };
}
