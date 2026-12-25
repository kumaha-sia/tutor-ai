// Adaptive FE integration (docs/bmad/54): honest mastery helpers,
// review-result application, ID/EN copy parity for the new keys, and
// source wiring (endpoints, Idempotency-Key, Accept-Language,
// language sync, screens rendering server data — demo invents none).
// Run: npm run test:adaptive
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  AdaptiveState, REVIEW_GRADES, applyReviewResult, masteryStatusKey,
  reviewIntervalLabel, weakestMastery,
} from '../src/domain/adaptive';
import { setCurrentLanguage, strings, t } from '../src/i18n/strings';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => fs.existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(MOBILE, rel), 'utf8');

const adaptive = (): AdaptiveState => ({
  language: 'id', estimatedLevel: 'A1', focusSkill: 'grammar',
  mastery: [
    { skill: 'speaking', mastery: null, status: 'no_evidence', evidenceCount: 0, evidenceBySource: { lesson: 0, assessment: 0, review: 0 }, lastEvidenceAt: null, trend: [] },
    { skill: 'grammar', mastery: 40, status: 'emerging', evidenceCount: 2, evidenceBySource: { lesson: 2, assessment: 0, review: 0 }, lastEvidenceAt: '2026-12-26T01:00:00Z', trend: [40] },
    { skill: 'vocabulary', mastery: 75, status: 'proficient', evidenceCount: 1, evidenceBySource: { lesson: 0, assessment: 0, review: 1 }, lastEvidenceAt: '2026-12-26T01:00:00Z', trend: [75] },
  ],
  recommendedLesson: null, recommendations: [], pathComplete: false,
  lessonsCompleted: 1, lessonsTotal: 7,
  dueReviews: [{
    id: 'v-polite', word: 'polite', partOfSpeech: 'adjective', phonetic: '/p/',
    definition: 'Showing good manners.', example: 'It is polite to say thank you.',
    translationId: 'sopan', related: [], level: 'A2', repetitions: 0, lapses: 0,
    easeFactor: 2.5, intervalDays: 0, dueAt: '2026-12-26T01:00:00Z',
    lastGrade: null, lastReviewedAt: null,
  }],
  dueReviewCount: 1, nextReviewDueAt: null,
  reviewDeck: { total: 1, due: 1, new: 1, learning: 0, mastered: 0 },
  generatedAt: '2026-12-26T01:00:00Z',
});

test('null mastery is excluded from weakest, never treated as 0', () => {
  const weak = weakestMastery(adaptive().mastery);
  assert.deepEqual(weak.map((m) => m.skill), ['grammar', 'vocabulary']);
  assert.equal(masteryStatusKey('no_evidence'), 'adaptiveNoEvidence');
  assert.equal(masteryStatusKey('mastered'), 'adaptiveStatusMastered');
});

test('review interval label: again minutes, good days', () => {
  const base = {
    vocabularyId: 'v-polite', repetitions: 1, lapses: 0, easeFactor: 2.5,
    lastReviewedAt: '2026-12-26T01:00:00Z', dueReviewCount: 0, replayed: false,
  };
  assert.deepEqual(
    reviewIntervalLabel({ ...base, grade: 0, intervalDays: 0, dueAt: '2026-12-26T01:10:00Z' }),
    { key: 'adaptiveNextReviewInMinutes', vars: { v0: 10 } });
  assert.equal(reviewIntervalLabel({ ...base, grade: 2, intervalDays: 2, dueAt: '2026-12-28T01:00:00Z' }).key,
    'adaptiveNextReviewInDays');
  assert.equal(reviewIntervalLabel({ ...base, grade: 1, intervalDays: 1, dueAt: '2026-12-27T01:00:00Z' }).key,
    'adaptiveNextReviewTomorrow');
});

test('applyReviewResult removes due word and trusts server counts', () => {
  const next = applyReviewResult(adaptive(), {
    vocabularyId: 'v-polite', grade: 2, repetitions: 1, lapses: 0, easeFactor: 2.5,
    intervalDays: 2, dueAt: '2026-12-28T01:00:00Z',
    lastReviewedAt: '2026-12-26T01:00:00Z', dueReviewCount: 0, replayed: false,
  });
  assert.equal(next.dueReviews.length, 0);
  assert.equal(next.dueReviewCount, 0);
  assert.equal(next.reviewDeck.new, 0);
});

test('grade labels exist in ID and EN', () => {
  for (const lang of ['id', 'en'] as const) {
    setCurrentLanguage(lang);
    const labels = REVIEW_GRADES.map((g) => t(g.labelKey));
    assert.equal(new Set(labels).size, 4, lang);
    assert.ok(labels.every((l) => l.length > 0));
  }
  setCurrentLanguage('id');
  assert.equal(t('adaptiveGradeAgain'), 'Ulangi');
  setCurrentLanguage('en');
  assert.equal(t('adaptiveGradeAgain'), 'Again');
  // Parity: every adaptive key present and non-empty in both.
  const keys = Object.keys(strings.en).filter((k) => k.startsWith('adaptive'));
  assert.ok(keys.length >= 40);
  for (const k of keys) {
    assert.ok(strings.id[k as keyof typeof strings.id]?.length > 0, k);
  }
});

test('API client wiring: endpoints + idempotency + bootstrap slice', () => {
  const api = read('src/data/api.ts');
  assert.match(api, /\/me\/adaptive\?limit=/);
  assert.match(api, /\/me\/vocabulary-reviews\/\$\{encodeURIComponent\(id\)\}/);
  assert.match(api, /method: 'POST', body: \{ grade \}, idempotencyKey/);
  assert.match(api, /secondary<AdaptiveState \| null>\('adaptive'/);
});

test('Accept-Language on every request incl. download; language syncs server pref', () => {
  const http = read('src/data/httpClient.ts');
  assert.equal((http.match(/'Accept-Language': appLanguage/g) ?? []).length, 2);
  const ctx = read('src/state/AppContext.tsx');
  assert.match(ctx, /queuePrefs\(\{ accessibility: p \}\)/);
  assert.match(ctx, /pending\.accessibility\?\.appLanguage/);
  assert.match(ctx, /adaptiveApi\.get\(\)/); // refetch localized reasons
  // Pre-login choice is queued and flushed into the new account.
  assert.match(ctx, /flushPrefs\(true, session\.user\.id\)/);
  // Review intent key is stable per word+dueAt+grade for retries.
  assert.match(ctx, /reviewIntentKeys/);
});

test('screens render server adaptive data; demo invents none', () => {
  const home = read('src/screens/homeLearn.tsx');
  assert.match(home, /recommended\?\.title/);
  assert.match(home, /recommended\.reason/);
  assert.match(home, /DueReviewsCard/);
  assert.match(home, /VocabularyReview/);
  const progress = read('src/screens/progressProfile.tsx');
  assert.match(progress, /MasteryList adaptive=\{adaptive\}/);
  const screen = read('src/screens/adaptive.tsx');
  assert.match(screen, /adaptiveUnavailableDemo/);
  assert.match(screen, /m\.mastery === null/);
  assert.match(screen, /actions\.reviewVocabulary\(current\.id, g\)/);
  assert.match(screen, /REVIEW_GRADES\.map/);
  const routes = read('src/navigation/routes.ts');
  assert.match(routes, /VocabularyReview/);
});
