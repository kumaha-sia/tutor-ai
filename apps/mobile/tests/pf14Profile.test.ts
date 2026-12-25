// PF14 Profile/settings regression: email-change honesty reaches
// the user (one toast, not overwritten), devices refresh after a
// password change, export 429 copy stays true after the one-time
// download is used, profile labels are human (no plan slug, no
// "Est. Not placed yet (provisional)", no badge "Not", no "1 topics").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(MOBILE, p), 'utf8');
const profile = read('src/screens/progressProfile.tsx');
const auth = read('src/screens/auth.tsx');
const ctx = read('src/state/AppContext.tsx');
const errorCopy = read('src/data/errorCopy.ts');
const format = read('src/domain/format.ts');

test('email change: caller owns the single honest toast', () => {
  assert.ok(ctx.includes('return emailChanged;'));
  assert.ok(profile.includes('Email change is not available yet — your sign-in email stays the same.'));
  assert.ok(!profile.includes('Changing email needs re-verification'));
});

test('password change refreshes the devices list', () => {
  assert.ok(auth.includes('await actions.refreshBootstrap()'));
});

test('export 429 copy true even after download used; no triple error', () => {
  assert.ok(errorCopy.includes('An unused download link stays valid until it expires.'));
  assert.ok(!errorCopy.includes('your previous download link below is still available'));
});

test('human profile labels', () => {
  assert.ok(profile.includes("'Level not placed yet'"));
  assert.ok(profile.includes('state.subscription.planName'));
  assert.ok(!profile.includes('${state.subscription.planId} · ${state.subscription.status}'));
  assert.ok(profile.includes("topic${prefs.topics.length === 1 ? '' : 's'}"));
  assert.ok(format.includes("'Not placed'"));
  assert.ok(format.includes('Account not deleted. ${detail}'));
});
