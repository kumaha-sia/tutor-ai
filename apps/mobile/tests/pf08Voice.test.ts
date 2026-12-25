// PF08 Voice live regression (client side): setup choices are sent to
// the server, Ready checks provider availability and labels blockers,
// ellipsis is transcript (not a hidden End), results show XP truth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => fs.existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const screen = fs.readFileSync(path.join(MOBILE, 'src/screens/tutor.tsx'), 'utf8');
const client = fs.readFileSync(path.join(MOBILE, 'src/data/voiceLive.ts'), 'utf8');

test('setup style/persona/accent are sent on create', () => {
  assert.ok(screen.includes('style: setup.style'));
  assert.ok(screen.includes('voicePersona: setup.voice'));
  assert.ok(screen.includes('accent: setup.accent'));
  assert.ok(client.includes("params.voicePersona ? { voicePersona: params.voicePersona }"));
});
test('ready screen checks provider availability', () => {
  assert.ok(client.includes("'/voice/availability'"));
  assert.ok(screen.includes('Voice tutor unavailable right now'));
  assert.ok(screen.includes('providerReady'));
});
test('disabled start labels the blocker', () => {
  assert.ok(screen.includes("'Agree below to start'"));
  assert.ok(screen.includes("'Not enough voice minutes'"));
});
test('no hidden end behind ellipsis, no duplicate mute/end chips', () => {
  assert.ok(!screen.includes('ellipsis-horizontal'));
  assert.ok(!screen.includes('End & see results'));
});
test('results show XP truth', () => {
  assert.ok(screen.includes('XP earned'));
  assert.ok(client.includes('xpEarned'));
});
