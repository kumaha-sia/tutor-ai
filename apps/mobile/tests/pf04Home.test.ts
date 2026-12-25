// PF04 Home regression: level-card label fit, week badge honesty,
// daily-goal button wording, garbage hash while signed in, and the
// offline->online refetch wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { homeDailyGoalButtonLabel, homeLevelCardLabel, homeWeekBadge } from '../src/domain/format';
import { normalizeHash } from '../src/navigation/webHash';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');

test('level card eyebrow never carries the long provisional label', () => {
  assert.deepEqual(homeLevelCardLabel('Pre-A1','none'), { eyebrow:'LEVEL · XP', sub:'Not placed yet (provisional)' });
  assert.deepEqual(homeLevelCardLabel('B1','assessment'), { eyebrow:'LEVEL B1 · XP', sub:null });
  assert.equal(homeLevelCardLabel('A2','self-estimate').eyebrow, 'LEVEL · XP');
});
test('week badge is met only when today reaches the goal', () => {
  assert.equal(homeWeekBadge(0,10),'pending');
  assert.equal(homeWeekBadge(9,10),'pending');
  assert.equal(homeWeekBadge(10,10),'met');
  assert.equal(homeWeekBadge(25,10),'met');
  assert.equal(homeWeekBadge(5,0),'pending');
});
test('daily goal button says Start until really in progress', () => {
  assert.equal(homeDailyGoalButtonLabel('l1',null),'Start lesson');
  assert.equal(homeDailyGoalButtonLabel('l1','l2'),'Start lesson');
  assert.equal(homeDailyGoalButtonLabel('l1','l1'),'Continue lesson');
  assert.equal(homeDailyGoalButtonLabel(null,null),'Browse lessons');
});
test('garbage hash signed-in lands Home, signed-out lands Welcome', () => {
  assert.equal(normalizeHash('#/ngawur',true),'#/main/home/Home');
  assert.equal(normalizeHash('#/ngawur',false),'#/auth/Welcome');
  assert.equal(normalizeHash('#/ngawur'),'#/auth/Welcome');
  assert.equal(normalizeHash('#/main/home/Home',true),null);
});
test('home refetches its lists when offline clears', () => {
  const src = fs.readFileSync(path.join(MOBILE,'src/screens/homeLearn.tsx'),'utf8');
  const home = src.slice(src.indexOf('HomeScreen'), src.indexOf('LearningPathScreen'));
  assert.ok(/wasOffline\.current && !state\.offline/.test(home));
  assert.ok(/lessons\.retry\(\); vocab\.retry\(\); milestones\.retry\(\)/.test(home));
});
