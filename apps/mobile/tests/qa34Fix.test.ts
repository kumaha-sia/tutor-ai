// Regression tests QA34 putaran 3 (doc 34 -> 35).
// Run: npm run test:qa34
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ASSESSMENT_PAUSE_BODY_API, ASSESSMENT_PAUSE_BODY_DEMO,
  ASSESSMENT_TIMED_RULE, assessmentResumeIndex, deleteAccountErrorCopy,
  lessonAnswersFromServer, mergeLessonAnswers, mergeServerAnswers,
  scrollHintPlacement, SUPPORT_SENT_BODY_API, SUPPORT_SENT_BODY_DEMO,
} from '../src/domain/format';

const src = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

test('Q34-S1: server answers restore cross-context, local same-attempt wins', () => {
  const ids = ['aq1', 'aq2', 'aq7'];
  // Fresh context: no local draft, server answers come back whole.
  assert.deepEqual(
    mergeServerAnswers({ aq1: '1', aq2: '2', aq7: 'a|b|c' }, {}, ids),
    { aq1: '1', aq2: '2', aq7: 'a|b|c' },
  );
  // Same device: an unsaved local answer overlays the server copy.
  assert.deepEqual(
    mergeServerAnswers({ aq1: '1', aq2: '2' }, { aq2: '0' }, ids),
    { aq1: '1', aq2: '0' },
  );
  // Answers outside this attempt never resurrect.
  assert.deepEqual(
    mergeServerAnswers({ aq1: '1', bogus: 'x' }, { other: 'y' }, ids),
    { aq1: '1' },
  );
  assert.deepEqual(mergeServerAnswers(undefined, {}, ids), {});
});

test('Q34-S1: resume opens at first incomplete, all-done at last', () => {
  const qs = [
    { id: 'aq1', kind: 'multiple-choice' },
    { id: 'aq7', kind: 'matching', matchingLeft: ['a', 'b', 'c'] },
    { id: 'aq8', kind: 'multiple-choice' },
  ];
  assert.equal(assessmentResumeIndex(qs, {}), 0);
  assert.equal(assessmentResumeIndex(qs, { aq1: '1' }), 1);
  // Partial matching is not complete.
  assert.equal(assessmentResumeIndex(qs, { aq1: '1', aq7: 'x||' }), 1);
  assert.equal(
    assessmentResumeIndex(qs, { aq1: '1', aq7: 'x|y|z' }), 2,
  );
  // 6/6-style all answered: last question, Submit in reach.
  assert.equal(
    assessmentResumeIndex(qs, { aq1: '1', aq7: 'x|y|z', aq8: '0' }), 2,
  );
  // Same-device draft position is preserved and clamped.
  assert.equal(assessmentResumeIndex(qs, { aq1: '1' }, 0), 0);
  assert.equal(assessmentResumeIndex(qs, {}, 99), 2);
});

test('Q34-S1: center/instructions surface the running attempt + Resume', () => {
  const assessment = src('src/screens/assessment.tsx');
  assert.match(assessment, /activeAttempt/);
  // i18n (doc 53): copy lives in the catalog; the screen wires the keys.
  assert.match(assessment, /t\('resumeAnswered'/);
  assert.match(assessment, /t\('assessmentInProgress'\)/);
  assert.match(assessment, /mergeServerAnswers\(\s*attempt\.answers/);
  // Deadline stays honest next to Resume.
  assert.match(src('src/i18n/catalog.ts'), /pausing does not stop it/);
});

test('Q34-S1 lesson: server draft maps to blocks, local overlays', () => {
  const blocks = [
    { id: 'b1', kind: 'explanation' },
    { id: 'b2', kind: 'question', question: { id: 'ex1' } },
    { id: 'b3', kind: 'question', question: { id: 'ex2' } },
  ];
  const server = lessonAnswersFromServer({ ex1: '2', bogus: '0' }, blocks);
  assert.deepEqual(server, {
    b2: { questionId: 'ex1', value: '2', correct: null },
  });
  const merged = mergeLessonAnswers(server, {
    b2: { questionId: 'ex1', value: '1', correct: null },
    b3: { questionId: 'ex2', value: '0', correct: null },
  });
  assert.equal(merged.b2.value, '1');
  assert.equal(merged.b3.value, '0');
  const home = src('src/screens/homeLearn.tsx');
  assert.match(home, /lessonApi\.saveAnswer/);
  assert.match(home, /draftAnswers/);
});

test('Q34-R1: demo pause copy matches the deadline, no timer-stop claim', () => {
  assert.match(ASSESSMENT_TIMED_RULE, /Pausing does not stop the timer/);
  assert.doesNotMatch(ASSESSMENT_TIMED_RULE, /Pausing stops/);
  assert.match(ASSESSMENT_PAUSE_BODY_DEMO, /does not stop the deadline/);
  assert.match(ASSESSMENT_PAUSE_BODY_DEMO, /real app they autosave to the server/);
  assert.match(ASSESSMENT_PAUSE_BODY_API, /autosave to the server/);
  const assessment = src('src/screens/assessment.tsx');
  assert.doesNotMatch(assessment, /Pausing stops the timer/);
  assert.doesNotMatch(assessment, /Timer paused at/);
  // Demo start sets a real deadline like the API attempt.
  assert.match(assessment, /Date\.now\(\) \+ type\.durationMinutes \* 60_000/);
});

test('Q34-R2: scroll hint hugs the right edge, never centred over CTA', () => {
  const withFooter = scrollHintPlacement(true);
  const noFooter = scrollHintPlacement(false);
  assert.equal(withFooter.right, 14);
  assert.ok(withFooter.size <= 40);
  assert.ok(withFooter.bottom > noFooter.bottom);
  const ui = src('src/components/ui.tsx');
  const hint = ui.slice(ui.indexOf('Scroll for more content') - 400,
    ui.indexOf('Scroll for more content') + 200);
  assert.doesNotMatch(hint, /alignSelf: 'center'/);
  assert.match(ui, /scrollHintPlacement\(Boolean\(footer\)\)\.right/);
});

test('Q34-R3: support copy promises no email reply', () => {
  assert.doesNotMatch(SUPPORT_SENT_BODY_API, /who reply by email/);
  assert.match(SUPPORT_SENT_BODY_API, /cannot promise a reply by email/);
  assert.match(SUPPORT_SENT_BODY_DEMO, /no email reply will follow/);
  const profile = src('src/screens/progressProfile.tsx');
  assert.doesNotMatch(profile, /reply by email|replies by email/);
});

test('Q34-R3: delete failure is inline copy stating nothing deleted', () => {
  assert.match(deleteAccountErrorCopy('Wrong password'),
    /Account not deleted\. Wrong password/);
  assert.match(deleteAccountErrorCopy(), /Account not deleted/);
  const profile = src('src/screens/progressProfile.tsx');
  // Both delete entry points attach the error to the form/dialog.
  assert.equal((profile.match(/deleteAccountErrorCopy\(result\.error\)/g) ?? []).length, 2);
  assert.match(profile, /error=\{deleteError \?\? undefined\}/);
  assert.match(profile, /title=\{t\('accountNotDeleted'\)\}/);
});
