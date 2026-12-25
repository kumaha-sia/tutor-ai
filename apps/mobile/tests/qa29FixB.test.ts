// Regression tests QA29 batch B (S1-S14, R1-R9, DS1-DS8, DR1-DR6)
// — pure helpers + demo seed honesty. Run: npm run test:qa29b
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  appearancePreview, assessmentUsageView, checkoutPlanState,
  compareValueLabel, exportContentsLabel, formatBytes, goalCountLabel,
  historyEntryView, homeOfflineView, inboxLabel, isExpectedClientError,
  lastDays, parseRegisterDraft, plural, pronunciationTypedCopy,
  restoredBannerVisible, serializeRegisterDraft, usageRowView,
  weeklyGoalLabel,
} from '../src/domain/format';
import { normalizeHash } from '../src/navigation/webHash';
import { plans } from '../src/data/seed';

test('S2/DS6: assessments usage is cooldown-honest, never Unlimited', () => {
  const view = assessmentUsageView(1);
  assert.doesNotMatch(view.badge + view.body, /unlimited|∞/i);
  assert.match(view.body, /14 days/);
  const row = usageRowView({ label: 'Voice minutes', used: 4, limit: 10, unit: 'minutes' });
  // One number, once: badge carries "left", body carries used/limit.
  assert.equal(row.badge, '6 left');
  assert.doesNotMatch(row.body, /6 left/);
  assert.equal(row.showBigNumber, false);
});

test('S2/DR6: demo plans use locked prices and honest course claims', () => {
  const annual = plans.find((p) => p.id === 'pro-annual');
  const monthly = plans.find((p) => p.id === 'pro-monthly');
  assert.equal(annual?.priceLabel, 'Rp399.000');
  assert.equal(annual?.amountMinor, 399000);
  assert.equal(monthly?.priceLabel, 'Rp49.000');
  assert.equal(monthly?.amountMinor, 49000);
  assert.equal(monthly?.currency, 'IDR');
  for (const p of plans) {
    const text = [...p.benefits, ...p.limits.map((l) => l.value)].join(' ');
    assert.doesNotMatch(text, /All courses|All types|Work and Writing|Priority new content|Annual progress report/);
  }
});

test('S4: appearance preview comes from real user state', () => {
  const preview = appearancePreview({
    levelLabel: 'C1 (provisional self-estimate)', dailyGoalMinutes: 20,
    minutesToday: 5, themeMode: 'dark',
  });
  assert.match(preview.title + preview.subtitle, /C1/);
  assert.match(preview.subtitle, /5 of 20/);
  assert.doesNotMatch(preview.title + preview.subtitle + preview.badges.join(' '), /coffee|B1/);
  assert.equal(preview.progress, 25);
});

test('S5: restored banner dismisses on step change or timeout', () => {
  assert.equal(restoredBannerVisible({ shownStep: 3, currentStep: 3, shownAt: 0, now: 1000 }), true);
  assert.equal(restoredBannerVisible({ shownStep: 3, currentStep: 4, shownAt: 0, now: 1000 }), false);
  assert.equal(restoredBannerVisible({ shownStep: 3, currentStep: 3, shownAt: 0, now: 60_000 }), false);
});

test('S6: register draft keeps name/email, never the password', () => {
  const raw = serializeRegisterDraft({ name: 'Juragan', email: 'j@example.com', marketing: true });
  assert.doesNotMatch(raw, /password/i);
  assert.deepEqual(parseRegisterDraft(raw), { name: 'Juragan', email: 'j@example.com', marketing: true });
  assert.equal(parseRegisterDraft('{"name":1}'), null);
  assert.equal(parseRegisterDraft(null), null);
});

test('S7: offline home is one honest state, no generic mission/word', () => {
  const view = homeOfflineView({ offline: true, lessonsError: 'offline', hasNextLesson: false, hasWord: false });
  assert.equal(view.showMission, false);
  assert.equal(view.showWordOfDay, false);
  assert.equal(view.showSingleOfflineCard, true);
  const online = homeOfflineView({ offline: false, lessonsError: null, hasNextLesson: true, hasWord: true });
  assert.equal(online.showMission, true);
  assert.equal(online.showSingleOfflineCard, false);
});

test('S8: bogus hash normalizes to Welcome; valid hash untouched', () => {
  assert.equal(normalizeHash('#/bogus/route'), '#/auth/Welcome');
  assert.equal(normalizeHash('#/main/learn/CourseDetail?courseId=x'), null);
  assert.equal(normalizeHash(''), null);
  assert.equal(normalizeHash('#/auth/SignIn'), null);
});

test('R2: typed pronunciation copy never claims listening/sound', () => {
  for (const score of [100, 70, 20]) {
    const copy = pronunciationTypedCopy(score, 'Word stress');
    assert.doesNotMatch(copy.note + copy.headline, /listen|sound|heard|audio/i);
    assert.match(copy.note, /typed|words/i);
  }
});

test('R3: server history entry (onboarding, at, scorePct) renders fully', () => {
  const entry = historyEntryView({
    id: 'onboarding', type: 'onboarding', title: 'Onboarding completed',
    at: '2026-12-24T10:00:00Z', durationMinutes: 0, xpEarned: 10,
  });
  assert.equal(entry.date, '2026-12-24T10:00:00Z');
  assert.equal(entry.icon, 'sparkles-outline');
  assert.equal(entry.scoreLabel, 'Plan created');
  const lesson = historyEntryView({
    id: 'h1', type: 'lesson', title: 'Greetings', at: '2026-12-24T10:00:00Z',
    durationMinutes: 5, xpEarned: 20, scorePct: 100,
  });
  assert.equal(lesson.scoreLabel, '100%');
});

test('R4/R5: labels say unread, pluralize, weekly chart is 7 days', () => {
  assert.equal(inboxLabel(2), 'Inbox · 2 unread');
  assert.equal(inboxLabel(0), 'Inbox');
  assert.equal(goalCountLabel(1), '1 goal selected during onboarding.');
  assert.equal(goalCountLabel(3), '3 goals selected during onboarding.');
  assert.equal(plural(1, 'session'), '1 session');
  assert.equal(plural(0, 'session'), '0 sessions');
  const week = lastDays([1, 2, 3, 4, 5, 6, 7], 7);
  assert.equal(week.length, 7);
  assert.equal(weeklyGoalLabel(0, 7), '0 of 7 days met the goal · incl. today');
});

test('R6: unknown checkout plan has no futile retry', () => {
  assert.deepEqual(checkoutPlanState({ loading: false, planFound: false }),
    { kind: 'not-found', canRetry: false });
  assert.equal(checkoutPlanState({ loading: true, planFound: false }).kind, 'loading');
  assert.equal(checkoutPlanState({ loading: false, planFound: true }).kind, 'ready');
});

test('R8: export contents + size are stated, not "everything"', () => {
  assert.match(exportContentsLabel(), /profile/i);
  assert.match(exportContentsLabel(), /conversations/i);
  assert.match(exportContentsLabel(), /no password|never.*password/i);
  assert.equal(formatBytes(1616), '1.6 KB');
  assert.equal(formatBytes(0), '0 B');
});

test('R9: expected 4xx are not client errors to log', () => {
  for (const status of [400, 401, 403, 404, 409, 422, 429]) {
    assert.equal(isExpectedClientError(status), true, String(status));
  }
  assert.equal(isExpectedClientError(500), false);
  assert.equal(isExpectedClientError(503), false);
  assert.equal(isExpectedClientError(undefined), false);
});

test('DS5: compare values wrap on words, never mid-word', () => {
  assert.equal(compareValueLabel('Placement + quizzes'), 'Placement\n+ quizzes');
  assert.equal(compareValueLabel('300 / month'), '300 / month');
  assert.doesNotMatch(compareValueLabel('Placement + quizzes'), /Placemen\nt/);
});
