// Regression tests for the user-lens fixes (docs/bmad/75, from
// review 72 + remaining 69). Run: npm run test:user75
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  dateOfBirthError, deviceLanguage, dobPartsFromIso, isFirstDayHome,
  isoFromDobParts, parseLastVoiceSetup, planPerDayLabel, planVoicePerDayLabel,
} from '../src/domain/format';
import { setCurrentLanguage, tPhrase } from '../src/i18n/strings';

const src = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

test('72 P0-1: default language follows device locale, ID fallback for Indonesia', () => {
  assert.equal(deviceLanguage(['id-ID']), 'id');
  assert.equal(deviceLanguage(['in-ID']), 'id'); // legacy ISO code
  assert.equal(deviceLanguage(['en-US', 'id-ID']), 'en'); // first served locale wins
  assert.equal(deviceLanguage(['jv-ID']), 'id'); // Indonesian region, other language
  assert.equal(deviceLanguage(['su-ID']), 'id');
  assert.equal(deviceLanguage([], 'Asia/Jakarta'), 'id');
  assert.equal(deviceLanguage(['fr-FR'], 'Asia/Makassar'), 'id');
  assert.equal(deviceLanguage(['fr-FR'], 'Europe/Paris'), 'en');
  assert.equal(deviceLanguage([]), 'en');
  assert.equal(deviceLanguage([null, undefined, '']), 'en');
});

test('72 P0-1: saved language choice wins over the device default', () => {
  const ctx = src('src/state/AppContext.tsx');
  // Initial state: saved draft first, device default only otherwise.
  assert.match(ctx, /savedLang === 'id' \|\| savedLang === 'en'\s*\n?\s*\? savedLang : base\.accessibility\.appLanguage/);
  // Explicit toggle + server preference mark the choice explicit so
  // the async native restore can never override it.
  assert.match(ctx, /languageExplicit\.current = true;\s*\n\s*setAppLanguage\(p\.appLanguage\)/);
  assert.match(ctx, /languageExplicit\.current = true; setAppLanguage\(bootLang\)/);
  assert.doesNotMatch(ctx, /appLanguage: 'en' as const/);
});

test('72 P1-5: first-day Home has no zero metrics and one main call', () => {
  assert.equal(isFirstDayHome({
    completedLessonIds: [], minutesToday: 0,
    weeklyMinutes: [{ minutes: 0 }, { minutes: 0 }],
  }), true);
  assert.equal(isFirstDayHome({
    completedLessonIds: ['l1'], minutesToday: 0, weeklyMinutes: [{ minutes: 0 }],
  }), false);
  assert.equal(isFirstDayHome({
    completedLessonIds: [], minutesToday: 5, weeklyMinutes: [{ minutes: 5 }],
  }), false);
  const home = src('src/screens/homeLearn.tsx');
  const screen = home.slice(
    home.indexOf('export function HomeScreen'),
    home.indexOf('/* ---------------- C2 Learning path'),
  );
  assert.match(screen, /const firstDay = isFirstDayHome\(state\.progress\)/);
  assert.match(screen, /\{firstDay \? \(/); // welcome card instead of metric row
  assert.match(screen, /\{!firstDay \? \(<>/); // quick/daily/recommended/skills hidden
  assert.match(screen, /state\.progress\.streakDays > 0/); // no streak-0 pill
  assert.match(screen, /firstDayBadgeHint/);
});

test('72 P1-7: first-day milestones exist in demo seed at target 1', () => {
  const seed = src('src/data/seed.ts');
  assert.match(seed, /id: 'm-first-lesson'.*target: 1, metric: 'lessons'/);
  assert.match(seed, /id: 'm-first-conversation'.*target: 1, metric: 'conversations'/);
  setCurrentLanguage('id');
  assert.equal(tPhrase('First lesson'), 'Pelajaran pertama');
  assert.equal(tPhrase('First conversation'), 'Percakapan pertama');
  setCurrentLanguage('en');
});

test('72 P1-6: one-tap speaking uses last setup, defaults otherwise', () => {
  const parsed = parseLastVoiceSetup(JSON.stringify({
    modeId: 'interview', scenarioId: 's-int-1', difficulty: 'B2',
    style: 'free-flow', voice: 'Calm', accent: 'British',
    correction: 'gentle', durationMinutes: 10,
  }));
  assert.deepEqual(parsed, {
    modeId: 'interview', scenarioId: 's-int-1', difficulty: 'B2',
    style: 'free-flow', voice: 'Calm', accent: 'British',
    correction: 'gentle', durationMinutes: 10,
  });
  assert.equal(parseLastVoiceSetup(null), null);
  assert.equal(parseLastVoiceSetup('not json'), null);
  assert.equal(parseLastVoiceSetup('{"modeId":"free-talk"}'), null); // no scenario
  const repaired = parseLastVoiceSetup('{"modeId":"free-talk","scenarioId":"s1","difficulty":"Z9","durationMinutes":7}');
  assert.equal(repaired?.difficulty, 'B1');
  assert.equal(repaired?.durationMinutes, 5);
  const tutor = src('src/screens/tutor.tsx');
  assert.match(tutor, /continueSpeaking/);
  assert.match(tutor, /writeDraft\(lastVoiceSetupKey, JSON\.stringify\(setup\)\)/);
  assert.match(tutor, /writeDraft\(lastVoiceSetupKey, JSON\.stringify\(quickSetup\)\)/);
});

test('72 P1-9: DOB parts in Indonesian order, ISO to the API', () => {
  assert.equal(isoFromDobParts('17', '5', '2008'), '2008-05-17');
  assert.equal(isoFromDobParts('7', '05', '2008'), '2008-05-07');
  assert.equal(isoFromDobParts('', '05', '2008'), '');
  assert.equal(isoFromDobParts('17', '05', '208'), '');
  assert.deepEqual(dobPartsFromIso('2008-05-17'), { day: '17', month: '05', year: '2008' });
  // Impossible date still reaches the real-calendar error, age gate intact.
  const now = new Date('2026-12-26T00:00:00Z');
  assert.ok(dateOfBirthError(isoFromDobParts('31', '02', '2008'), now));
  assert.equal(dateOfBirthError(isoFromDobParts('17', '05', '2008'), now), undefined);
  assert.ok(dateOfBirthError(isoFromDobParts('01', '01', '2020'), now)); // under 16
  const auth = src('src/screens/auth.tsx');
  assert.doesNotMatch(auth, /placeholder="2008-05-17"/);
  assert.match(auth, /dobDay/);
  assert.match(auth, /birthdate-day/);
});

test('69 M8 + 72 P1-8: Premium price first, honest per-day framing', () => {
  setCurrentLanguage('id');
  const monthly = planPerDayLabel({ amountMinor: 49000, currency: 'IDR', interval: 'month' });
  assert.match(monthly ?? '', /Rp1\.633\/hari/);
  assert.match(monthly ?? '', /ditagih Rp49\.000 sekali untuk sebulan, bukan harian/);
  const annual = planPerDayLabel({ amountMinor: 399000, currency: 'IDR', interval: 'year' });
  assert.match(annual ?? '', /Rp1\.093\/hari/);
  assert.match(annual ?? '', /bukan harian/);
  assert.equal(planPerDayLabel({ amountMinor: 0, currency: 'IDR', interval: 'free' }), null);
  assert.equal(planPerDayLabel({ amountMinor: 499, currency: 'USD', interval: 'month' }), null);
  const voice = planVoicePerDayLabel([{ label: 'Voice minutes', value: '300 / month' }]);
  assert.match(voice ?? '', /300 menit voice sebulan setara kira-kira 10 menit/);
  assert.equal(planVoicePerDayLabel([{ label: 'Courses', value: 'All courses' }]), null);
  setCurrentLanguage('en');
  const sub = src('src/screens/subscription.tsx');
  const overview = sub.slice(
    sub.indexOf('export function PlanOverviewScreen'),
    sub.indexOf('export function PlanComparisonScreen'),
  );
  // Monthly hero first, no stat grid pushing the price below the fold.
  assert.match(overview, /month: 0, year: 1, free: 2/);
  assert.doesNotMatch(overview, /flexBasis: '47%'/);
  assert.match(overview, /planPerDayLabel\(plan\)/);
});

test('72 P0-3: FAQ seed states Midtrans checkout honestly, localized', () => {
  const seed = src('src/data/seed.ts');
  assert.match(seed, /How do I pay for Premium\?/);
  assert.match(seed, /secure Midtrans page/);
  assert.doesNotMatch(seed, /checkout is not yet available/);
  setCurrentLanguage('id');
  assert.equal(tPhrase('How do I pay for Premium?'), 'Bagaimana cara membayar Premium?');
  const cancelId = tPhrase(
    'Profile → Subscription → Cancel subscription. You keep Premium until the end of the paid period. Premium does not renew automatically, so there is no surprise renewal charge; buy again when you want another period.');
  assert.match(cancelId, /tidak diperpanjang otomatis/);
  setCurrentLanguage('en');
});
