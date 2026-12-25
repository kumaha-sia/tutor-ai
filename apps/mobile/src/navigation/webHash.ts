// Web-only hash routing: the current screen is mirrored into the URL
// hash (#/main/learn/CourseDetail?courseId=…) so the browser Back
// button returns to the previous screen and a refresh restores the
// screen where that is safe. Native never touches this module's
// browser effects (App.tsx guards on Platform.OS === 'web').
//
// Safety rules: no email/token ever goes into the URL (VerifyEmail /
// ResetPassword restore to SignIn / ForgotPassword), and live voice
// screens are not restorable (VoiceActive/Processing/Results restore
// to the tutor home instead of pretending a session still exists).
import { Route, TabId } from './routes';
import { CefrLevel, ConversationSetup } from '../domain/types';

export interface HashLocation {
  phase: 'auth' | 'main';
  tab: TabId;
  route: Route;
}

const TABS: TabId[] = ['home', 'learn', 'tutor', 'progress', 'profile'];

const AUTH_ROUTES = new Set([
  'Welcome', 'OnboardingGoal', 'OnboardingExperience', 'OnboardingDaily',
  'OnboardingInterests', 'OnboardingPlan', 'OnboardingNotifications',
  'OnboardingMicrophone', 'SignIn', 'CreateAccount', 'ForgotPassword',
  'SocialSignIn',
]);

const SIMPLE_MAIN = new Set([
  'Home', 'LearningPath', 'CourseCatalog', 'TutorHome', 'Pronunciation',
  'AssessmentCenter', 'PlanOverview', 'PlanComparison', 'SubscriptionManage',
  'Cancellation', 'UsageQuota', 'ProgressOverview', 'LearningHistory',
  'Milestones', 'ProfileOverview', 'EditProfile', 'LearningPreferences',
  'Appearance', 'LanguageAccessibility', 'Notifications', 'PrivacyData',
  'HelpSupport', 'SignOutDelete', 'SessionSecurity',
]);

const ID_ROUTES: Record<string, string> = {
  CourseDetail: 'courseId', LessonOverview: 'lessonId', LessonContent: 'lessonId',
  VocabularyDetail: 'vocabularyId', GrammarLesson: 'lessonId',
  ListeningLesson: 'lessonId', ReadingLesson: 'lessonId',
  WritingLesson: 'lessonId', ConversationSetup: 'modeId', Roleplay: 'scenarioId',
  SkillDetail: 'skill', AssessmentInstructions: 'typeId',
  AssessmentQuestion: 'typeId', AssessmentPause: 'typeId',
  AssessmentResult: 'resultId', AnswerReview: 'resultId', Checkout: 'planId',
};

function setupParams(setup: ConversationSetup): URLSearchParams {
  const q = new URLSearchParams();
  q.set('modeId', setup.modeId);
  q.set('scenarioId', setup.scenarioId);
  q.set('difficulty', setup.difficulty);
  q.set('style', setup.style);
  q.set('voice', setup.voice);
  q.set('accent', setup.accent);
  q.set('correction', setup.correction);
  q.set('durationMinutes', String(setup.durationMinutes));
  return q;
}

function parseSetup(q: URLSearchParams): ConversationSetup | null {
  const modeId = q.get('modeId');
  const scenarioId = q.get('scenarioId');
  if (!modeId || !scenarioId) return null;
  const difficulty = (q.get('difficulty') ?? 'A1') as CefrLevel;
  const style = q.get('style') === 'free-flow' ? 'free-flow' : 'guided';
  const correction = q.get('correction');
  return {
    modeId, scenarioId,
    difficulty: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(difficulty) ? difficulty : 'A1',
    style,
    voice: q.get('voice') ?? 'Warm',
    accent: q.get('accent') ?? 'American',
    correction: correction === 'gentle' || correction === 'detailed' ? correction : 'balanced',
    durationMinutes: Math.max(1, Math.min(60, Number(q.get('durationMinutes')) || 5)),
  };
}

/** Serialise the visible screen to a hash, or null when not linkable. */
export function routeToHash(phase: 'auth' | 'main', tab: TabId, route: Route): string | null {
  if (route.name === 'Splash') return null;
  if (phase === 'auth') {
    if (route.name === 'VerifyEmail') return '#/auth/SignIn';
    if (route.name === 'ResetPassword') return '#/auth/ForgotPassword';
    return AUTH_ROUTES.has(route.name) ? `#/auth/${route.name}` : '#/auth/Welcome';
  }
  const base = `#/main/${tab}/${route.name}`;
  if (route.name === 'Pronunciation' && (route.phrase || route.level)) {
    const q = new URLSearchParams();
    if (route.phrase) q.set('phrase', route.phrase.slice(0, 200));
    if (route.focus) q.set('focus', route.focus.slice(0, 80));
    if (route.level) q.set('level', route.level.slice(0, 8));
    return `${base}?${q.toString()}`;
  }
  if (SIMPLE_MAIN.has(route.name)) return base;
  const idKey = ID_ROUTES[route.name];
  if (idKey) {
    const value = (route as unknown as Record<string, unknown>)[idKey];
    return typeof value === 'string' && value
      ? `${base}?${idKey}=${encodeURIComponent(value)}` : `#/main/${tab}`;
  }
  switch (route.name) {
    case 'LessonComplete': {
      const q = new URLSearchParams({ lessonId: route.lessonId, xpEarned: String(route.xpEarned) });
      if (route.scorePercent !== undefined) q.set('scorePercent', String(route.scorePercent));
      return `${base}?${q.toString()}`;
    }
    case 'TextConversation': {
      const q = setupParams(route.setup);
      if (route.conversationId) q.set('conversationId', route.conversationId);
      return `${base}?${q.toString()}`;
    }
    case 'VoiceReady':
      return `${base}?${setupParams(route.setup).toString()}`;
    case 'LegalDoc':
      return `${base}?doc=${route.doc}`;
    case 'TutorError':
      return `${base}?reason=${encodeURIComponent(route.reason)}`;
    default:
      // VoiceActive/VoiceProcessing/VoiceResults/PaymentProcessing:
      // a refresh must not resurrect a live session or payment.
      return `#/main/${tab}`;
  }
}

/** Parse a hash back to a location, or null for unknown/unsafe hashes. */
export function hashToRoute(hash: string): HashLocation | null {
  const match = /^#\/(auth|main)\/(.+)$/.exec(hash);
  if (!match) return null;
  const [, phase, rest] = match;
  const [path, query = ''] = rest.split('?');
  const q = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (phase === 'auth') {
    const name = parts[0] ?? 'Welcome';
    if (!AUTH_ROUTES.has(name)) return { phase: 'auth', tab: 'home', route: { name: 'Welcome' } };
    return { phase: 'auth', tab: 'home', route: { name } as Route };
  }
  const tab = (TABS.includes(parts[0] as TabId) ? parts[0] : 'home') as TabId;
  const name = parts[1];
  if (!name) return { phase: 'main', tab, route: tabRoot(tab) };
  if (name === 'Pronunciation') {
    const phrase = q.get('phrase')?.slice(0, 200) || undefined;
    const focus = q.get('focus')?.slice(0, 80) || undefined;
    const level = q.get('level')?.slice(0, 8) || undefined;
    return { phase: 'main', tab, route: { name, phrase, focus, level } };
  }
  if (SIMPLE_MAIN.has(name)) return { phase: 'main', tab, route: { name } as Route };
  const idKey = ID_ROUTES[name];
  if (idKey) {
    const value = q.get(idKey);
    if (!value) return { phase: 'main', tab, route: tabRoot(tab) };
    return { phase: 'main', tab, route: { name, [idKey]: value } as Route };
  }
  switch (name) {
    case 'LessonComplete': {
      const lessonId = q.get('lessonId');
      if (!lessonId) return { phase: 'main', tab, route: tabRoot(tab) };
      const score = q.get('scorePercent');
      return {
        phase: 'main', tab,
        route: {
          name, lessonId, xpEarned: Number(q.get('xpEarned')) || 0,
          ...(score !== null ? { scorePercent: Number(score) } : {}),
        },
      };
    }
    case 'TextConversation': {
      const setup = parseSetup(q);
      if (!setup) return { phase: 'main', tab: 'tutor', route: { name: 'TutorHome' } };
      const conversationId = q.get('conversationId') ?? undefined;
      return { phase: 'main', tab, route: { name, setup, conversationId } };
    }
    case 'VoiceReady': {
      const setup = parseSetup(q);
      if (!setup) return { phase: 'main', tab: 'tutor', route: { name: 'TutorHome' } };
      return { phase: 'main', tab, route: { name, setup } };
    }
    case 'LegalDoc': {
      // PF15: an unknown doc must not silently render Privacy.
      const doc = q.get('doc');
      if (doc !== 'terms' && doc !== 'privacy') {
        return { phase: 'main', tab, route: { name: 'HelpSupport' } };
      }
      return { phase: 'main', tab, route: { name, doc } };
    }
    case 'TutorError':
      return { phase: 'main', tab, route: { name, reason: q.get('reason') ?? 'unknown' } };
    default:
      return { phase: 'main', tab, route: tabRoot(tab) };
  }
}

export function tabRoot(tab: TabId): Route {
  switch (tab) {
    case 'learn': return { name: 'LearningPath' };
    case 'tutor': return { name: 'TutorHome' };
    case 'progress': return { name: 'ProgressOverview' };
    case 'profile': return { name: 'ProfileOverview' };
    default: return { name: 'Home' };
  }
}

/** S8: an unknown hash must not linger in the URL while Welcome is
 *  shown. Returns the hash to replace it with, or null when the
 *  current hash is valid (or empty). */
export function normalizeHash(hash: string, signedIn = false): string | null {
  if (!hash || hash === '#') return null;
  if (hashToRoute(hash)) return null;
  // PF04: a garbage hash while signed in must not dump the learner
  // on Welcome looking signed out — land on Home instead.
  return signedIn ? '#/main/home/Home' : '#/auth/Welcome';
}
