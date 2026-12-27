// Domain types for LERIVO mobile. Screens consume these through the
// repository interface (src/data/repository.ts) and app state
// (src/state/AppContext.tsx) — never hardcoded content in components.

export type CefrLevel = 'Pre-A1' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type SkillKey = 'speaking' | 'listening' | 'reading' | 'writing' | 'vocabulary' | 'grammar' | 'pronunciation';
export type ThemeMode = 'light' | 'dark' | 'system';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarInitials: string;
  locale: string;
  estimatedLevel: CefrLevel;
  /** Where estimatedLevel came from: a placement/periodic result, the
   *  onboarding self-estimate (provisional), or not placed yet (QA29 T2). */
  levelSource?: 'self-estimate' | 'assessment' | 'none';
  selfLevel?: string;
  joinedAt: string;
  emailVerified?: boolean;
  verificationRequired?: boolean;
}

export interface OnboardingAnswers {
  goals: string[];
  experience: string;
  dailyMinutes: number;
  interests: string[];
  notificationsChoice: 'enabled' | 'later' | null;
  microphoneChoice: 'allowed' | 'text-only' | null;
  completed: boolean;
}

export interface VocabularyItem {
  id: string;
  word: string;
  partOfSpeech: string;
  phonetic: string;
  definition: string;
  example: string;
  translationId: string;
  related: string[];
  level: CefrLevel;
}

export type LessonKind = 'vocabulary' | 'grammar' | 'listening' | 'reading' | 'writing' | 'speaking' | 'mixed';

export interface LessonBlock {
  id: string;
  kind: 'explanation' | 'dialogue' | 'vocabulary' | 'grammar' | 'audio' | 'video' | 'question' | 'speaking' | 'writing';
  title: string;
  body: string;
  detail?: string;
  vocabularyId?: string;
  question?: QuizQuestion;
}

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  // Answer key: present only in the explicit demo build. The API never
  // sends it before answering (docs/bmad/04 §12.1); it arrives in the
  // lesson-complete response instead.
  correctIndex?: number;
  explanation?: string;
}

export interface Lesson {
  id: string;
  courseId: string;
  title: string;
  objective: string;
  kind: LessonKind;
  skill: SkillKey;
  durationMinutes: number;
  xpReward: number;
  level: CefrLevel;
  blocks: LessonBlock[];
  vocabularyIds: string[];
  transcript?: string;
  article?: string;
  writingPrompt?: string;
  proOnly?: boolean;
  /** Server lock state (QA29 K1): locked lessons carry no blocks. */
  locked?: boolean;
  /** Inter-level gate (server): course above estimated level until
   *  the previous level assessment is passed or placement places
   *  the learner there. Existing progress stays open. */
  levelLocked?: boolean;
  requiredLevel?: string;
  unlockAssessmentTypeId?: string;
  /** Q34-S1: own saved draft answers by question id (API mode), so a
   *  fresh context resumes with answers selected. No answer keys. */
  draftAnswers?: Record<string, string>;
  prerequisiteLessonId?: string;
}

export interface Course {
  id: string;
  title: string;
  outcome: string;
  description: string;
  levelFrom: CefrLevel;
  levelTo: CefrLevel;
  topics: string[];
  skills: SkillKey[];
  lessonIds: string[];
  prerequisites: string;
  icon: string;
  proOnly: boolean;
  /** Server inter-level gate verdict for this learner. */
  levelLocked?: boolean;
  locked?: boolean;
  requiredLevel?: string;
  unlockAssessmentTypeId?: string;
}

export type PathNodeState = 'completed' | 'in-progress' | 'available' | 'locked' | 'review';

export interface TutorMode {
  id: string;
  title: string;
  description: string;
  icon: string;
  proOnly: boolean;
  defaultScenarioId: string;
}

export interface Scenario {
  id: string;
  modeId: string;
  title: string;
  context: string;
  learnerRole: string;
  tutorRole: string;
  objective: string;
  hints: string[];
  openingLine: string;
  level: CefrLevel;
}

export interface ConversationMessage {
  id: string;
  speaker: 'learner' | 'tutor' | 'system';
  text: string;
  correction?: string;
  explanation?: string;
  at: string;
  reported?: boolean;
  /** Per-message send state (QA29 T5): a failed bubble keeps its
   *  "Not sent" label no matter what is sent afterwards. */
  status?: 'sending' | 'sent' | 'failed';
  error?: string;
}

export interface Conversation {
  id: string;
  modeId: string;
  scenarioId: string;
  title: string;
  startedAt: string;
  durationMinutes: number;
  messages: ConversationMessage[];
  summary?: string;
  status?: 'active' | 'ended' | string;
  setup?: ConversationSetup;
}

export interface ConversationSetup {
  modeId: string;
  scenarioId: string;
  difficulty: CefrLevel;
  style: 'guided' | 'free-flow';
  voice: string;
  accent: string;
  correction: 'gentle' | 'balanced' | 'detailed';
  durationMinutes: number;
}

// Assessment type slugs are server-defined: the seeded types
// (placement, skill-check, lesson-quiz, periodic-review) plus the
// per-level banks imported from the curriculum (level-a1..level-c1).
export type AssessmentTypeId = string;

export interface AssessmentType {
  id: AssessmentTypeId;
  title: string;
  description: string;
  durationMinutes: number;
  skills: SkillKey[];
  affectsPath: boolean;
  timed: boolean;
  retakePolicy: string;
  /** Server cooldown: earliest retake time, null when available now. */
  availableAt?: string | null;
  /** Q34-S1: attempt already running on the server (any device), so
   *  the center/instructions can offer Resume with the real count
   *  and deadline instead of pretending nothing is in progress. */
  activeAttempt?: {
    attemptId: string;
    answeredCount: number;
    questionCount: number;
    deadlineAt?: string | null;
  } | null;
}

export type QuestionKind = 'multiple-choice' | 'fill-in' | 'matching' | 'listening' | 'reading' | 'spoken' | 'writing';

export interface AssessmentQuestion {
  id: string;
  kind: QuestionKind;
  skill: SkillKey;
  prompt: string;
  passage?: string;
  transcript?: string;
  options?: string[];
  // Answer key fields: demo build only. Server attempts send questions
  // without correctIndex/acceptedAnswers/explanation, and matching as
  // separate left/right lists so the pairing is not leaked.
  correctIndex?: number;
  acceptedAnswers?: string[];
  pairs?: { left: string; right: string }[];
  matchingLeft?: string[];
  matchingRight?: string[];
  explanation?: string;
  points: number;
}

export interface AssessmentAnswer {
  questionId: string;
  value: string;
  correct: boolean | null; // null = rubric-scored open answer
  pointsEarned: number;
}

export interface AssessmentResult {
  id: string;
  typeId: AssessmentTypeId;
  completedAt: string;
  scorePercent: number;
  estimatedLevel: CefrLevel;
  skillScores: Partial<Record<SkillKey, number>>;
  answers: AssessmentAnswer[];
  strengths: string[];
  priorities: string[];
  xpEarned?: number;
  submittedLate?: boolean;
  scoringNote?: string;
}

export interface Plan {
  id: string;
  name: string;
  tagline: string;
  priceLabel: string;
  amountMinor: number;
  currency: string;
  interval: 'free' | 'month' | 'year';
  benefits: string[];
  limits: { label: string; value: string }[];
  recommended?: boolean;
}

/** Which voice-quota regime the server is enforcing (activation,
 *  27 Dec 2026): the 7-day Premium trial, the one-time 20 free
 *  minutes after it (never refills), or a paid monthly refill. */
export type VoiceQuotaKind = 'trial' | 'one-time' | 'monthly';

/** Premium streak freeze state shared by subscription + progress:
 *  1 per local calendar month, applied automatically server-side.
 *  resetDate is the 1st of next local month for Premium, null on
 *  Free; usedOn is the rescued local date when already spent. */
export interface StreakFreezeState {
  available: boolean;
  usedThisMonth: boolean;
  usedOn: string | null;
  resetDate: string | null;
}

export interface SubscriptionUsage {
  /** Legacy alias from the server: text messages today / daily limit (not minutes). */
  tutorMinutesUsed: number;
  tutorMinutesLimit: number;
  voiceMinutesUsed: number;
  voiceMinutesLimit: number;
  assessmentsUsed: number;
  assessmentsLimit: number;
  assessmentsUnlimited?: boolean;
  assessmentsNote?: string;
  textMessagesUsedToday?: number;
  textMessagesLimitPerDay?: number;
  writingFeedbackUsedToday?: number;
  writingFeedbackLimitPerDay?: number;
  /** Voice-quota regime; absent only in old snapshots/demo seeds
   *  that predate the field (derive from plan/status then). */
  voiceQuotaKind?: VoiceQuotaKind;
  /** Next voice refill date; null for the one-time free quota —
   *  the UI must never promise a reset there. */
  resetDate: string | null;
}

export interface SubscriptionState {
  planId: string;
  planName?: string;
  /** 'trial' = the free 7-day Premium trial from sign-up (planId is
   *  still the Premium slug, so Premium gating stays plan-based). */
  status: 'active' | 'cancelled' | 'free' | 'trial';
  /** True only during the free trial — never billed, never
   *  cancellable (the API answers cancel with 422). */
  isTrial?: boolean;
  /** ISO end of the trial; null outside it. */
  trialEndsAt?: string | null;
  /** Whole days left in the trial (server-computed, ceil). */
  trialDaysLeft?: number;
  streakFreeze?: StreakFreezeState;
  renewalDate: string | null;
  accessUntil?: string | null;
  billingSource: string;
  usage: SubscriptionUsage;
  invoices: { id: string; date: string; amountLabel: string; status: string }[];
}

export interface SkillProgress {
  skill: SkillKey;
  score: number; // 0-100
  trend: number[]; // recent weekly scores
  evidence: string;
  nextStep: string;
}

export interface HistoryEntry {
  id: string;
  date: string;
  title: string;
  type: 'lesson' | 'voice' | 'assessment' | 'writing' | 'conversation' | 'onboarding';
  durationMinutes: number;
  scoreLabel?: string;
  xpEarned: number;
  lessonId?: string;
}

export interface Milestone {
  id: string;
  title: string;
  description: string;
  icon: string;
  target: number;
  metric: 'xp' | 'lessons' | 'streak' | 'conversations' | 'words';
  /** Server-computed current value (GET /me/milestones). */
  value?: number;
  achieved?: boolean;
  achievedAt?: string | null;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  at: string;
  read: boolean;
  kind: 'reminder' | 'recommendation' | 'subscription' | 'product'
    | 'streak' | 'review' | 'payment' | 'system';
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category: string;
}

export interface NotificationPrefs {
  reminders: boolean;
  recommendations: boolean;
  subscription: boolean;
  productUpdates: boolean; // marketing, opt-in only
  reminderTime: string;
}

export interface LearningPrefs {
  dailyGoalMinutes: number;
  topics: string[];
  targetAccent: string;
  correctionStyle: 'gentle' | 'balanced' | 'detailed';
  difficulty: CefrLevel;
  /** True only when the user explicitly picked a difficulty; until
   *  then tutor difficulty follows the learner level (QA29 T2). */
  difficultyChosen?: boolean;
}

export interface AccessibilityPrefs {
  appLanguage: 'en' | 'id';
  learningLanguage: string;
  subtitles: boolean;
  textScale: number; // 0.9 | 1 | 1.15 | 1.3
  reducedMotion: boolean;
  captions: boolean;
  audioSpeed: number;
}

export interface PrivacyPrefs {
  analyticsConsent: boolean;
  recordingRetention: 'session-only' | '30-days' | 'until-deleted';
  aiProcessingConsent: boolean;
  marketingConsent: boolean;
}

export interface ProgressState {
  xp: number;
  xpGoal: number;
  /** Milestones earned so far (server count; formerly mislabelled gems). */
  milestonesEarned: number;
  streakDays: number;
  /** Same streak-freeze state as the subscription payload. */
  streakFreeze?: StreakFreezeState;
  speakingMinutes: number;
  speakingGrowthPercent: number;
  weeklySpeakingMinutes: { day: string; minutes: number }[];
  sessionsThisWeek: number;
  wordsLearned: number;
  avgScore: number;
  minutesToday: number;
  weeklyMinutes: { day: string; minutes: number }[];
  monthlyMinutes: { week: string; minutes: number }[];
  completedLessonIds: string[];
  inProgressLessonId: string | null;
  lessonStep: Record<string, number>;
  skills: SkillProgress[];
}

export interface SessionState {
  signedIn: boolean;
  email: string | null;
  expiresAt: string | null;
  devices: { id: string; name: string; lastActive: string; current: boolean }[];
}
