// LERIVO app shell: typed per-tab navigation stacks (no navigation
// library), 5 bottom tabs, Android back handling, immersive flows.
// Web preview deep links (?screen=home&theme=dark) exist for design
// review/screenshots of this demo build.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, Platform, Pressable, StatusBar, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { AppProvider, useApp, useStrings } from './src/state/AppContext';
import { AppText, OfflineBanner, ToastHost } from './src/components/ui';
import {
  IMMERSIVE_ROUTES, Navigation, Route, TAB_ROOTS, TabId,
} from './src/navigation/routes';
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

const TABS: { id: TabId; icon: string; activeIcon: string; labelKey: 'tabHome' | 'tabLearn' | 'tabTutor' | 'tabProgress' | 'tabProfile' }[] = [
  { id: 'home', icon: 'home-outline', activeIcon: 'home', labelKey: 'tabHome' },
  { id: 'learn', icon: 'book-outline', activeIcon: 'book', labelKey: 'tabLearn' },
  { id: 'tutor', icon: 'chatbubble-ellipses-outline', activeIcon: 'chatbubble-ellipses', labelKey: 'tabTutor' },
  { id: 'progress', icon: 'stats-chart-outline', activeIcon: 'stats-chart', labelKey: 'tabProgress' },
  { id: 'profile', icon: 'person-outline', activeIcon: 'person', labelKey: 'tabProfile' },
];

/** Web-only preview routes for design review screenshots. */
function previewRoute(): { route: Route; tab: TabId; main: boolean; theme?: 'light' | 'dark' } | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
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
  return found ? { ...found, theme } : null;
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
    case 'GrammarLesson': return <GrammarLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'ListeningLesson': return <ListeningLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'ReadingLesson': return <ReadingLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'WritingLesson': return <WritingLessonScreen nav={nav} lessonId={route.lessonId} />;
    case 'LessonComplete': return <LessonCompleteScreen nav={nav} lessonId={route.lessonId} xpEarned={route.xpEarned} />;
    case 'TutorHome': return <TutorHomeScreen nav={nav} />;
    case 'ConversationSetup': return <ConversationSetupScreen nav={nav} modeId={route.modeId} />;
    case 'TextConversation': return <TextConversationScreen nav={nav} setup={route.setup} />;
    case 'VoiceReady': return <VoiceReadyScreen nav={nav} setup={route.setup} />;
    case 'VoiceActive': return <VoiceActiveScreen nav={nav} setup={route.setup} />;
    case 'VoiceProcessing': return <VoiceProcessingScreen nav={nav} setup={route.setup} transcript={route.transcript} durationSeconds={route.durationSeconds} />;
    case 'VoiceResults': return <VoiceResultsScreen nav={nav} setup={route.setup} transcript={route.transcript} durationSeconds={route.durationSeconds} />;
    case 'Roleplay': return <RoleplayScreen nav={nav} scenarioId={route.scenarioId} />;
    case 'Pronunciation': return <PronunciationScreen nav={nav} />;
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
  const { actions } = useApp();
  const t = useStrings();
  const preview = useMemo(previewRoute, []);
  const [phase, setPhase] = useState<'auth' | 'main'>(preview?.main ? 'main' : 'auth');
  const [authStack, setAuthStack] = useState<Route[]>([
    preview && !preview.main ? preview.route : { name: 'Splash' },
  ]);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stack = phase === 'auth' ? authStack : tabStacks[activeTab];
  const route = stack[stack.length - 1];

  const setStack = useCallback((updater: (s: Route[]) => Route[]) => {
    if (phase === 'auth') setAuthStack(updater);
    else setTabStacks((all) => ({ ...all, [activeTab]: updater(all[activeTab]) }));
  }, [phase, activeTab]);

  const nav = useMemo<Navigation>(() => ({
    navigate: (next) => setStack((s) => [...s, next]),
    replace: (next) => setStack((s) => [...s.slice(0, -1), next]),
    goBack: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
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
      setPhase('main');
      setActiveTab('home');
      setTabStacks({
        home: [TAB_ROOTS.home], learn: [TAB_ROOTS.learn], tutor: [TAB_ROOTS.tutor],
        progress: [TAB_ROOTS.progress], profile: [TAB_ROOTS.profile],
      });
    },
    exitToWelcome: () => {
      setPhase('auth');
      setAuthStack([{ name: 'Welcome' }]);
    },
    canGoBack: stack.length > 1,
  }), [setStack, stack.length]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) { nav.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [stack.length, nav]);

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
      <OfflineBanner />
      <View style={{ flex: 1 }}>{renderRoute(route, nav)}</View>
      {showTabs ? (
        <View style={{
          minHeight: 66, backgroundColor: theme.colors.surface, borderTopWidth: 1,
          borderTopColor: theme.colors.border, flexDirection: 'row', paddingBottom: 4,
        }}>
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            const label = t(tab.labelKey);
            return (
              <Pressable
                key={tab.id}
                onPress={() => nav.switchTab(tab.id)}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected: active }}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 56 }}
              >
                <Ionicons
                  name={(active ? tab.activeIcon : tab.icon) as never}
                  size={22}
                  color={active ? theme.colors.primary : theme.colors.textTertiary}
                />
                <AppText variant="caption" color={active ? 'primary' : 'tertiary'}
                  style={{ fontWeight: active ? '700' : '500', fontSize: 10 }}>
                  {label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <ToastHost />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ThemeProvider>
          <AppShell />
        </ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
