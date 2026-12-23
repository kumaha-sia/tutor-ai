// HttpRepository: LerivoRepository over the real API
// (docs/bmad/04-api-contract.md §5–§8). Catalogue reads unwrap the
// {items, nextCursor} envelope; answer keys are stripped defensively so
// no screen can score locally from a server payload.
import {
  AssessmentQuestion, AssessmentType, Course, FaqItem, Lesson, Milestone,
  Plan, Scenario, TutorMode, VocabularyItem,
} from '../domain/types';
import { stripQuestionKey } from './api';
import { apiList, apiRequest, newIdempotencyKey } from './httpClient';
import { LerivoRepository, RepositoryError, TutorReply, WritingFeedback } from './repository';

// Subset-backend tolerance: catalogue payloads may omit contract fields
// (course modules[] instead of lessonIds, lesson exercises[] instead of
// blocks, plan voiceSecondsPerPeriod instead of benefits/limits).
// Defaults below only fill display gaps; contract 04 shapes pass through.
type RawCourse = Partial<Course> & {
  level?: Course['levelFrom'];
  modules?: { lessons?: { id: string }[] }[];
};
function normaliseCourse(raw: RawCourse): Course {
  return {
    id: raw.id ?? '',
    title: raw.title ?? '',
    outcome: raw.outcome ?? raw.description ?? '',
    description: raw.description ?? '',
    levelFrom: raw.levelFrom ?? raw.level ?? 'A1',
    levelTo: raw.levelTo ?? raw.level ?? 'A1',
    topics: raw.topics ?? [],
    skills: raw.skills ?? [],
    lessonIds: raw.lessonIds
      ?? (raw.modules ?? []).flatMap((m) => (m.lessons ?? []).map((l) => l.id)),
    prerequisites: raw.prerequisites ?? '',
    icon: raw.icon ?? 'book-outline',
    proOnly: raw.proOnly ?? false,
  };
}

type RawLesson = Partial<Lesson> & {
  exercises?: { id: string; prompt: string; options: string[] }[];
};
function normaliseLesson(raw: RawLesson): Lesson {
  const blocks = raw.blocks ?? (raw.exercises ?? []).map((exercise, i) => ({
    id: `ex-${i + 1}`,
    kind: 'question' as const,
    title: `Question ${i + 1}`,
    body: '',
    question: { id: exercise.id, prompt: exercise.prompt, options: exercise.options },
  }));
  return stripLessonKey({
    id: raw.id ?? '',
    courseId: raw.courseId ?? '',
    title: raw.title ?? '',
    objective: raw.objective ?? '',
    kind: raw.kind ?? 'mixed',
    skill: raw.skill ?? 'grammar',
    durationMinutes: raw.durationMinutes ?? 5,
    xpReward: raw.xpReward ?? 20,
    level: raw.level ?? 'A1',
    blocks,
    vocabularyIds: raw.vocabularyIds ?? [],
    transcript: raw.transcript,
    article: raw.article,
    writingPrompt: raw.writingPrompt,
  });
}

type RawPlan = Partial<Plan> & { voiceSecondsPerPeriod?: number };
function normalisePlan(raw: RawPlan): Plan {
  const voiceMinutes = raw.voiceSecondsPerPeriod
    ? Math.round(raw.voiceSecondsPerPeriod / 60) : null;
  return {
    id: raw.id ?? '',
    name: raw.name ?? '',
    tagline: raw.tagline ?? '',
    priceLabel: raw.priceLabel
      ?? (raw.amountMinor ? `$${(raw.amountMinor / 100).toFixed(2)}` : '$0'),
    amountMinor: raw.amountMinor ?? 0,
    currency: raw.currency ?? 'USD',
    interval: raw.interval ?? 'free',
    benefits: raw.benefits ?? (voiceMinutes ? [`${voiceMinutes} AI tutor minutes per month`] : []),
    limits: raw.limits ?? (voiceMinutes
      ? [{ label: 'Tutor minutes', value: `${voiceMinutes} / month` }] : []),
    recommended: raw.recommended,
  };
}

function stripLessonKey(lesson: Lesson): Lesson {
  return {
    ...lesson,
    blocks: (lesson.blocks ?? []).map((block) => {
      if (!block.question) return block;
      const { correctIndex: _ci, explanation: _ex, ...question } = block.question;
      return { ...block, question };
    }),
  };
}

export class HttpRepository implements LerivoRepository {
  /** Active text conversation per scenario, created lazily (contract §6). */
  private conversationByScenario = new Map<string, string>();

  async listCourses(): Promise<Course[]> {
    return (await apiList<RawCourse>('/courses')).map(normaliseCourse);
  }
  async getCourse(id: string): Promise<Course> {
    return normaliseCourse(await apiRequest<RawCourse>(`/courses/${encodeURIComponent(id)}`));
  }
  async listLessons(courseId?: string): Promise<Lesson[]> {
    const path = courseId ? `/lessons?courseId=${encodeURIComponent(courseId)}` : '/lessons';
    const lessons = await apiList<RawLesson>(path);
    return lessons
      .map(normaliseLesson)
      .filter((lesson) => !courseId || lesson.courseId === courseId);
  }
  async getLesson(id: string): Promise<Lesson> {
    return normaliseLesson(await apiRequest<RawLesson>(`/lessons/${encodeURIComponent(id)}`));
  }
  listVocabulary(): Promise<VocabularyItem[]> {
    return apiList<VocabularyItem>('/vocabulary');
  }
  getVocabulary(id: string): Promise<VocabularyItem> {
    return apiRequest<VocabularyItem>(`/vocabulary/${encodeURIComponent(id)}`);
  }
  listTutorModes(): Promise<TutorMode[]> {
    return apiList<TutorMode>('/tutor/modes');
  }
  listScenarios(modeId?: string): Promise<Scenario[]> {
    const path = modeId ? `/tutor/scenarios?modeId=${encodeURIComponent(modeId)}` : '/tutor/scenarios';
    return apiList<Scenario>(path);
  }
  getScenario(id: string): Promise<Scenario> {
    return apiRequest<Scenario>(`/tutor/scenarios/${encodeURIComponent(id)}`);
  }
  listAssessmentTypes(): Promise<AssessmentType[]> {
    return apiList<AssessmentType>('/assessments/types');
  }
  /**
   * Questions are only available inside a server attempt (contract §7),
   * so cooldown/quota/scoring cannot be bypassed. Screens must use
   * assessmentApi.startAttempt instead; this stays for interface parity
   * with the demo mock and fails honestly.
   */
  async getAssessmentQuestions(_typeId: string): Promise<AssessmentQuestion[]> {
    throw new RepositoryError(
      'UNPROCESSABLE',
      'Assessment questions are only available inside a started attempt.',
    );
  }
  async listPlans(): Promise<Plan[]> {
    return (await apiList<RawPlan>('/plans')).map(normalisePlan);
  }
  listMilestones(): Promise<Milestone[]> {
    return apiList<Milestone>('/milestones');
  }
  listFaqs(): Promise<FaqItem[]> {
    return apiList<FaqItem>('/faqs');
  }

  async tutorReply(
    input: string,
    scenario: Scenario,
    correctionStyle: 'gentle' | 'balanced' | 'detailed',
  ): Promise<TutorReply> {
    let conversationId = this.conversationByScenario.get(scenario.id);
    if (!conversationId) {
      const conversation = await apiRequest<{ id: string }>('/conversations', {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: {
          setup: {
            modeId: scenario.modeId,
            scenarioId: scenario.id,
            difficulty: scenario.level,
            style: 'guided',
            voice: 'default',
            accent: 'American',
            correction: correctionStyle,
            durationMinutes: 5,
          },
        },
      });
      conversationId = conversation.id;
      this.conversationByScenario.set(scenario.id, conversationId);
    }
    const result = await apiRequest<{ tutorReply: TutorReply }>(
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: 'POST', body: { text: input }, idempotencyKey: newIdempotencyKey() },
    );
    return result.tutorReply;
  }

  writingFeedback(text: string, prompt: string): Promise<WritingFeedback> {
    return apiRequest<WritingFeedback>('/writing/feedback', {
      method: 'POST', body: { text, prompt }, idempotencyKey: newIdempotencyKey(),
    });
  }

  /** Offline is detected from real network failures, not a demo switch. */
  setOffline(_offline: boolean): void {
    // No-op by design (contract §11).
  }
}

export { stripQuestionKey };
