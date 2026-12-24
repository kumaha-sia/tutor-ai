// Regression tests QA29 batch A (K1, T1-T6, DT1) — pure helpers.
// Run: npm run test:qa29a
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  achievementsView, answerCompleteness, assessmentExpired, defaultTutorDifficulty,
  isWritingLesson, lessonLockView, levelDisplayLabel, markMessageFailed,
  nextLessonForLevel, onboardingReminderCopy, pageBottomPadding,
  profileFieldErrors, profileNameError, wordOfDayFor,
} from '../src/domain/format';

test('K1: locked lesson (server flag, empty blocks) is locked with prerequisite', () => {
  const view = lessonLockView(
    { id: 'l-a1-food', locked: true, prerequisiteLessonId: 'l-a1-introduce', blocks: [] },
    ['l-a1-greetings'],
  );
  assert.equal(view.locked, true);
  assert.equal(view.prerequisiteLessonId, 'l-a1-introduce');
  // Client-side derivation when the flag is absent (course order).
  const derived = lessonLockView(
    { id: 'l3', blocks: [{}] }, ['l1'], ['l1', 'l2', 'l3'],
  );
  assert.deepEqual(derived, { locked: true, prerequisiteLessonId: 'l2' });
  assert.equal(lessonLockView({ id: 'l2', blocks: [{}] }, ['l1'], ['l1', 'l2']).locked, false);
  assert.equal(lessonLockView({ id: 'l2', blocks: [{}] }, ['l1', 'l2'], ['l1', 'l2']).locked, false);
});

test('T1: onboarding reminder copy uses chosen goal, never invented progress', () => {
  const copy = onboardingReminderCopy(20);
  assert.match(copy.title + copy.body, /20 minutes/);
  assert.doesNotMatch(copy.title + copy.body, /6 of 10|done/i);
});

test('T1: achievements show earned first; unearned are not presented as earned', () => {
  const view = achievementsView([
    { id: 'a', title: '500 XP', achieved: false, value: 10, target: 500 },
    { id: 'b', title: 'First lesson', achieved: true, value: 1, target: 1 },
    { id: 'c', title: '1000 XP', achieved: false, value: 10, target: 1000 },
  ]);
  assert.equal(view.earned[0].id, 'b');
  assert.equal(view.next?.id, 'a');
  const none = achievementsView([{ id: 'a', title: '500 XP', achieved: false, value: 10, target: 500 }]);
  assert.equal(none.earned.length, 0);
  assert.equal(none.next?.id, 'a');
});

test('T2: self-estimate level is labelled provisional; assessed is not', () => {
  assert.match(levelDisplayLabel('C1', 'self-estimate'), /C1.*provisional/i);
  assert.doesNotMatch(levelDisplayLabel('C1', 'assessment'), /provisional/i);
  assert.match(levelDisplayLabel('Pre-A1', 'none'), /not placed|provisional/i);
});

test('T2: tutor difficulty follows level unless user chose one', () => {
  assert.equal(defaultTutorDifficulty('C1', 'A1', false), 'C1');
  assert.equal(defaultTutorDifficulty('C1', 'A2', true), 'A2');
  assert.equal(defaultTutorDifficulty('Pre-A1', 'A1', false), 'A1');
  assert.equal(defaultTutorDifficulty('C2', 'A1', false), 'C1');
});

test('T2: mission + word of day follow level as far as catalog allows', () => {
  const lessons = [
    { id: 'a1', level: 'A1' }, { id: 'b1', level: 'B1' }, { id: 'c1', level: 'C1' },
  ];
  assert.equal(nextLessonForLevel(lessons, [], 'C1')?.id, 'c1');
  assert.equal(nextLessonForLevel(lessons.slice(0, 1), [], 'C1')?.id, 'a1');
  assert.equal(nextLessonForLevel(lessons, ['c1'], 'C1')?.id, 'b1');
  const vocab = [
    { id: 'v1', level: 'B1', word: 'although' }, { id: 'v2', level: 'C1', word: 'nuance' },
    { id: 'v3', level: 'A2', word: 'polite' },
  ];
  assert.equal(wordOfDayFor(vocab, 'C1', [])?.word, 'nuance');
  assert.equal(wordOfDayFor(vocab, 'A1', [])?.word, 'polite');
});

test('T3: expired attempt is detected from deadline', () => {
  assert.equal(assessmentExpired(1000, 2000), true);
  assert.equal(assessmentExpired(3000, 2000), false);
  assert.equal(assessmentExpired(null, 2000), false);
});

test('T3: matching completeness counts every pair', () => {
  const q = { kind: 'matching', matchingLeft: ['a', 'b', 'c'] };
  assert.deepEqual(answerCompleteness(q, 'x||'), { complete: false, matched: 1, total: 3 });
  assert.deepEqual(answerCompleteness(q, 'x|y|z'), { complete: true, matched: 3, total: 3 });
  assert.equal(answerCompleteness({ kind: 'multiple-choice' }, '').complete, false);
  assert.equal(answerCompleteness({ kind: 'multiple-choice' }, '1').complete, true);
});

test('T4: name length validated client-side; server fields map to right field', () => {
  assert.match(profileNameError('X'.repeat(300)) ?? '', /too long/i);
  assert.equal(profileNameError('Sari'), undefined);
  const errs = profileFieldErrors({ name: 'Name is too long' });
  assert.equal(errs.name, 'Name is too long');
  assert.equal(errs.email, undefined);
});

test('T5: failed state is per-message and survives a later failure', () => {
  const msgs = [
    { id: 'm1', speaker: 'learner', text: 'one' },
    { id: 'm2', speaker: 'learner', text: 'two' },
  ] as { id: string; speaker: string; text: string; status?: string; error?: string }[];
  const after1 = markMessageFailed(msgs, 'm1', 'provider down');
  const after2 = markMessageFailed(after1, 'm2', 'too long');
  assert.equal(after2[0].status, 'failed');
  assert.equal(after2[0].error, 'provider down');
  assert.equal(after2[1].status, 'failed');
  assert.equal(after2[1].error, 'too long');
});

test('T6: only writing lessons are writing lessons', () => {
  assert.equal(isWritingLesson({ kind: 'speaking', blocks: [{ kind: 'question' }] }), false);
  assert.equal(isWritingLesson({ kind: 'writing', blocks: [] }), true);
  assert.equal(isWritingLesson({ kind: 'mixed', blocks: [{ kind: 'writing' }] }), true);
  assert.equal(isWritingLesson({ kind: 'mixed', writingPrompt: 'Write…', blocks: [] }), true);
});

test('DT1: scroll bottom padding clears footer + bottom nav', () => {
  assert.ok(pageBottomPadding(true, true) >= 160);
  assert.ok(pageBottomPadding(false, true) >= 110);
  assert.ok(pageBottomPadding(false, false) >= 48);
});
