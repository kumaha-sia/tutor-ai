// PF12 Progress/milestones regression (client side): achievements
// preview shows earned first, speaking decline is labelled honestly,
// radar covers all seven skills, milestone hero is not duplicated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const screen = readFileSync(path.join(MOBILE, 'src/screens/progressProfile.tsx'), 'utf8');

test('achievements preview sorts earned first', () => {
  assert.ok(screen.includes('Number(Boolean(b.achieved)) - Number(Boolean(a.achieved))'));
});

test('speaking decline is shown, not hidden as no growth', () => {
  assert.ok(screen.includes("state.progress.speakingGrowthPercent < 0"));
  assert.ok(screen.includes("t('speakingTimeDippedThisWeekAShort')"));
});

test('radar covers reading and writing too', () => {
  assert.ok(screen.includes("{ label: t('reading'), value: skill('reading') }"));
  assert.ok(screen.includes("{ label: t('writing'), value: skill('writing') }"));
});

test('milestone hero not duplicated in coming up; steady copy', () => {
  assert.ok(screen.includes('m.id !== next?.id'));
  assert.ok(screen.includes("t('steadyAcrossYourLastScoredActivities'"));
  assert.ok(!screen.includes('Up ${detail.trend[detail.trend.length - 1] - detail.trend[0]} points across your last ${detail.trend.length} scored activities.`\n              : \'A dip'));
});
