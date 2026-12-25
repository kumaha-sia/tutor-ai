// Unit tests for audit 26/27 client fixes (pure helpers).
// Run: npm run test:client
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deviceLabel, formatDate, formatDateTime, formatDurationMinutes,
  greetingKeyForHour, lastDays, parseAssessmentDraft, parseLessonAnswers,
  parseOnboardingDraft, trustedLessonCompletion,
} from '../src/domain/format';

test('dates: full ISO never leaks raw, one consistent style', () => {
  assert.equal(formatDate('2026-12-24T08:28:37Z'), '24 Dec 2026');
  assert.equal(formatDate('2026-12-24'), '24 Dec 2026');
  assert.equal(formatDate('not-a-date'), '');
  assert.match(formatDateTime('2026-12-24T08:28:37Z'), /^24 Dec 2026, \d{2}:\d{2}$/);
  assert.equal(formatDateTime('junk'), '');
});

test('duration: no fractional-minute leak', () => {
  assert.equal(formatDurationMinutes(8.116666666666667), '8 min');
  assert.equal(formatDurationMinutes(0.4), '<1 min');
  assert.equal(formatDurationMinutes(0), '0 min');
  assert.equal(formatDurationMinutes(95), '1 h 35 min');
  assert.equal(formatDurationMinutes(120), '2 h');
});

test('greeting follows local hour', () => {
  assert.equal(greetingKeyForHour(8), 'greetingMorning');
  assert.equal(greetingKeyForHour(15), 'greetingAfternoon');
  assert.equal(greetingKeyForHour(19), 'greetingEvening');
  assert.equal(greetingKeyForHour(2), 'greetingNight');
});

test('weekly graph includes today (last entry)', () => {
  const week = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
  assert.deepEqual(lastDays(week, 5), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu']);
});

test('device label is real, not hardcoded mobile', () => {
  assert.deepEqual(
    deviceLabel('web', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36'),
    { deviceName: 'Chrome on Windows', platform: 'web' },
  );
  assert.deepEqual(
    deviceLabel('web', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/605.1'),
    { deviceName: 'Safari on iOS', platform: 'web' },
  );
  assert.deepEqual(deviceLabel('android', '', '14'), { deviceName: 'Android 14 app', platform: 'android' });
});

test('onboarding draft survives refresh, stale/empty rejected', () => {
  const now = Date.now();
  const raw = JSON.stringify({
    goals: ['work'], experience: 'intermediate', dailyMinutes: 20,
    interests: ['Technology'], notificationsChoice: 'enabled',
    microphoneChoice: 'allowed', completed: true, savedAt: now,
  });
  const draft = parseOnboardingDraft(raw, now);
  assert.equal(draft?.completed, true);
  assert.deepEqual(draft?.goals, ['work']);
  assert.equal(parseOnboardingDraft(raw, now + 8 * 24 * 3600 * 1000), null);
  assert.equal(parseOnboardingDraft('{"savedAt":' + now + '}', now), null);
  assert.equal(parseOnboardingDraft('junk', now), null);
});

test('assessment draft is user+type scoped', () => {
  const now = Date.now();
  const raw = JSON.stringify({
    attemptId: 'a1', typeId: 'placement', userId: 'u1',
    questions: [{ id: 'q1' }], index: 3, answers: { q1: '2', bad: 5 },
    deadlineAtMs: now + 60000, startedAt: now, savedAt: now,
  });
  const draft = parseAssessmentDraft(raw, 'u1', 'placement', now);
  assert.equal(draft?.attemptId, 'a1');
  assert.deepEqual(draft?.answers, { q1: '2' });
  assert.equal(parseAssessmentDraft(raw, 'u2', 'placement', now), null);
  assert.equal(parseAssessmentDraft(raw, 'u1', 'skill-check', now), null);
});

test('lesson answers are user+lesson scoped', () => {
  const now = Date.now();
  const raw = JSON.stringify({
    userId: 'u1', lessonId: 'l1', savedAt: now,
    answers: { b1: { questionId: 'q1', value: '1', correct: null }, bad: { x: 1 } },
  });
  assert.deepEqual(parseLessonAnswers(raw, 'u1', 'l1', now),
    { b1: { questionId: 'q1', value: '1', correct: null } });
  assert.deepEqual(parseLessonAnswers(raw, 'u2', 'l1', now), {});
  assert.deepEqual(parseLessonAnswers(raw, 'u1', 'l2', now), {});
});

test('forged LessonComplete XP is rejected/clamped', () => {
  assert.deepEqual(
    trustedLessonCompletion({ claimedXp: 9999, claimedScore: 100, lessonXpReward: 20, isCompleted: false }),
    { trusted: false, xpEarned: 0 },
  );
  const done = trustedLessonCompletion({ claimedXp: 9999, claimedScore: 250, lessonXpReward: 20, isCompleted: true });
  assert.equal(done.trusted, true);
  assert.equal(done.xpEarned, 20);
  assert.equal(done.scorePercent, 100);
  // PF06: claimed 0 means the server awarded 0 for this attempt
  // (e.g. repeat pass after the daily +5) — history must not
  // resurrect the first completion's +20 on that screen.
  const fromHistory = trustedLessonCompletion({ claimedXp: 0, isCompleted: true, historyXp: 20 });
  assert.equal(fromHistory.xpEarned, 0);
});
