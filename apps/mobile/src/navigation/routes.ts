// Typed navigation contract. No navigation library: App.tsx owns per-tab
// stacks of these routes. Every design-system screen A1–G13 maps to one
// route name below (see SCREEN_CATALOG).
import { AssessmentTypeId, ConversationSetup } from '../domain/types';

export type TabId = 'home' | 'learn' | 'tutor' | 'progress' | 'profile';

export type Route =
  // A. Splash & onboarding
  | { name: 'Splash' }
  | { name: 'Welcome' }
  | { name: 'OnboardingGoal' }
  | { name: 'OnboardingExperience' }
  | { name: 'OnboardingDaily' }
  | { name: 'OnboardingInterests' }
  | { name: 'OnboardingPlan' }
  | { name: 'OnboardingNotifications' }
  | { name: 'OnboardingMicrophone' }
  // B. Authentication
  | { name: 'SignIn' }
  | { name: 'CreateAccount' }
  | { name: 'VerifyEmail'; email: string }
  | { name: 'ForgotPassword' }
  | { name: 'ResetPassword'; email: string }
  | { name: 'SocialSignIn' }
  | { name: 'SessionSecurity' }
  // C. Home & learning
  | { name: 'Home' }
  | { name: 'LearningPath' }
  | { name: 'CourseCatalog' }
  | { name: 'CourseDetail'; courseId: string }
  | { name: 'LessonOverview'; lessonId: string }
  | { name: 'LessonContent'; lessonId: string }
  | { name: 'VocabularyDetail'; vocabularyId: string }
  | { name: 'VocabularyReview' }
  | { name: 'GrammarLesson'; lessonId: string }
  | { name: 'ListeningLesson'; lessonId: string }
  | { name: 'ReadingLesson'; lessonId: string }
  | { name: 'WritingLesson'; lessonId: string }
  | { name: 'LessonComplete'; lessonId: string; xpEarned: number; scorePercent?: number }
  // D. AI Tutor & voice
  | { name: 'TutorHome' }
  | { name: 'ConversationSetup'; modeId: string }
  | { name: 'TextConversation'; setup: ConversationSetup; conversationId?: string }
  | { name: 'VoiceReady'; setup: ConversationSetup }
  | { name: 'VoiceActive'; setup: ConversationSetup }
  | { name: 'VoiceProcessing'; setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId?: string }
  | { name: 'VoiceResults'; setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId?: string }
  | { name: 'Roleplay'; scenarioId: string }
  | { name: 'Pronunciation'; phrase?: string; focus?: string; level?: string }
  | { name: 'TutorError'; reason: string }
  // E. Assessment
  | { name: 'AssessmentCenter' }
  | { name: 'AssessmentInstructions'; typeId: AssessmentTypeId }
  | { name: 'AssessmentQuestion'; typeId: AssessmentTypeId }
  | { name: 'AssessmentPause'; typeId: AssessmentTypeId }
  | { name: 'AssessmentResult'; resultId: string }
  | { name: 'AnswerReview'; resultId: string }
  // F. Subscription
  | { name: 'PlanOverview' }
  | { name: 'PlanComparison' }
  | { name: 'Checkout'; planId: string }
  | { name: 'PaymentProcessing'; planId: string; outcome: 'success' | 'failed' | 'cancelled' }
  | { name: 'SubscriptionManage' }
  | { name: 'Cancellation' }
  | { name: 'UsageQuota' }
  // G. Progress & profile
  | { name: 'ProgressOverview' }
  | { name: 'SkillDetail'; skill: string }
  | { name: 'LearningHistory' }
  | { name: 'Milestones' }
  | { name: 'ProfileOverview' }
  | { name: 'EditProfile' }
  | { name: 'LearningPreferences' }
  | { name: 'Appearance' }
  | { name: 'LanguageAccessibility' }
  | { name: 'Notifications' }
  | { name: 'PrivacyData' }
  | { name: 'HelpSupport' }
  | { name: 'SignOutDelete' }
  | { name: 'LegalDoc'; doc: 'terms' | 'privacy' };

export type RouteName = Route['name'];

export interface Navigation {
  navigate: (route: Route) => void;
  replace: (route: Route) => void;
  goBack: () => void;
  switchTab: (tab: TabId) => void;
  resetToTab: (tab: TabId, route?: Route) => void;
  enterApp: () => void;
  exitToWelcome: () => void;
  canGoBack: boolean;
}

export const TAB_ROOTS: Record<TabId, Route> = {
  home: { name: 'Home' },
  learn: { name: 'LearningPath' },
  tutor: { name: 'TutorHome' },
  progress: { name: 'ProgressOverview' },
  profile: { name: 'ProfileOverview' },
};

/** Routes where the bottom tab bar is hidden (immersive flows). */
export const IMMERSIVE_ROUTES: ReadonlySet<RouteName> = new Set([
  'Splash', 'Welcome', 'OnboardingGoal', 'OnboardingExperience', 'OnboardingDaily',
  'OnboardingInterests', 'OnboardingPlan', 'OnboardingNotifications', 'OnboardingMicrophone',
  'SignIn', 'CreateAccount', 'VerifyEmail', 'ForgotPassword', 'ResetPassword', 'SocialSignIn',
  'VoiceActive', 'VoiceProcessing', 'AssessmentQuestion', 'AssessmentPause', 'PaymentProcessing',
]);

export interface ScreenCatalogEntry { id: string; title: string; route: RouteName }

/** Design-system inventory: 64 screens A1–G13 (LegalDoc is an extra). */
export const SCREEN_CATALOG: ScreenCatalogEntry[] = [
  { id: 'A1', title: 'Splash', route: 'Splash' },
  { id: 'A2', title: 'Welcome', route: 'Welcome' },
  { id: 'A3', title: 'Learning goal', route: 'OnboardingGoal' },
  { id: 'A4', title: 'Current experience', route: 'OnboardingExperience' },
  { id: 'A5', title: 'Daily commitment', route: 'OnboardingDaily' },
  { id: 'A6', title: 'Learning interests', route: 'OnboardingInterests' },
  { id: 'A7', title: 'Learning plan preview', route: 'OnboardingPlan' },
  { id: 'A8', title: 'Notifications permission', route: 'OnboardingNotifications' },
  { id: 'A9', title: 'Microphone permission pre-prompt', route: 'OnboardingMicrophone' },
  { id: 'B1', title: 'Sign in', route: 'SignIn' },
  { id: 'B2', title: 'Create account', route: 'CreateAccount' },
  { id: 'B3', title: 'Email verification', route: 'VerifyEmail' },
  { id: 'B4', title: 'Forgot password', route: 'ForgotPassword' },
  { id: 'B5', title: 'Reset password', route: 'ResetPassword' },
  { id: 'B6', title: 'Social sign-in', route: 'SocialSignIn' },
  { id: 'B7', title: 'Session and account security', route: 'SessionSecurity' },
  { id: 'C1', title: 'Home dashboard', route: 'Home' },
  { id: 'C2', title: 'Learning path', route: 'LearningPath' },
  { id: 'C3', title: 'Course catalog', route: 'CourseCatalog' },
  { id: 'C4', title: 'Course detail', route: 'CourseDetail' },
  { id: 'C5', title: 'Lesson overview', route: 'LessonOverview' },
  { id: 'C6', title: 'Lesson content', route: 'LessonContent' },
  { id: 'C7', title: 'Vocabulary detail', route: 'VocabularyDetail' },
  { id: 'C8', title: 'Grammar lesson', route: 'GrammarLesson' },
  { id: 'C9', title: 'Listening lesson', route: 'ListeningLesson' },
  { id: 'C10', title: 'Reading lesson', route: 'ReadingLesson' },
  { id: 'C11', title: 'Writing lesson', route: 'WritingLesson' },
  { id: 'C12', title: 'Lesson completion', route: 'LessonComplete' },
  { id: 'D1', title: 'AI Tutor landing', route: 'TutorHome' },
  { id: 'D2', title: 'Conversation setup', route: 'ConversationSetup' },
  { id: 'D3', title: 'Text conversation', route: 'TextConversation' },
  { id: 'D4', title: 'Voice session — ready', route: 'VoiceReady' },
  { id: 'D5', title: 'Voice session — active', route: 'VoiceActive' },
  { id: 'D6', title: 'Voice session — processing', route: 'VoiceProcessing' },
  { id: 'D7', title: 'Voice session — results', route: 'VoiceResults' },
  { id: 'D8', title: 'Roleplay', route: 'Roleplay' },
  { id: 'D9', title: 'Pronunciation practice', route: 'Pronunciation' },
  { id: 'D10', title: 'AI tutor error states', route: 'TutorError' },
  { id: 'E1', title: 'Assessment center', route: 'AssessmentCenter' },
  { id: 'E2', title: 'Assessment instructions', route: 'AssessmentInstructions' },
  { id: 'E3', title: 'Question screens', route: 'AssessmentQuestion' },
  { id: 'E4', title: 'Assessment pause / interruption', route: 'AssessmentPause' },
  { id: 'E5', title: 'Assessment result', route: 'AssessmentResult' },
  { id: 'E6', title: 'Answer review', route: 'AnswerReview' },
  { id: 'F1', title: 'Plan overview', route: 'PlanOverview' },
  { id: 'F2', title: 'Plan comparison', route: 'PlanComparison' },
  { id: 'F3', title: 'Checkout confirmation', route: 'Checkout' },
  { id: 'F4', title: 'Payment processing', route: 'PaymentProcessing' },
  { id: 'F5', title: 'Subscription management', route: 'SubscriptionManage' },
  { id: 'F6', title: 'Cancellation', route: 'Cancellation' },
  { id: 'F7', title: 'Usage and quota', route: 'UsageQuota' },
  { id: 'G1', title: 'Progress overview', route: 'ProgressOverview' },
  { id: 'G2', title: 'Skill detail', route: 'SkillDetail' },
  { id: 'G3', title: 'Learning history', route: 'LearningHistory' },
  { id: 'G4', title: 'Milestones', route: 'Milestones' },
  { id: 'G5', title: 'Profile overview', route: 'ProfileOverview' },
  { id: 'G6', title: 'Edit profile', route: 'EditProfile' },
  { id: 'G7', title: 'Learning preferences', route: 'LearningPreferences' },
  { id: 'G8', title: 'Appearance', route: 'Appearance' },
  { id: 'G9', title: 'Language and accessibility', route: 'LanguageAccessibility' },
  { id: 'G10', title: 'Notifications', route: 'Notifications' },
  { id: 'G11', title: 'Privacy and data', route: 'PrivacyData' },
  { id: 'G12', title: 'Help and support', route: 'HelpSupport' },
  { id: 'G13', title: 'Sign out / delete account', route: 'SignOutDelete' },
];
