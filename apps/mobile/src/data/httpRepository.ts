// HttpRepository: LerivoRepository over the real API (docs/bmad/21).
// Catalogue payloads are the full contract shapes now (course
// outcome/topics/skills/icon/prerequisites/proOnly, lesson
// kind/skill/duration/xpReward/vocabularyIds/blocks, plan
// tagline/benefits/limits/recommended incl. premium-annual), so the
// old subset normalisation with invented defaults ("Grammar · 5 min ·
// 20 XP", synthesised plan benefits) is gone. Answer keys are still
// stripped defensively so no screen can score locally.
import {
  AssessmentQuestion, AssessmentType, ConversationSetup, Course, FaqItem,
  Lesson, Milestone, Plan, Scenario, TutorMode, VocabularyItem,
} from '../domain/types';
import { conversationApi, stripQuestionKey, userApi } from './api';
import { courseDisplayCopy, vocabularyDisplayDefinition } from '../domain/format';
import { apiList, apiRequest, newIdempotencyKey } from './httpClient';
import {
  LerivoRepository, PronunciationPhrase, RepositoryError, TutorReply,
  WritingFeedback,
} from './repository';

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

const LEGACY_SEED_DESCRIPTION = 'Seed course proving the catalog pipeline; not the final curriculum.';
function honestCourseCopy(course: Course): Course {
  const legacy = course.description === LEGACY_SEED_DESCRIPTION;
  const description = legacy
    ? 'Start from zero: greetings, introductions, numbers, family, daily routines, and ordering food — short lessons with instant feedback.'
    : course.description;
  const prerequisites = course.prerequisites === 'None. Starter course.'
    ? 'None — start here if you are new to English.'
    : course.prerequisites;
  return courseDisplayCopy({ ...course, description, prerequisites });
}

/** Imported vocabulary has an Indonesian meaning but no English
 *  definition or part of speech (authoring schema): surface the
 *  meaning as the definition instead of rendering blank cards. */
function honestVocabulary(item: VocabularyItem): VocabularyItem {
  return { ...item, definition: vocabularyDisplayDefinition(item) };
}

export class HttpRepository implements LerivoRepository {
  /** Active text conversation per scenario for one-off replies. */
  private conversationByScenario = new Map<string, string>();

  async listCourses(): Promise<Course[]> {
    return (await apiList<Course>('/courses')).map(honestCourseCopy);
  }
  async getCourse(id: string): Promise<Course> {
    return honestCourseCopy(await apiRequest<Course>(`/courses/${encodeURIComponent(id)}`));
  }
  async listLessons(courseId?: string): Promise<Lesson[]> {
    const path = courseId ? `/lessons?courseId=${encodeURIComponent(courseId)}` : '/lessons';
    const lessons = await apiList<Lesson>(path);
    return lessons
      .map(stripLessonKey)
      .filter((lesson) => !courseId || lesson.courseId === courseId);
  }
  async getLesson(id: string): Promise<Lesson> {
    return stripLessonKey(await apiRequest<Lesson>(`/lessons/${encodeURIComponent(id)}`));
  }
  async listVocabulary(): Promise<VocabularyItem[]> {
    return (await apiList<VocabularyItem>('/vocabulary')).map(honestVocabulary);
  }
  async getVocabulary(id: string): Promise<VocabularyItem> {
    return honestVocabulary(
      await apiRequest<VocabularyItem>(`/vocabulary/${encodeURIComponent(id)}`),
    );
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
   * Questions are only available inside a server attempt, so
   * cooldown/scoring cannot be bypassed. Screens use
   * assessmentApi.startAttempt; this stays for interface parity with
   * the demo mock and fails honestly.
   */
  async getAssessmentQuestions(_typeId: string): Promise<AssessmentQuestion[]> {
    throw new RepositoryError(
      'UNPROCESSABLE',
      'Assessment questions are only available inside a started attempt.',
    );
  }
  listPlans(): Promise<Plan[]> {
    return apiList<Plan>('/plans');
  }
  /** Definitions only; per-user values come from listMyMilestones. */
  listMilestones(): Promise<Milestone[]> {
    return apiList<Milestone>('/milestones');
  }
  listMyMilestones(): Promise<Milestone[]> {
    return userApi.milestones();
  }
  listFaqs(): Promise<FaqItem[]> {
    return apiList<FaqItem>('/faqs');
  }
  listPronunciationPhrases(): Promise<PronunciationPhrase[]> {
    return apiList<PronunciationPhrase>('/pronunciation/phrases');
  }

  /**
   * One-off tutor reply (lesson speaking block). The full setup the
   * learner chose is stored server-side with the conversation; when
   * no setup is passed, the scenario's own level/mode are used rather
   * than invented defaults.
   */
  async tutorReply(
    input: string,
    scenario: Scenario,
    correctionStyle: 'gentle' | 'balanced' | 'detailed',
    setup?: ConversationSetup,
  ): Promise<TutorReply> {
    let conversationId = this.conversationByScenario.get(scenario.id);
    if (!conversationId) {
      const conversation = await conversationApi.create(setup ?? {
        modeId: scenario.modeId,
        scenarioId: scenario.id,
        difficulty: scenario.level,
        style: 'guided',
        voice: 'default',
        accent: 'American',
        correction: correctionStyle,
        durationMinutes: 5,
      });
      conversationId = conversation.id;
      this.conversationByScenario.set(scenario.id, conversationId);
    }
    try {
      const result = await conversationApi.sendMessage(conversationId, input);
      return result.tutorReply;
    } catch (e) {
      // A finished/expired conversation cannot take new messages;
      // forget it so the next reply starts a fresh one.
      if (e instanceof RepositoryError && (e.status === 404 || e.status === 409)) {
        this.conversationByScenario.delete(scenario.id);
      }
      throw e;
    }
  }

  writingFeedback(text: string, prompt: string, lessonId?: string): Promise<WritingFeedback> {
    return apiRequest<WritingFeedback>('/writing/feedback', {
      method: 'POST',
      body: lessonId ? { text, prompt, lessonId } : { text, prompt },
      idempotencyKey: newIdempotencyKey(),
    });
  }

  /** Offline is detected from real network failures, not a demo switch. */
  setOffline(_offline: boolean): void {
    // No-op by design (contract §11).
  }
}

export { stripQuestionKey };
