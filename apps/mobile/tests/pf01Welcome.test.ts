// PF01 Welcome regression: double-tap fall-through guard + decorative
// chips must not look like a selected choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { shouldBlockPressAfterScreenChange, PRESS_GUARD_WINDOW_MS } from '../src/domain/format';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');

test('press right after screen change is blocked (double-tap tail)', () => {
  assert.equal(shouldBlockPressAfterScreenChange(1000, 1000), true);
  assert.equal(shouldBlockPressAfterScreenChange(1000, 1000 + PRESS_GUARD_WINDOW_MS - 1), true);
});
test('press after guard window is allowed', () => {
  assert.equal(shouldBlockPressAfterScreenChange(1000, 1000 + PRESS_GUARD_WINDOW_MS), false);
  assert.equal(shouldBlockPressAfterScreenChange(1000, 5000), false);
});
test('no screen change yet / clock skew never blocks', () => {
  assert.equal(shouldBlockPressAfterScreenChange(0, 1000), false);
  assert.equal(shouldBlockPressAfterScreenChange(2000, 1000), false);
});
test('welcome feature chips are not presented as selected choices', () => {
  const src = fs.readFileSync(path.join(MOBILE,'src/screens/onboarding.tsx'), 'utf8');
  const welcome = src.slice(src.indexOf('WelcomeScreen'), src.indexOf('OnboardingShell'));
  // i18n (doc 53): the chip label is a catalog key now.
  assert.ok(!/Chip label=\{t\('cEFRPath'\)\} selected/.test(welcome), 'CEFR chip must not look selected');
  assert.ok(!/onPress/.test(welcome.split("t('cEFRPath')")[1].split('/>')[0]), 'decorative chip has no fake action');
});
test('press guard is wired: App notes screen changes, Pressable enforces', () => {
  const app = fs.readFileSync(path.join(MOBILE,'App.tsx'), 'utf8');
  const pressable = fs.readFileSync(path.join(MOBILE,'src/components/pressable.tsx'), 'utf8');
  assert.ok(/noteScreenChange\(\)/.test(app));
  assert.ok(/shouldBlockPressAfterScreenChange\(screenChangedAt/.test(pressable));
});
test('signed-out restore success clears offline (Retry banner can clear)', () => {
  const ctx = fs.readFileSync(path.join(MOBILE, 'src/state/AppContext.tsx'), 'utf8');
  const retry = ctx.slice(ctx.indexOf('const retryBootstrap'), ctx.indexOf('const refreshBootstrap'));
  assert.ok(!/offline: s\.offline/.test(retry), 'must not preserve offline after successful restore');
  assert.ok(/offline: false/.test(retry));
});
