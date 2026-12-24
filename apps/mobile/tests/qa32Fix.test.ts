// Regression tests QA32 putaran 2 (doc 32 -> 33) — pure helpers.
// Run: npm run test:qa32
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ABANDON_DIALOG_BODY, assessmentPauseExpired, checkoutPreviewTotalMinor,
  consentToggleAfterFailure, lessonModeMismatch, parseBootstrapSnapshot,
  PLACEMENT_RETAKE_POLICY, scrollAffordanceVisible,
  serializeBootstrapSnapshot,
} from '../src/domain/format';
import { assessmentTypes } from '../src/data/seed';

test('Q32-T1: abandon dialog + policy state no lockout before submit', () => {
  assert.match(ABANDON_DIALOG_BODY, /start again right away/);
  assert.match(ABANDON_DIALOG_BODY, /does not start the 14-day/);
  assert.match(ABANDON_DIALOG_BODY, /only .*after a submitted result/);
  assert.match(PLACEMENT_RETAKE_POLICY, /Abandoning before you submit does not lock you out/);
  const placement = assessmentTypes.find((t) => t.id === 'placement');
  assert.match(placement?.retakePolicy ?? '', /Abandoning/);
});

test('Q32-S2: pause screen knows an expired attempt', () => {
  const now = 1_700_000_000_000;
  assert.equal(assessmentPauseExpired(now - 1, now), true);
  assert.equal(assessmentPauseExpired(now + 60_000, now), false);
  assert.equal(assessmentPauseExpired(null, now), false);
  assert.equal(assessmentPauseExpired(undefined, now), false);
});

test('Q32-S3: bootstrap snapshot round-trips, expires, rejects junk', () => {
  const now = 1_700_000_000_000;
  const data = { user: { id: 'u1', name: 'A' }, progress: { xp: 10 } };
  const raw = serializeBootstrapSnapshot(data, now);
  const parsed = parseBootstrapSnapshot<typeof data>(raw, now + 1000);
  assert.equal(parsed?.savedAt, now);
  assert.equal(parsed?.data.user.id, 'u1');
  assert.equal(parseBootstrapSnapshot(raw, now + 8 * 24 * 3600 * 1000), null);
  assert.equal(parseBootstrapSnapshot('{"v":1,"savedAt":1,"data":{}}', now), null);
  assert.equal(parseBootstrapSnapshot('not json', now), null);
  assert.equal(parseBootstrapSnapshot(null, now), null);
});

test('Q32-S1: failed consent toggle reverts to server truth', () => {
  assert.equal(consentToggleAfterFailure(false), false);
  assert.equal(consentToggleAfterFailure(true), true);
});

test('Q32-R1: kind-framed players reject other lesson kinds', () => {
  assert.equal(lessonModeMismatch('grammar', 'speaking'), true);
  assert.equal(lessonModeMismatch('listening', 'speaking'), true);
  assert.equal(lessonModeMismatch('reading', undefined), true);
  assert.equal(lessonModeMismatch('grammar', 'grammar'), false);
  assert.equal(lessonModeMismatch('content', 'speaking'), false);
});

test('Q32-R3: checkout preview total is the listed price, no tax', () => {
  assert.equal(checkoutPreviewTotalMinor(3999), 3999);
  assert.equal(checkoutPreviewTotalMinor(499), 499);
});

test('DT1: scroll affordance only while content hides below fold', () => {
  assert.equal(scrollAffordanceVisible(
    { contentHeight: 1600, viewportHeight: 700, offsetY: 0 }), true);
  assert.equal(scrollAffordanceVisible(
    { contentHeight: 1600, viewportHeight: 700, offsetY: 850 }), false);
  assert.equal(scrollAffordanceVisible(
    { contentHeight: 650, viewportHeight: 700, offsetY: 0 }), false);
  assert.equal(scrollAffordanceVisible(
    { contentHeight: 0, viewportHeight: 0, offsetY: 0 }), false);
});
