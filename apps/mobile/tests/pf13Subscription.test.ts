// PF13 Subscription regression (client side): checkout for Free is
// not purchasable nonsense, already-cancelled shows real state with
// undo, API mode has no fake restore/change menus or checkout
// cancellation fiction, plan naming is Premium consistently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const screen = readFileSync(path.join(MOBILE, 'src/screens/subscription.tsx'), 'utf8');

test('checkout free deeplink is honest, not $0.00/free', () => {
  assert.ok(screen.includes("plan.interval === 'free'"));
  assert.ok(screen.includes("t('freeNeedsNoCheckout')"));
});

test('already-cancelled cancellation screen shows state + undo', () => {
  assert.ok(screen.includes("sub.status === 'cancelled' && !done"));
  assert.ok(screen.includes("t('cancellationAlreadyConfirmed')"));
  assert.ok(screen.includes('sub.accessUntil'));
});

test('API mode: no restore/change menus, no fake cancel-checkout', () => {
  assert.ok(screen.includes('{DEMO_MODE ? ('));
  assert.ok(screen.includes("title={DEMO_MODE ? t('cancelCheckout') : t('backToPlans')}"));
  assert.ok(screen.includes("t('seeAllPlans')"));
});

test('cancelled-checkout copy is plan-aware; Premium naming', () => {
  assert.ok(screen.includes("state.subscription.planId === 'free'"));
  assert.ok(!screen.includes('Keep Pro'));
  assert.ok(!screen.includes('See Pro plans'));
});
