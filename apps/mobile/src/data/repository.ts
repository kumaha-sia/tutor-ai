// Repository contract between screens and data. The mock implementation
// serves local seed data (explicit demo mode only); the HTTP
// implementation follows docs/bmad/04-api-contract.md (base /v1, error
// envelope, cursor paging).
import {
  AssessmentQuestion, AssessmentType, ConversationSetup, Course, FaqItem,
  Lesson, Milestone, Plan, Scenario, TutorMode, VocabularyItem,
} from '../domain/types';

export class RepositoryError extends Error {
  code: string;
  requestId: string;
  /** HTTP status when the error came from the API; undefined for client-side errors. */
  status?: number;
  /** Structured server details (e.g. { fields }, { availableAt }, { resetDate }). */
  details?: Record<string, unknown>;
  constructor(
    code: string,
    message: string,
    opts?: { status?: number; details?: Record<string, unknown>; requestId?: string },
  ) {
    super(message);
    this.code = code;
    this.status = opts?.status;
    this.details = opts?.details;
    this.requestId = opts?.requestId ?? `client-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export interface TutorReply {
  text: string;
  correction?: string;
  explanation?: string;
}

export interface PronunciationPhrase {
  id: string;
  phrase: string;
  focus: string;
  level?: string;
}

export interface WritingFeedback {
  summary: string;
  strengths: string[];
  suggestions: string[];
  wordCount: number;
  /** Provider rubric score 0-100 when returned; server-recorded. */
  score?: number;
  /** Server-awarded XP (at most once per day). */
  xpEarned?: number;
}

export interface LerivoRepository {
  listCourses(): Promise<Course[]>;
  getCourse(id: string): Promise<Course>;
  listLessons(courseId?: string): Promise<Lesson[]>;
  getLesson(id: string): Promise<Lesson>;
  listVocabulary(): Promise<VocabularyItem[]>;
  getVocabulary(id: string): Promise<VocabularyItem>;
  listTutorModes(): Promise<TutorMode[]>;
  listScenarios(modeId?: string): Promise<Scenario[]>;
  getScenario(id: string): Promise<Scenario>;
  listAssessmentTypes(): Promise<AssessmentType[]>;
  getAssessmentQuestions(typeId: string): Promise<AssessmentQuestion[]>;
  listPlans(): Promise<Plan[]>;
  listMilestones(): Promise<Milestone[]>;
  /** Milestones with the signed-in user's server-computed values. */
  listMyMilestones(): Promise<Milestone[]>;
  listFaqs(): Promise<FaqItem[]>;
  listPronunciationPhrases(): Promise<PronunciationPhrase[]>;
  tutorReply(
    input: string, scenario: Scenario,
    correctionStyle: 'gentle' | 'balanced' | 'detailed',
    setup?: ConversationSetup,
  ): Promise<TutorReply>;
  writingFeedback(text: string, prompt: string, lessonId?: string): Promise<WritingFeedback>;
  setOffline(offline: boolean): void;
}
