// In-memory mock repository over seed data. Simulates latency and an
// offline failure mode so loading/error/retry states are real UI paths.
// No network, no persistence: state resets when the app restarts.
import { LerivoRepository, RepositoryError, TutorReply, WritingFeedback } from './repository';
import {
  assessmentQuestions, assessmentTypes, courses, faqs, lessons, milestones,
  plans, pronunciationPhrases, scenarios, tutorModes, vocabulary,
} from './seed';
import { Scenario } from '../domain/types';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const corrections: { pattern: RegExp; fix: (m: string) => string; why: string }[] = [
  { pattern: /\bI go yesterday\b/i, fix: () => 'I went yesterday', why: 'Use past simple (“went”) with a finished time like “yesterday”.' },
  { pattern: /\bI have went\b/i, fix: () => 'I have gone', why: 'After “have”, use the past participle: “gone”, not “went”.' },
  { pattern: /\bmore better\b/i, fix: () => 'better', why: '“Better” is already comparative — no “more” needed.' },
  { pattern: /\bI am agree\b/i, fix: () => 'I agree', why: '“Agree” is a verb, so no “am” before it.' },
  { pattern: /\bdiscuss about\b/i, fix: () => 'discuss', why: '“Discuss” takes a direct object: discuss the plan.' },
  { pattern: /\bhow about to\b/i, fix: () => 'how about', why: 'After “How about”, use verb-ing: “How about meeting…?”' },
  { pattern: /\bI no (like|want|know)\b/i, fix: (m) => `I don't ${m.split(' ')[2]}`, why: 'Use “don’t” for present negatives: I don’t like…' },
  { pattern: /\byesterday I (go|see|eat|buy)\b/i, fix: (m) => `yesterday I ${{ go: 'went', see: 'saw', eat: 'ate', buy: 'bought' }[m.split(' ')[2].toLowerCase()] ?? m.split(' ')[2]}`, why: 'Finished time (“yesterday”) needs past simple.' },
];

const followUps: Record<string, string[]> = {
  'free-talk': ['What was the best part of that?', 'How did that make you feel?', 'What are you planning next?'],
  roleplay: ['Of course. Anything else for you today?', 'Sure — would you like that to eat in or take away?'],
  pronunciation: ['Good clarity. Try once more, a little slower on the stressed words.'],
  interview: ['Thank you. Can you give me a specific example of that?', 'What did you learn from that experience?'],
  travel: ['Certainly. Breakfast is from seven to ten in the restaurant on the first floor.'],
  workplace: ['Thanks for the update. What support do you need from the team?'],
};

export class MockRepository implements LerivoRepository {
  private offline = false;
  private replyCount = 0;

  setOffline(offline: boolean) { this.offline = offline; }

  private async guard<T>(value: T, ms = 180): Promise<T> {
    await delay(ms);
    if (this.offline) throw new RepositoryError('NETWORK_OFFLINE', 'You appear to be offline. Check your connection and try again.');
    return value;
  }

  listCourses() { return this.guard([...courses]); }
  async getCourse(id: string) {
    const found = courses.find((c) => c.id === id);
    if (!found) throw new RepositoryError('NOT_FOUND', 'That course could not be found.');
    return this.guard(found);
  }
  listLessons(courseId?: string) { return this.guard(lessons.filter((l) => !courseId || l.courseId === courseId)); }
  async getLesson(id: string) {
    const found = lessons.find((l) => l.id === id);
    if (!found) throw new RepositoryError('NOT_FOUND', 'That lesson could not be found.');
    return this.guard(found);
  }
  listVocabulary() { return this.guard([...vocabulary]); }
  async getVocabulary(id: string) {
    const found = vocabulary.find((v) => v.id === id);
    if (!found) throw new RepositoryError('NOT_FOUND', 'That word could not be found.');
    return this.guard(found);
  }
  listTutorModes() { return this.guard([...tutorModes]); }
  listScenarios(modeId?: string) { return this.guard(scenarios.filter((s) => !modeId || s.modeId === modeId)); }
  async getScenario(id: string) {
    const found = scenarios.find((s) => s.id === id);
    if (!found) throw new RepositoryError('NOT_FOUND', 'That scenario could not be found.');
    return this.guard(found);
  }
  listAssessmentTypes() { return this.guard([...assessmentTypes]); }
  getAssessmentQuestions(typeId: string) {
    const subset = typeId === 'lesson-quiz' ? assessmentQuestions.slice(0, 5)
      : typeId === 'skill-check' ? assessmentQuestions.filter((q) => q.skill === 'grammar' || q.skill === 'vocabulary')
      : assessmentQuestions;
    return this.guard([...subset], 260);
  }
  listPlans() { return this.guard([...plans]); }
  listMilestones() { return this.guard([...milestones]); }
  listMyMilestones() { return this.guard([...milestones]); }
  listPronunciationPhrases() { return this.guard([...pronunciationPhrases]); }
  listFaqs() { return this.guard([...faqs]); }

  async tutorReply(input: string, scenario: Scenario, correctionStyle: 'gentle' | 'balanced' | 'detailed'): Promise<TutorReply> {
    await delay(420);
    if (this.offline) throw new RepositoryError('NETWORK_OFFLINE', 'Connection lost. Your message is kept — tap retry when you are back online.');
    const text = input.trim();
    let correction: string | undefined;
    let explanation: string | undefined;
    for (const rule of corrections) {
      const match = text.match(rule.pattern);
      if (match) {
        correction = text.replace(rule.pattern, rule.fix(match[0]));
        explanation = rule.why;
        break;
      }
    }
    const pool = followUps[scenario.modeId] ?? followUps['free-talk'];
    const follow = pool[this.replyCount % pool.length];
    this.replyCount += 1;
    const words = text.split(/\s+/).filter(Boolean).length;
    const praise = correction
      ? 'Almost — one small fix below.'
      : words >= 12 ? 'Great work. That was clear and natural.' : 'Good. Try adding a reason with “because” to extend your answer.';
    const reply: TutorReply = { text: `${praise} ${follow}` };
    if (correction && correctionStyle !== 'gentle') {
      reply.correction = correction;
      reply.explanation = explanation;
    } else if (correction) {
      reply.correction = correction;
    }
    return reply;
  }

  async writingFeedback(text: string, _prompt: string): Promise<WritingFeedback> {
    await delay(500);
    if (this.offline) throw new RepositoryError('NETWORK_OFFLINE', 'Feedback needs a connection. Your draft is saved on this screen.');
    const words = text.trim().split(/\s+/).filter(Boolean);
    const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0);
    const strengths: string[] = [];
    const suggestions: string[] = [];
    if (sentences.length >= 3) strengths.push('Clear structure across several sentences.');
    else suggestions.push('Add more detail — aim for at least three sentences.');
    if (/\b(because|although|however|first|then|finally)\b/i.test(text)) strengths.push('Good linking words connect your ideas.');
    else suggestions.push('Try a linking word such as “because” or “however”.');
    if (/^(hi|hello|dear)\b/i.test(text.trim())) strengths.push('Polite opening.');
    if (!/[.!?]\s*$/.test(text.trim())) suggestions.push('End your final sentence with a full stop.');
    const longSentence = sentences.find((s) => s.split(/\s+/).length > 30);
    if (longSentence) suggestions.push('One sentence is very long — split it for clarity.');
    if (words.length < 40) suggestions.push(`Currently ${words.length} words. Add one or two supporting details.`);
    if (strengths.length === 0) strengths.push('You made a start — now build on it.');
    return {
      summary: suggestions.length === 0 ? 'Clear and well structured. Ready to submit.' : 'A solid draft with a few improvements to make.',
      strengths, suggestions, wordCount: words.length,
    };
  }
}

export const repository: LerivoRepository = new MockRepository();
