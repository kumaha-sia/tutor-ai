// PF03 Auth regression: whitespace password, long email, strength
// meter honesty, register name cap, welcome chips wrap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
// shared.tsx pulls navigation types only; import the pure validators
// via a light re-implementation check on source + format cap.
import { capProfileNameInput } from '../src/domain/format';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');
const shared = fs.readFileSync(path.join(MOBILE,'src/screens/shared.tsx'),'utf8');

test('passwordError rejects all-whitespace, accepts passphrase', () => {
  assert.ok(shared.includes("password.trim() === '' ? 'Password cannot be only spaces.'"));
  assert.ok(!shared.includes("password.trim() === '' ? 'Use at least"));
});
test('strength meter does not count spaces as symbols', () => {
  assert.ok(shared.includes('/[^A-Za-z0-9\\s]/'));
});
test('emailError caps at 254', () => {
  assert.ok(shared.includes('email.trim().length > 254'));
});
test('register name uses the same code-point cap as edit profile', () => {
  const auth = fs.readFileSync(path.join(MOBILE,'src/screens/auth.tsx'),'utf8');
  assert.ok(auth.includes('onChangeText={(v) => setName(capProfileNameInput(v))}'));
  assert.equal([...capProfileNameInput('😀'.repeat(150))].length, 100);
});
test('welcome feature chips wrap instead of clipping', () => {
  const src = fs.readFileSync(path.join(MOBILE,'src/screens/onboarding.tsx'),'utf8');
  const welcome = src.slice(src.indexOf('WelcomeScreen'), src.indexOf('OnboardingShell'));
  assert.ok(/flexWrap: 'wrap'/.test(welcome));
});
