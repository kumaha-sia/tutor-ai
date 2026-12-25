// Adaptive engine client contract (docs/bmad/52 + 54). Every number
// here comes from GET /v1/me/adaptive — the client never invents
// mastery, a recommendation, or a review schedule. `mastery: null`
// means "no evidence yet" and must render as such, never as 0.
import { SkillKey } from './types';
import { StringKey } from '../i18n/strings';

export type MasteryStatus =
  | 'no_evidence' | 'emerging' | 'developing' | 'proficient' | 'mastered';

export interface SkillMastery {
  skill: SkillKey;
  /** 0–100, or null when the server has no evidence for this skill. */
  mastery: number | null;
  status: MasteryStatus;
  evidenceCount: number;
  evidenceBySource: { lesson: number; assessment: number; review: number };
  lastEvidenceAt: string | null;
  trend: number[];
}

export type RecommendationReasonCode =
  | 'resume_in_progress' | 'weak_skill_focus' | 'explore_new_skill'
  | 'level_fit' | 'next_in_path';

export interface RecommendedLesson {
  lessonId: string;
  title: string;
  objective: string;
  level: string;
  kind: string;
  skill: SkillKey;
  courseId: string;
  moduleId: string;
  durationMinutes: number;
  xpReward: number;
  proOnly: boolean;
  locked: boolean;
  state: string;
  bestScore: number;
  reasonCode: RecommendationReasonCode;
  /** Already localized by the server (ID/EN) — render as-is. */
  reason: string;
}

export interface DueReview {
  id: string;
  word: string;
  partOfSpeech: string;
  phonetic: string;
  definition: string;
  example: string;
  translationId: string;
  related: string[];
  level: string;
  repetitions: number;
  lapses: number;
  easeFactor: number;
  intervalDays: number;
  dueAt: string;
  lastGrade: number | null;
  lastReviewedAt: string | null;
}

export interface AdaptiveState {
  language: 'id' | 'en';
  estimatedLevel: string;
  focusSkill: SkillKey | null;
  mastery: SkillMastery[];
  recommendedLesson: RecommendedLesson | null;
  recommendations: RecommendedLesson[];
  pathComplete: boolean;
  lessonsCompleted: number;
  lessonsTotal: number;
  dueReviews: DueReview[];
  dueReviewCount: number;
  nextReviewDueAt: string | null;
  reviewDeck: { total: number; due: number; new: number; learning: number; mastered: number };
  generatedAt: string;
}

/** SRS grade: 0 again, 1 hard, 2 good, 3 easy (doc 52). */
export type ReviewGrade = 0 | 1 | 2 | 3;

export interface VocabularyReviewResult {
  vocabularyId: string;
  grade: ReviewGrade;
  repetitions: number;
  lapses: number;
  easeFactor: number;
  intervalDays: number;
  dueAt: string;
  lastReviewedAt: string;
  dueReviewCount: number;
  replayed: boolean;
}

export const REVIEW_GRADES: { grade: ReviewGrade; labelKey: StringKey; hintKey: StringKey }[] = [
  { grade: 0, labelKey: 'adaptiveGradeAgain', hintKey: 'adaptiveGradeAgainHint' },
  { grade: 1, labelKey: 'adaptiveGradeHard', hintKey: 'adaptiveGradeHardHint' },
  { grade: 2, labelKey: 'adaptiveGradeGood', hintKey: 'adaptiveGradeGoodHint' },
  { grade: 3, labelKey: 'adaptiveGradeEasy', hintKey: 'adaptiveGradeEasyHint' },
];

export function masteryStatusKey(status: MasteryStatus): StringKey {
  switch (status) {
    case 'emerging': return 'adaptiveStatusEmerging';
    case 'developing': return 'adaptiveStatusDeveloping';
    case 'proficient': return 'adaptiveStatusProficient';
    case 'mastered': return 'adaptiveStatusMastered';
    default: return 'adaptiveNoEvidence';
  }
}

/** Skills with real evidence, weakest first. Null mastery is excluded
 *  (unknown is not zero) — callers show those as "no evidence". */
export function weakestMastery(mastery: SkillMastery[], limit = 3): SkillMastery[] {
  return mastery
    .filter((m) => m.mastery !== null)
    .sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0))
    .slice(0, limit);
}

export function masteryFor(mastery: SkillMastery[], skill: string): SkillMastery | undefined {
  return mastery.find((m) => m.skill === skill);
}

/** Human interval for a review result: again → minutes, else days. */
export function reviewIntervalLabel(result: VocabularyReviewResult):
  { key: StringKey; vars: Record<string, number> } {
  if (result.intervalDays >= 1) {
    return result.intervalDays === 1
      ? { key: 'adaptiveNextReviewTomorrow', vars: {} }
      : { key: 'adaptiveNextReviewInDays', vars: { v0: result.intervalDays } };
  }
  const minutes = Math.max(1, Math.round(
    (new Date(result.dueAt).getTime() - new Date(result.lastReviewedAt).getTime()) / 60000,
  ));
  return { key: 'adaptiveNextReviewInMinutes', vars: { v0: minutes } };
}

/** Remove a reviewed word locally (used only until the refetch lands;
 *  counts come from the server result, not client arithmetic alone). */
export function applyReviewResult(
  adaptive: AdaptiveState, result: VocabularyReviewResult,
): AdaptiveState {
  const wasDue = adaptive.dueReviews.some((d) => d.id === result.vocabularyId);
  return {
    ...adaptive,
    dueReviews: adaptive.dueReviews.filter((d) => d.id !== result.vocabularyId),
    dueReviewCount: result.dueReviewCount,
    reviewDeck: {
      ...adaptive.reviewDeck,
      due: result.dueReviewCount,
      new: wasDue && result.repetitions <= 1
        ? Math.max(0, adaptive.reviewDeck.new - 1) : adaptive.reviewDeck.new,
    },
  };
}
