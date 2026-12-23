// Repository contract between screens and data. The mock implementation
// serves local seed data; a future HTTP implementation must follow
// docs/implementation-pack/14 (base /v1, error envelope, cursor paging).
import {
  AssessmentQuestion, AssessmentType, Course, FaqItem, Lesson, Milestone,
  Plan, Scenario, TutorMode, VocabularyItem,
} from '../domain/types';

export class RepositoryError extends Error {
  code: string;
  requestId: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.requestId = `demo-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export interface TutorReply {
  text: string;
  correction?: string;
  explanation?: string;
}

export interface WritingFeedback {
  summary: string;
  strengths: string[];
  suggestions: string[];
  wordCount: number;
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
  listFaqs(): Promise<FaqItem[]>;
  tutorReply(input: string, scenario: Scenario, correctionStyle: 'gentle' | 'balanced' | 'detailed'): Promise<TutorReply>;
  writingFeedback(text: string, prompt: string): Promise<WritingFeedback>;
  setOffline(offline: boolean): void;
}
