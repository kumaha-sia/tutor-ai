// PF02 Onboarding regression: draft validation, empty-finish guard,
// honest plan level, reminder persistence wiring, honest mic label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  parseOnboardingDraft, firstMissingOnboardingStep,
  ONBOARDING_GOAL_IDS, ONBOARDING_EXPERIENCE_IDS, ONBOARDING_DAILY_MINUTES, ONBOARDING_INTERESTS,
} from '../src/domain/format';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');
const draft = (o: object) => JSON.stringify({ savedAt: Date.now(), ...o });

test('tampered draft values are dropped, not trusted', () => {
  const d = parseOnboardingDraft(draft({
    goals: ['<script>x</script>', 'daily', 'daily'], experience: 'hacked',
    dailyMinutes: 99999, interests: ['<b>XSS</b>', 'Travel', 'Travel'],
    notificationsChoice: 'enabled', microphoneChoice: 'allowed', completed: true,
  }));
  assert.deepEqual(d?.goals, ['daily']);
  assert.equal(d?.experience, '');
  assert.equal(d?.dailyMinutes, 10);
  assert.deepEqual(d?.interests, ['Travel']);
  assert.equal(d?.completed, false, 'no experience -> not complete');
});
test('legit complete draft survives intact incl. reminderTime', () => {
  const d = parseOnboardingDraft(draft({
    goals: ['work'], experience: 'upper', dailyMinutes: 20, interests: ['Career'],
    notificationsChoice: 'enabled', microphoneChoice: 'text-only', completed: true, reminderTime: '21:00',
  }));
  assert.equal(d?.completed, true); assert.equal(d?.reminderTime, '21:00');
  assert.equal(parseOnboardingDraft(draft({ goals:['work'], reminderTime:'25:99' }))?.reminderTime, undefined);
});
test('firstMissingOnboardingStep order', () => {
  assert.equal(firstMissingOnboardingStep({goals:[],experience:'',interests:[]}), 'OnboardingGoal');
  assert.equal(firstMissingOnboardingStep({goals:['daily'],experience:'',interests:[]}), 'OnboardingExperience');
  assert.equal(firstMissingOnboardingStep({goals:['daily'],experience:'unsure',interests:[]}), 'OnboardingInterests');
  assert.equal(firstMissingOnboardingStep({goals:['daily'],experience:'unsure',interests:['Travel']}), null);
});
test('allowed-value lists mirror onboardingOptions in seed', () => {
  const seed = fs.readFileSync(path.join(MOBILE,'src/data/seed.ts'),'utf8');
  for (const id of [...ONBOARDING_GOAL_IDS, ...ONBOARDING_EXPERIENCE_IDS]) assert.ok(seed.includes(`id: '${id}'`), id);
  for (const i of ONBOARDING_INTERESTS) assert.ok(seed.includes(`'${i}'`), i);
  assert.ok(seed.includes(`dailyMinutes: [${ONBOARDING_DAILY_MINUTES.join(', ')}]`));
});
test('plan level fallback is honest; mic button does not promise a permission prompt', () => {
  const src = fs.readFileSync(path.join(MOBILE,'src/screens/onboarding.tsx'),'utf8');
  assert.ok(!src.includes("?? 'B1'"), 'empty experience must not show B1');
  assert.ok(src.includes("t('toBePlaced')"));
  assert.ok(!src.includes('Continue to microphone permission'));
  assert.ok(src.includes('firstMissingOnboardingStep(state.onboarding)'));
});
test('reminder time persists pre-account via draft (AppContext wiring)', () => {
  const ctx = fs.readFileSync(path.join(MOBILE,'src/state/AppContext.tsx'),'utf8');
  assert.ok(/reminderTime: p\.reminderTime/.test(ctx));
  assert.ok(/const \{ savedAt: _savedAt, reminderTime, \.\.\.answers \} = draft/.test(ctx),
    'reminderTime stripped from onboarding payload answers');
});
