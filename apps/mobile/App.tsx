// LERIVO app shell: typed per-tab navigation stacks (no navigation
// library), 5 bottom tabs, Android back handling, immersive flows.
// Web preview deep links (?screen=home&theme=dark) exist for design
// review/screenshots and are honoured ONLY in the explicit demo build
// (EXPO_PUBLIC_DEMO_MODE=1); API builds never seed preview data.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Image, Platform, StatusBar, Text, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import Ionicons from '@expo/vector-icons/Ionicons';
// Direct per-weight subpath imports: the package index re-exports
// every weight/italic, which Metro then bundles as font assets even
// though only these eight are loaded below.
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Inter_800ExtraBold } from '@expo-google-fonts/inter/800ExtraBold';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { noteScreenChange } from './src/components/pressable';
import { AppProvider, useApp } from './src/state/AppContext';
import { AppText, Gradient, Illustration, LogoMark, OfflineBanner, ToastHost } from './src/components/ui';
import { Pressable, webColumnStyle } from './src/components/pressable';
import { warmUpApi } from './src/data/httpClient';
import { registerServiceWorker } from './src/data/serviceWorker';
import { DEMO_MODE } from './src/data/index';
import { FONT_GATE_TIMEOUT_MS, fontGateState } from './src/data/startupGate';
import { BottomNav } from './src/components/BottomNav';
import {
  IMMERSIVE_ROUTES, Navigation, Route, TAB_ROOTS, TabId,
} from './src/navigation/routes';
import { hashToRoute, HashLocation, normalizeHash, routeToHash } from './src/navigation/webHash';
import {
  OnboardingDailyScreen, OnboardingExperienceScreen, OnboardingGoalScreen,
  OnboardingInterestsScreen, OnboardingMicrophoneScreen, OnboardingNotificationsScreen,
  OnboardingPlanScreen, SplashScreen, WelcomeScreen,
} from './src/screens/onboarding';
import {
  CreateAccountScreen, ForgotPasswordScreen, ResetPasswordScreen,
  SessionSecurityScreen, SignInScreen, SocialSignInScreen, VerifyEmailScreen,
} from './src/screens/auth';
import {
  CourseCatalogScreen, CourseDetailScreen, GrammarLessonScreen, HomeScreen,
  LearningPathScreen, LessonCompleteScreen, LessonContentScreen,
  LessonOverviewScreen, ListeningLessonScreen, ReadingLessonScreen,
  VocabularyDetailScreen, WritingLessonScreen,
} from './src/screens/homeLearn';
import { VocabularyReviewScreen } from './src/screens/adaptive';
import {
  ConversationSetupScreen, PronunciationScreen, RoleplayScreen,
  TextConversationScreen, TutorErrorScreen, TutorHomeScreen, VoiceActiveScreen,
  VoiceProcessingScreen, VoiceReadyScreen, VoiceResultsScreen,
} from './src/screens/tutor';
import {
  AnswerReviewScreen, AssessmentCenterScreen, AssessmentInstructionsScreen,
  AssessmentPauseScreen, AssessmentQuestionScreen, AssessmentResultScreen,
} from './src/screens/assessment';
import {
  CancellationScreen, CheckoutScreen, PaymentProcessingScreen,
  PlanComparisonScreen, PlanOverviewScreen, SubscriptionManageScreen,
  UsageQuotaScreen,
} from './src/screens/subscription';
import {
  AppearanceScreen, EditProfileScreen, HelpSupportScreen, LanguageAccessibilityScreen,
  LearningHistoryScreen, LearningPreferencesScreen, LegalDocScreen,
  MilestonesScreen, NotificationsScreen, PrivacyDataScreen, ProfileOverviewScreen,
  ProgressOverviewScreen, SignOutDeleteScreen, SkillDetailScreen,
} from './src/screens/progressProfile';
import { t, tPhrase } from './src/i18n/strings';
import { addNotificationTapListener, lastNotificationTap } from './src/data/push';
import { ParsedNotificationPayload, routeForDeepLink } from './src/data/pushCore';
import { trackAnalyticsEvent } from './src/data/analytics';


/** Web-only preview routes for design review screenshots. */
function previewRoute(): { route: Route; tab: TabId; main: boolean; theme?: 'light' | 'dark' } | null {
  if (!DEMO_MODE || Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const screen = params.get('screen');
  if (!screen) return null;
  const theme = params.get('theme') === 'dark' ? 'dark' : params.get('theme') === 'light' ? 'light' : undefined;
  const setup = {
    modeId: 'free-talk', scenarioId: 's-free-day', difficulty: 'B1' as const,
    style: 'guided' as const, voice: 'Warm', accent: 'American',
    correction: 'balanced' as const, durationMinutes: 5,
  };
  const map: Record<string, { route: Route; tab: TabId; main: boolean }> = {
    welcome: { route: { name: 'Welcome' }, tab: 'home', main: false },
    onboarding: { route: { name: 'OnboardingGoal' }, tab: 'home', main: false },
    signin: { route: { name: 'SignIn' }, tab: 'home', main: false },
    home: { route: { name: 'Home' }, tab: 'home', main: true },
    learn: { route: { name: 'CourseCatalog' }, tab: 'learn', main: true },
    course: { route: { name: 'CourseDetail', courseId: 'c-everyday' }, tab: 'learn', main: true },
    lesson: { route: { name: 'LessonContent', lessonId: 'l-daily-1' }, tab: 'learn', main: true },
    tutor: { route: { name: 'TutorHome' }, tab: 'tutor', main: true },
    voice: { route: { name: 'VoiceReady', setup }, tab: 'tutor', main: true },
    assessment: { route: { name: 'AssessmentCenter' }, tab: 'progress', main: true },
    plans: { route: { name: 'PlanOverview' }, tab: 'profile', main: true },
    progress: { route: { name: 'ProgressOverview' }, tab: 'progress', main: true },
    profile: { route: { name: 'ProfileOverview' }, tab: 'profile', main: true },
    appearance: { route: { name: 'Appearance' }, tab: 'profile', main: true },
  };
  const found = map[screen];
  if (found) return { ...found, theme };
  // Generic design-review deep link: ?screen=<RouteName> for every
  // catalog screen A1–G13, with demo seed params where a route needs one.
  const transcript = 'I had a busy week. I finished a big project on Tuesday, and this weekend I am going to practise speaking with a friend.';
  const routes: Record<string, Route> = {
    Splash: { name: 'Splash' }, Welcome: { name: 'Welcome' },
    OnboardingGoal: { name: 'OnboardingGoal' }, OnboardingExperience: { name: 'OnboardingExperience' },
    OnboardingDaily: { name: 'OnboardingDaily' }, OnboardingInterests: { name: 'OnboardingInterests' },
    OnboardingPlan: { name: 'OnboardingPlan' }, OnboardingNotifications: { name: 'OnboardingNotifications' },
    OnboardingMicrophone: { name: 'OnboardingMicrophone' },
    SignIn: { name: 'SignIn' }, CreateAccount: { name: 'CreateAccount' },
    VerifyEmail: { name: 'VerifyEmail', email: 'alex@example.com' },
    ForgotPassword: { name: 'ForgotPassword' },
    ResetPassword: { name: 'ResetPassword', email: 'alex@example.com' },
    SocialSignIn: { name: 'SocialSignIn' }, SessionSecurity: { name: 'SessionSecurity' },
    Home: { name: 'Home' }, LearningPath: { name: 'LearningPath' },
    CourseCatalog: { name: 'CourseCatalog' }, CourseDetail: { name: 'CourseDetail', courseId: 'c-everyday' },
    LessonOverview: { name: 'LessonOverview', lessonId: 'l-daily-2' },
    LessonContent: { name: 'LessonContent', lessonId: 'l-daily-1' },
    VocabularyDetail: { name: 'VocabularyDetail', vocabularyId: 'v-confident' },
    VocabularyReview: { name: 'VocabularyReview' },
    GrammarLesson: { name: 'GrammarLesson', lessonId: 'l-grammar-1' },
    ListeningLesson: { name: 'ListeningLesson', lessonId: 'l-listen-1' },
    ReadingLesson: { name: 'ReadingLesson', lessonId: 'l-read-1' },
    WritingLesson: { name: 'WritingLesson', lessonId: 'l-write-1' },
    LessonComplete: { name: 'LessonComplete', lessonId: 'l-daily-1', xpEarned: 40 },
    TutorHome: { name: 'TutorHome' }, ConversationSetup: { name: 'ConversationSetup', modeId: 'free-talk' },
    TextConversation: { name: 'TextConversation', setup },
    VoiceReady: { name: 'VoiceReady', setup }, VoiceActive: { name: 'VoiceActive', setup },
    VoiceProcessing: { name: 'VoiceProcessing', setup, transcript, durationSeconds: 184 },
    VoiceResults: { name: 'VoiceResults', setup, transcript, durationSeconds: 184 },
    Roleplay: { name: 'Roleplay', scenarioId: 's-role-cafe' },
    Pronunciation: { name: 'Pronunciation' }, TutorError: { name: 'TutorError', reason: 'network' },
    AssessmentCenter: { name: 'AssessmentCenter' },
    AssessmentInstructions: { name: 'AssessmentInstructions', typeId: 'placement' },
    AssessmentQuestion: { name: 'AssessmentQuestion', typeId: 'placement' },
    AssessmentPause: { name: 'AssessmentPause', typeId: 'placement' },
    AssessmentResult: { name: 'AssessmentResult', resultId: 'preview-result' },
    AnswerReview: { name: 'AnswerReview', resultId: 'preview-result' },
    PlanOverview: { name: 'PlanOverview' }, PlanComparison: { name: 'PlanComparison' },
    Checkout: { name: 'Checkout', planId: 'premium-annual' },
    PaymentProcessing: { name: 'PaymentProcessing', planId: 'premium-annual', outcome: 'success' },
    SubscriptionManage: { name: 'SubscriptionManage' }, Cancellation: { name: 'Cancellation' },
    UsageQuota: { name: 'UsageQuota' },
    ProgressOverview: { name: 'ProgressOverview' }, SkillDetail: { name: 'SkillDetail', skill: 'speaking' },
    LearningHistory: { name: 'LearningHistory' }, Milestones: { name: 'Milestones' },
    ProfileOverview: { name: 'ProfileOverview' }, EditProfile: { name: 'EditProfile' },
    LearningPreferences: { name: 'LearningPreferences' }, Appearance: { name: 'Appearance' },
    LanguageAccessibility: { name: 'LanguageAccessibility' }, Notifications: { name: 'Notifications' },
    PrivacyData: { name: 'PrivacyData' }, HelpSupport: { name: 'HelpSupport' },
    SignOutDelete: { name: 'SignOutDelete' }, LegalDoc: { name: 'LegalDoc', doc: 'privacy' },
  };
  const route = routes[screen];
  if (!route) return null;
  const authPhase = /^(Splash|Welcome|Onboarding|SignIn|CreateAccount|VerifyEmail|ForgotPassword|ResetPassword|SocialSignIn)/.test(screen);
  const tab: TabId = /^(Tutor|Conversation|Text|Voice|Roleplay|Pronunciation)/.test(screen) ? 'tutor'
    : /^(Assessment|Answer|Progress|Skill|LearningHistory|Milestones)/.test(screen) ? 'progress'
    : /^(Plan|Checkout|Payment|Subscription|Cancellation|Usage|Profile|Edit|LearningPreferences|Appearance|Language|Notifications|Privacy|Help|SignOut|Legal|Session)/.test(screen) ? 'profile'
    : /^(LearningPath|Course|Lesson|Vocabulary|Grammar|Listening|Reading|Writing)/.test(screen) ? 'learn'
    : 'home';
  return { route, tab, main: !authPhase, theme };
}

function renderRoute(route: Route, nav: Navigation): React.ReactNode {
  switch (route.name) {
    case 'Splash': return <SplashScreen nav={nav} />;
    case 'Welcome': return <WelcomeScreen nav={nav} />;
    case 'OnboardingGoal': return <OnboardingGoalScreen nav={nav} />;
    case 'OnboardingExperience': return <OnboardingExperienceScreen nav={nav} />;
    case 'OnboardingDaily': return <OnboardingDailyScreen nav={nav} />;
    case 'OnboardingInterests': return <OnboardingInterestsScreen nav={nav} />;
    case 'OnboardingPlan': return <OnboardingPlanScreen nav={nav} />;
    case 'OnboardingNotifications': return <OnboardingNotificationsScreen nav={nav} />;
    case 'OnboardingMicrophone': return <OnboardingMicrophoneScreen nav={nav} />;
    case 'SignIn': return <SignInScreen nav={nav} />;
    case 'CreateAccount': return <CreateAccountScreen nav={nav} />;
    case 'VerifyEmail': return <VerifyEmailScreen nav={nav} email={route.email} />;
    case 'ForgotPassword': return <ForgotPasswordScreen nav={nav} />;
    case 'ResetPassword': return <ResetPasswordScreen nav={nav} email={route.email} />;
    case 'SocialSignIn': return <SocialSignInScreen nav={nav} />;
    case 'SessionSecurity': return <SessionSecurityScreen nav={nav} />;
    case 'Home': return <HomeScreen nav={nav} />;
    case 'LearningPath': return <LearningPathScreen nav={nav} />;
    case 'CourseCatalog': return <CourseCatalogScreen nav={nav} />;
    case 'CourseDetail': return <CourseDetailScreen nav={nav} courseId={route.courseId} />;
    case 'LessonOverview': return <LessonOverviewScreen nav={nav} lessonId={route.lessonId} />;
    case 'LessonContent': return <LessonContentScreen nav={nav} lessonId={route.lessonId} />;
    case 'VocabularyDetail': return <VocabularyDetailScreen nav={nav} vocabularyId={route.vocabularyId} />;
    case 'VocabularyReview': return <VocabularyReviewScreen nav={nav} />;
    case 'GrammarLesson': return <GrammarLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'ListeningLesson': return <ListeningLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'ReadingLesson': return <ReadingLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'WritingLesson': return <WritingLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'LessonComplete': return <LessonCompleteScreen nav={nav} lessonId={route.lessonId} xpEarned={route.xpEarned} scorePercent={route.scorePercent} />;
    case 'TutorHome': return <TutorHomeScreen nav={nav} />;
    case 'ConversationSetup': return <ConversationSetupScreen nav={nav} modeId={route.modeId} />;
    case 'TextConversation': return <TextConversationScreen nav={nav} setup={route.setup} conversationId={route.conversationId} />;
    case 'VoiceReady': return <VoiceReadyScreen nav={nav} setup={route.setup} />;
    case 'VoiceActive': return <VoiceActiveScreen nav={nav} setup={route.setup} />;
    case 'VoiceProcessing': return <VoiceProcessingScreen nav={nav} setup={route.setup} transcript={route.transcript} durationSeconds={route.durationSeconds} sessionId={route.sessionId} />;
    case 'VoiceResults': return <VoiceResultsScreen nav={nav} setup={route.setup} transcript={route.transcript} durationSeconds={route.durationSeconds} sessionId={route.sessionId} />;
    case 'Roleplay': return <RoleplayScreen nav={nav} scenarioId={route.scenarioId} />;
    case 'Pronunciation': return <PronunciationScreen nav={nav} phrase={route.phrase} focus={route.focus} level={route.level} />;
    case 'TutorError': return <TutorErrorScreen nav={nav} reason={route.reason} />;
    case 'AssessmentCenter': return <AssessmentCenterScreen nav={nav} />;
    case 'AssessmentInstructions': return <AssessmentInstructionsScreen nav={nav} typeId={route.typeId} />;
    case 'AssessmentQuestion': return <AssessmentQuestionScreen nav={nav} typeId={route.typeId} />;
    case 'AssessmentPause': return <AssessmentPauseScreen nav={nav} typeId={route.typeId} />;
    case 'AssessmentResult': return <AssessmentResultScreen nav={nav} resultId={route.resultId} />;
    case 'AnswerReview': return <AnswerReviewScreen nav={nav} resultId={route.resultId} />;
    case 'PlanOverview': return <PlanOverviewScreen nav={nav} />;
    case 'PlanComparison': return <PlanComparisonScreen nav={nav} />;
    case 'Checkout': return <CheckoutScreen nav={nav} planId={route.planId} />;
    case 'PaymentProcessing': return <PaymentProcessingScreen nav={nav} planId={route.planId} outcome={route.outcome} />;
    case 'SubscriptionManage': return <SubscriptionManageScreen nav={nav} />;
    case 'Cancellation': return <CancellationScreen nav={nav} />;
    case 'UsageQuota': return <UsageQuotaScreen nav={nav} />;
    case 'ProgressOverview': return <ProgressOverviewScreen nav={nav} />;
    case 'SkillDetail': return <SkillDetailScreen nav={nav} skill={route.skill} />;
    case 'LearningHistory': return <LearningHistoryScreen nav={nav} />;
    case 'Milestones': return <MilestonesScreen nav={nav} />;
    case 'ProfileOverview': return <ProfileOverviewScreen nav={nav} />;
    case 'EditProfile': return <EditProfileScreen nav={nav} />;
    case 'LearningPreferences': return <LearningPreferencesScreen nav={nav} />;
    case 'Appearance': return <AppearanceScreen nav={nav} />;
    case 'LanguageAccessibility': return <LanguageAccessibilityScreen nav={nav} />;
    case 'Notifications': return <NotificationsScreen nav={nav} />;
    case 'PrivacyData': return <PrivacyDataScreen nav={nav} />;
    case 'HelpSupport': return <HelpSupportScreen nav={nav} />;
    case 'SignOutDelete': return <SignOutDeleteScreen nav={nav} />;
    case 'LegalDoc': return <LegalDocScreen nav={nav} doc={route.doc} />;
    default: {
      const exhaustive: never = route;
      throw new Error(`Unknown route ${JSON.stringify(exhaustive)}`);
    }
  }
}

function AppShell() {
  const { theme, setMode } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const { state, actions } = useApp();
  // Bootstrap theme preference applies on restart (audit G8): the
  // provider starts at 'light' (Juragan 24 Dec), then follows the
  // saved manual preference.
  useEffect(() => { setMode(state.themeMode); }, [state.themeMode, setMode]);
  const preview = useMemo(previewRoute, []);
  // Web hash routing (browser Back + refresh restore). Native and the
  // demo design-review preview never touch the URL.
  const isWeb = Platform.OS === 'web' && typeof window !== 'undefined' && !preview;
  const initialHash = useMemo(
    () => {
      if (!isWeb) return null;
      // QA29 S8: a bogus hash is replaced immediately, never left
      // in the URL while Welcome renders.
      const normalized = normalizeHash(window.location.hash);
      if (normalized) window.history.replaceState(null, '', normalized);
      return hashToRoute(window.location.hash);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const pendingMainRef = useRef<HashLocation | null>(
    initialHash?.phase === 'main' ? initialHash : null,
  );
  const replaceNextRef = useRef(false);
  const firstSyncRef = useRef(true);
  const historyDepthRef = useRef(0);
  const [phase, setPhase] = useState<'auth' | 'main'>(preview?.main ? 'main' : 'auth');
  const [authStack, setAuthStack] = useState<Route[]>(() => {
    if (preview && !preview.main) return [preview.route];
    // Refresh on a specific auth screen (e.g. SignIn) stays there,
    // with Welcome underneath for the in-app back button.
    if (initialHash?.phase === 'auth' && initialHash.route.name !== 'Welcome') {
      return [{ name: 'Welcome' }, initialHash.route];
    }
    return [{ name: 'Splash' }];
  });
  const [activeTab, setActiveTab] = useState<TabId>(preview?.tab ?? 'home');
  const [tabStacks, setTabStacks] = useState<Record<TabId, Route[]>>(() => {
    const stacks: Record<TabId, Route[]> = {
      home: [TAB_ROOTS.home], learn: [TAB_ROOTS.learn], tutor: [TAB_ROOTS.tutor],
      progress: [TAB_ROOTS.progress], profile: [TAB_ROOTS.profile],
    };
    if (preview?.main) {
      stacks[preview.tab] = preview.route.name === TAB_ROOTS[preview.tab].name
        ? [preview.route] : [TAB_ROOTS[preview.tab], preview.route];
    }
    return stacks;
  });

  useEffect(() => {
    if (preview?.theme) { setMode(preview.theme); actions.setThemeMode(preview.theme); }
    if (preview?.main) actions.signIn('alex@example.com', 'Alex Morgan');
    if (preview) {
      // Design-review seed so result/review/plan screens render real demo
      // content instead of empty states.
      actions.setOnboarding({ goals: ['daily', 'work'], experience: 'intermediate', dailyMinutes: 10, interests: ['Daily life', 'Career'] });
      actions.addAssessmentResult({
        id: 'preview-result', typeId: 'placement', completedAt: '2026-12-20',
        scorePercent: 80, estimatedLevel: 'B1',
        skillScores: { grammar: 82, vocabulary: 78, listening: 74, reading: 86 },
        answers: [
          { questionId: 'aq1', value: 'goes', correct: true, pointsEarned: 10 },
          { questionId: 'aq2', value: 'since', correct: true, pointsEarned: 10 },
          { questionId: 'aq3', value: 'schedule', correct: true, pointsEarned: 10 },
          { questionId: 'aq4', value: 'quiet', correct: false, pointsEarned: 0 },
          { questionId: 'aq8', value: 'had', correct: true, pointsEarned: 10 },
        ],
        strengths: [t('presentSimpleAndConditionalsAreSolid'), t('readingForMainIdeasIsAStrength')],
        priorities: [t('vocabularyPrecisionPoliteVsQuiet'), t('listeningDetailUnderTimePressure')],
      });
      if (preview.route.name === 'SubscriptionManage' || preview.route.name === 'Cancellation') {
        actions.setPlan('premium-annual');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stack = phase === 'auth' ? authStack : tabStacks[activeTab];
  const route = stack[stack.length - 1];
  // PF01: arm the press guard on every screen change so the tail of
  // a double-tap cannot activate the new screen's controls.
  useEffect(() => { noteScreenChange(); }, [phase, activeTab, route.name]);
  // Audit 71 A3: on web, moving to a new screen moves keyboard/SR
  // focus to the screen heading instead of dropping it on <body>.
  // First render is exempt (no focus steal on load).
  const focusFirstRenderRef = useRef(true);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
    if (focusFirstRenderRef.current) { focusFirstRenderRef.current = false; return undefined; }
    const id = window.setTimeout(() => {
      const heading = document.querySelector<HTMLElement>('[role="heading"]');
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(id);
  }, [phase, activeTab, route.name]);
  // Document language follows the UI language (audit 71 C2).
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.lang = state.accessibility.appLanguage;
    }
  }, [state.accessibility.appLanguage]);

  const setStack = useCallback((updater: (s: Route[]) => Route[]) => {
    if (phase === 'auth') setAuthStack(updater);
    else setTabStacks((all) => ({ ...all, [activeTab]: updater(all[activeTab]) }));
  }, [phase, activeTab]);

  const nav = useMemo<Navigation>(() => ({
    navigate: (next) => setStack((s) => [...s, next]),
    replace: (next) => { replaceNextRef.current = true; setStack((s) => [...s.slice(0, -1), next]); },
    goBack: () => {
      // On web, in-app back and browser Back share one history.
      if (isWeb && stack.length > 1 && historyDepthRef.current > 0) {
        window.history.back();
        return;
      }
      setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
    },
    switchTab: (tab) => { setPhase('main'); setActiveTab(tab); },
    resetToTab: (tab, next) => {
      setPhase('main');
      setActiveTab(tab);
      setTabStacks((all) => ({
        ...all,
        [tab]: next && next.name !== TAB_ROOTS[tab].name ? [TAB_ROOTS[tab], next] : [TAB_ROOTS[tab]],
      }));
    },
    enterApp: () => {
      replaceNextRef.current = true;
      setPhase('main');
      const pending = pendingMainRef.current;
      pendingMainRef.current = null;
      const stacks: Record<TabId, Route[]> = {
        home: [TAB_ROOTS.home], learn: [TAB_ROOTS.learn], tutor: [TAB_ROOTS.tutor],
        progress: [TAB_ROOTS.progress], profile: [TAB_ROOTS.profile],
      };
      if (pending) {
        // Refresh/deep-link restore: land back on the hashed screen.
        setActiveTab(pending.tab);
        stacks[pending.tab] = pending.route.name === TAB_ROOTS[pending.tab].name
          ? [pending.route] : [TAB_ROOTS[pending.tab], pending.route];
      } else {
        setActiveTab('home');
      }
      setTabStacks(stacks);
    },
    exitToWelcome: () => {
      replaceNextRef.current = true;
      pendingMainRef.current = null;
      setPhase('auth');
      setAuthStack([{ name: 'Welcome' }]);
    },
    canGoBack: stack.length > 1,
  }), [setStack, stack.length, isWeb]);

  // Push-notification taps (docs/bmad/65): only allowlisted deep
  // links navigate (inbox/review/subscription/home). A tap that
  // arrives before sign-in is held and applied once the app is
  // entered; the analytics event fires once, at tap time.
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const navRef = useRef(nav);
  navRef.current = nav;
  const pendingPushLink = useRef<ParsedNotificationPayload | null>(null);
  useEffect(() => {
    const apply = (payload: ParsedNotificationPayload) => {
      const target = routeForDeepLink(payload.deepLink);
      navRef.current.resetToTab(target.tab, { name: target.routeName } as Route);
    };
    const onTap = (payload: ParsedNotificationPayload) => {
      trackAnalyticsEvent('notification_opened', {
        deepLink: payload.deepLink, kind: payload.kind,
      });
      if (phaseRef.current === 'main') apply(payload);
      else pendingPushLink.current = payload;
    };
    const unsubscribe = addNotificationTapListener(onTap);
    void lastNotificationTap().then((payload) => {
      if (payload) onTap(payload);
    });
    return unsubscribe;
  }, []);
  useEffect(() => {
    if (phase !== 'main' || !pendingPushLink.current) return;
    const payload = pendingPushLink.current;
    pendingPushLink.current = null;
    const target = routeForDeepLink(payload.deepLink);
    nav.resetToTab(target.tab, { name: target.routeName } as Route);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) { nav.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [stack.length, nav]);

  // Session expired / signed out while inside the app (refresh-token
  // rejection clears state to bootStatus 'signed-out'): return to
  // Welcome instead of leaving an empty main UI with zeroed data.
  // Demo/preview builds seed their own session and are exempt; the
  // verification-required state is also 'signed-out' but lives in the
  // auth phase, so it never triggers this.
  useEffect(() => {
    if (DEMO_MODE || preview) return;
    if (phase === 'main' && state.bootStatus === 'signed-out') {
      setPhase('auth');
      setAuthStack([{ name: 'Welcome' }]);
      setActiveTab('home');
      setTabStacks({
        home: [TAB_ROOTS.home], learn: [TAB_ROOTS.learn], tutor: [TAB_ROOTS.tutor],
        progress: [TAB_ROOTS.progress], profile: [TAB_ROOTS.profile],
      });
    }
  }, [phase, state.bootStatus, preview]);

  // Mirror the visible screen into the URL hash (web only).
  useEffect(() => {
    if (!isWeb) return;
    const hash = routeToHash(phase, activeTab, route);
    if (!hash) return;
    if (window.location.hash === hash) { firstSyncRef.current = false; replaceNextRef.current = false; return; }
    if (firstSyncRef.current || replaceNextRef.current) {
      window.history.replaceState(null, '', hash);
    } else {
      window.history.pushState(null, '', hash);
      historyDepthRef.current += 1;
    }
    firstSyncRef.current = false;
    replaceNextRef.current = false;
  }, [isWeb, phase, activeTab, route]);

  const bootRef = useRef(state.bootStatus);
  bootRef.current = state.bootStatus;
  const signedInRef = useRef(state.session.signedIn);
  signedInRef.current = state.session.signedIn;
  useEffect(() => {
    if (!isWeb) return undefined;
    const onPop = () => {
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);
      const normalized = normalizeHash(window.location.hash, signedInRef.current);
      if (normalized) {
        window.history.replaceState(null, '', normalized);
        if (signedInRef.current) {
          setPhase('main');
          setActiveTab('home');
          setTabStacks((all) => ({ ...all, home: [TAB_ROOTS.home] }));
        } else {
          setPhase('auth');
          setAuthStack([{ name: 'Welcome' }]);
        }
        return;
      }
      const loc = hashToRoute(window.location.hash);
      if (!loc) return;
      if (loc.phase === 'auth') {
        setPhase('auth');
        setAuthStack(loc.route.name === 'Welcome'
          ? [{ name: 'Welcome' }] : [{ name: 'Welcome' }, loc.route]);
        return;
      }
      if (!signedInRef.current && bootRef.current !== 'ready' && bootRef.current !== 'demo') {
        // Signed out (or session expired): a main hash must not
        // resurrect the app; land on Welcome with an honest hash.
        pendingMainRef.current = null;
        setPhase('auth');
        setAuthStack([{ name: 'Welcome' }]);
        window.history.replaceState(null, '', '#/auth/Welcome');
        return;
      }
      setPhase('main');
      setActiveTab(loc.tab);
      setTabStacks((all) => ({
        ...all,
        [loc.tab]: loc.route.name === TAB_ROOTS[loc.tab].name
          ? [loc.route] : [TAB_ROOTS[loc.tab], loc.route],
      }));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isWeb]);

  const showTabs = phase === 'main' && !IMMERSIVE_ROUTES.has(route.name);

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.canvas }}
      edges={['top', 'left', 'right']}
    >
      <StatusBar
        barStyle={theme.mode === 'dark' ? 'light-content' : 'dark-content'}
        backgroundColor={theme.colors.canvas}
      />
      {/* Web desktop (>=900px): a real two-pane layout — brand panel
          with Leri on the left, the app column (maxWidth 560) on the
          right over a decorated canvas, instead of a phone column
          floating in empty ivory/navy. Phone-width web and native are
          unchanged. Modal/sheet constrain themselves the same way
          (components/ui.tsx) because RN Modal renders outside this
          tree. */}
      {Platform.OS === 'web' && windowWidth >= 900 ? (
        phase === 'main' ? (
          // DT2 (QA29): real desktop layout for the signed-in app —
          // left navigation rail + wide content column. The marketing
          // panel below is auth-only, never repeated on app screens.
          <Gradient
            colors={theme.mode === 'dark'
              ? ['#141033', '#1E1460', '#3B1470']
              : ['#FFF3E4', '#F6EFFF', '#EDE9FE']}
            direction="diagonal" decor style={{ flex: 1, flexDirection: 'row' }}>
            {/* L1: immersive routes hide the rail, like mobile tabs. */}
            {showTabs ? (
            <View style={{
              width: 248, paddingHorizontal: 22, paddingVertical: 30, gap: 10,
            }}>
              <LogoMark size={46} wordmark onDark={theme.mode === 'dark'} />
              <View style={{ height: 14 }} />
              {([
                ['home', 'home-outline', 'tabHome'],
                ['learn', 'book-outline', 'tabLearn'],
                ['tutor', 'mic-outline', 'tabTutor'],
                ['progress', 'stats-chart-outline', 'tabProgress'],
                ['profile', 'person-outline', 'tabProfile'],
              ] as const).map(([tab, icon, labelKey]) => {
                const label = t(labelKey);
                const active = activeTab === tab;
                return (
                  <Pressable key={tab} accessibilityRole="tab" accessibilityLabel={label}
                    accessibilityState={{ selected: active }}
                    onPress={() => nav.switchTab(tab)}
                    style={({ pressed }) => ({
                      flexDirection: 'row', alignItems: 'center', gap: 12,
                      borderRadius: 18, paddingHorizontal: 16, paddingVertical: 13,
                      backgroundColor: active
                        ? (theme.mode === 'dark' ? 'rgba(167,139,250,0.28)' : 'rgba(255,255,255,0.85)')
                        : 'transparent',
                      opacity: pressed ? 0.85 : 1,
                    })}>
                    <Ionicons name={icon} size={21}
                      color={active ? theme.colors.violet : theme.colors.textSecondary} />
                    <AppText variant="bodyMedium"
                      color={theme.mode === 'dark' ? '#EDE9FF' : undefined}
                      style={{ fontWeight: active ? '800' : '600' }}>{label}</AppText>
                  </Pressable>
                );
              })}
              <View style={{ flex: 1 }} />
              <Illustration variant="cloud" width={150} height={118} />
              <AppText variant="caption"
                color={theme.mode === 'dark' ? '#C9C2E8' : 'secondary'}>
                {t('shortDailyLessonsRealConversationPracticeWith')} </AppText>
            </View>
            ) : null}
            <View style={{ flex: 1, alignItems: 'center', paddingVertical: 18, paddingRight: 22, paddingLeft: showTabs ? 0 : 22 }}>
              <View style={[{
                flex: 1, width: '100%', maxWidth: 860, borderRadius: 36, overflow: 'hidden',
                borderWidth: 1,
                borderColor: theme.mode === 'dark' ? 'rgba(167,139,250,0.35)' : 'rgba(221,214,254,0.9)',
                ...theme.shadows.floating,
              }]}>
                <OfflineBanner />
                <View style={{ flex: 1 }}>{renderRoute(route, nav)}</View>
                <ToastHost />
              </View>
            </View>
          </Gradient>
        ) : (
        <Gradient
          colors={theme.mode === 'dark'
            ? ['#141033', '#1E1460', '#3B1470']
            : ['#FFF3E4', '#F6EFFF', '#EDE9FE']}
          direction="diagonal" decor style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{
            width: 380, paddingHorizontal: 44, paddingVertical: 48,
            justifyContent: 'center', gap: 22,
          }}>
            <LogoMark size={54} wordmark onDark={theme.mode === 'dark'} />
            <Illustration variant="welcome" width={300} height={252} />
            <AppText variant="h1" accessibilityRole="header" color={theme.mode === 'dark' ? '#FFFFFF' : undefined}>
              {t('speakEnglishWithConfidence')} </AppText>
            <AppText variant="bodyLarge" color={theme.mode === 'dark' ? '#D8CCFF' : 'secondary'}>
              {t('shortDailyLessonsRealConversationPracticeWithEC99')} </AppText>
            <View style={{ gap: 10 }}>
              {([
                ['mic', t('voicePracticeWithGentleCorrections')],
                ['flame', t('streaksAndXPThatEncourageNeverPunish')],
                ['stats-chart', 'Visible CEFR-aligned progress'],
              ] as const).map(([icon, label]) => (
                <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{
                    width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: theme.mode === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.75)',
                  }}>
                    <Ionicons name={icon} size={19} color={theme.colors.coral} />
                  </View>
                  <AppText variant="bodyMedium" color={theme.mode === 'dark' ? '#EDE9FF' : undefined}
                    style={{ flex: 1 }}>{tPhrase(label)}</AppText>
                </View>
              ))}
            </View>
          </View>
          <View style={{ flex: 1, alignItems: 'center', paddingVertical: 18 }}>
            <View style={[{
              flex: 1, width: '100%', maxWidth: 560, borderRadius: 36, overflow: 'hidden',
              borderWidth: 1,
              borderColor: theme.mode === 'dark' ? 'rgba(167,139,250,0.35)' : 'rgba(221,214,254,0.9)',
              ...theme.shadows.floating,
            }]}>
              <OfflineBanner />
              <View style={{ flex: 1 }}>{renderRoute(route, nav)}</View>
              {showTabs ? <BottomNav activeTab={activeTab} onSwitch={nav.switchTab} /> : null}
              <ToastHost />
            </View>
          </View>
        </Gradient>
        )
      ) : (
        <View style={[{ flex: 1 }, webColumnStyle()]}>
          <OfflineBanner />
          <View style={{ flex: 1 }}>{renderRoute(route, nav)}</View>
          {showTabs ? <BottomNav activeTab={activeTab} onSwitch={nav.switchTab} /> : null}
          <ToastHost />
        </View>
      )}
    </SafeAreaView>
  );
}

/**
 * Last-resort error boundary: a render crash must show an honest error
 * with a retry, never a blank screen (24 Dec 2026 blank-screen audit).
 */
class StartupErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { error: Error | null; attempt: number }
> {
  state = { error: null as Error | null, attempt: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    // QA29 K1: log for developers, never show raw JS to the learner.
    console.error('LERIVO render error', error);
  }

  componentDidMount() {
    // Navigating away (hash change / browser Back) must not leave the
    // boundary stuck on screen (QA29 K1).
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('hashchange', this.resetOnNavigate);
      window.addEventListener('popstate', this.resetOnNavigate);
    }
  }

  componentWillUnmount() {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.removeEventListener('hashchange', this.resetOnNavigate);
      window.removeEventListener('popstate', this.resetOnNavigate);
    }
  }

  resetOnNavigate = () => {
    if (this.state.error) this.setState((st) => ({ error: null, attempt: st.attempt + 1 }));
  };

  render() {
    if (!this.state.error) {
      return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
    }
    return (
      <View style={{
        flex: 1, backgroundColor: '#17123B', alignItems: 'center',
        justifyContent: 'center', padding: 28, gap: 16,
      }}>
        <Image source={require('./assets/brand/lerivo-symbol.png')}
          style={{ width: 72, height: 72 }} resizeMode="contain" />
        <Text style={{ color: '#FFFFFF', fontSize: 28, fontWeight: '800' }}>LERIVO</Text>
        <Text style={{ color: '#FFB59E', fontSize: 16, textAlign: 'center' }}>
          {t('somethingWentWrongOnThisScreenNo')} </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }))}
          style={{
            backgroundColor: '#D92D20', borderRadius: 999,
            paddingHorizontal: 28, paddingVertical: 14,
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '700' }}>{t('tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold,
    // Icon font: also embedded natively via the expo-font config plugin
    // (assets/fonts/ionicons.ttf) so Ionicons render on Android even
    // when runtime Font.loadAsync hangs/fails — the icon component
    // renders an empty <Text/> until the font reports loaded.
    ...Ionicons.font,
  });
  const [fontTimedOut, setFontTimedOut] = useState(false);
  // Wake a paused/sleeping API host as soon as the web app loads, so
  // the first real request is not the one paying the cold start.
  useEffect(() => {
    if (Platform.OS === 'web') registerServiceWorker();
    if (Platform.OS === 'web' && !DEMO_MODE) warmUpApi();
  }, []);
  useEffect(() => {
    if (fontsLoaded || fontError) return undefined;
    const id = setTimeout(() => setFontTimedOut(true), FONT_GATE_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [fontsLoaded, fontError]);

  // Fonts are a progressive enhancement. The previous gate rendered an
  // empty navy view while !fontsLoaded and ignored fontError, so a
  // failed/hung font load on device meant a blank screen forever.
  if (fontGateState(fontsLoaded, fontError, fontTimedOut) === 'loading') {
    return (
      <View style={{
        flex: 1, backgroundColor: '#17123B', alignItems: 'center',
        justifyContent: 'center', gap: 20,
      }}>
        <Text style={{ color: '#FFFFFF', fontSize: 40, fontWeight: '800', letterSpacing: 2 }}>
          LERIVO
        </Text>
        <ActivityIndicator color="#FFB59E" accessibilityLabel={t('loadingLERIVO')} />
      </View>
    );
  }
  return (
    <StartupErrorBoundary>
      <SafeAreaProvider>
        <AppProvider>
          <ThemeProvider>
            <AppShell />
          </ThemeProvider>
        </AppProvider>
      </SafeAreaProvider>
    </StartupErrorBoundary>
  );
}
