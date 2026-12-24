// Regression tests QA36 putaran 4 (doc 36 -> 37): the two low
// cosmetic findings, fixed at the root.
// Run: npm run test:qa36
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  avatarInitials, capCodePoints, capProfileNameInput,
  PROFILE_NAME_MAX, profileNameError, supportMessageError,
} from '../src/domain/format';

const src = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const hasLoneSurrogate = (s: string) =>
  [...s].some((ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    return cp >= 0xd800 && cp <= 0xdfff;
  });

test('Q36-R1: name cap counts code points, emoji never split', () => {
  // Exact doc-36 repro shape: 1 letter + emoji past the limit.
  const input = `A${'😀'.repeat(120)}`;
  const capped = capProfileNameInput(input);
  assert.equal([...capped].length, PROFILE_NAME_MAX);
  assert.equal(capped, `A${'😀'.repeat(99)}`);
  assert.ok(!capped.includes('�'), 'no replacement character');
  assert.ok(!hasLoneSurrogate(capped), 'no lone surrogate');
  // 60 whole emoji (120 UTF-16 units) fit, matching the server's
  // 100-rune rule that already accepted them via API.
  assert.equal(capProfileNameInput('😀'.repeat(60)), '😀'.repeat(60));
  assert.equal(profileNameError('😀'.repeat(60)), undefined);
  // Already-broken input: lone surrogates are dropped, not kept.
  assert.equal(capCodePoints('A\uD83D B', 100), 'A B');
  assert.equal(capProfileNameInput('Sari'), 'Sari');
});

test('Q36-R1: Edit profile uses code-point cap, no native maxLength', () => {
  const screen = src('src/screens/progressProfile.tsx');
  assert.match(screen, /capProfileNameInput\(v\)/);
  assert.doesNotMatch(screen, /maxLength=\{100\}/);
});

test('Q36-R1: avatar initials never split an emoji', () => {
  assert.equal(avatarInitials('Sari Rahayu'), 'SR');
  const emoji = avatarInitials('😀 Sari');
  assert.ok(!hasLoneSurrogate(emoji));
  assert.equal([...emoji].length, 2);
  assert.equal(avatarInitials(''), '');
});

test('Q36-R2: support error separates empty from too-long', () => {
  assert.match(supportMessageError('') ?? '', /required/i);
  assert.match(supportMessageError('   ') ?? '', /required/i);
  const tooLong = supportMessageError('x'.repeat(4001)) ?? '';
  assert.match(tooLong, /too long/i);
  assert.match(tooLong, /4000/);
  assert.doesNotMatch(tooLong, /required/i);
  // Boundary + code-point counting (emoji = 1, like server runes).
  assert.equal(supportMessageError('x'.repeat(4000)), undefined);
  assert.equal(supportMessageError('😀'.repeat(4000)), undefined);
  assert.match(supportMessageError('😀'.repeat(4001)) ?? '', /too long/i);
  assert.equal(supportMessageError('help me please'), undefined);
});

test('Q36-R2: Help screen validates before send with that wording', () => {
  const screen = src('src/screens/progressProfile.tsx');
  assert.match(screen, /supportMessageError\(message\)/);
  assert.match(screen, /supportMessageError\(v\)/);
});
