// Payment-gateway checkout (Midtrans hosted page): pure helpers,
// honest 503 copy, endpoint wiring, demo mode stays a labelled
// simulation, and no stale "checkout not available yet" copy.
// Run: npm run test:checkout
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import {
  checkoutOutcome, isPaymentNotConfigured, isSafeCheckoutUrl,
} from '../src/domain/checkout';
import { errorMessage } from '../src/data/errorCopy';
import { RepositoryError } from '../src/data/repository';
import { setCurrentLanguage, strings, translate } from '../src/i18n/strings';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(MOBILE, rel), 'utf8');

test('only https checkout URLs are ever opened', () => {
  assert.equal(isSafeCheckoutUrl('https://app.midtrans.com/snap/v4/redirection/abc'), true);
  assert.equal(isSafeCheckoutUrl('https://app.sandbox.midtrans.com/snap/v2/vtweb/abc'), true);
  assert.equal(isSafeCheckoutUrl('http://app.midtrans.com/snap/abc'), false);
  // Host allowlist: https saja tidak cukup untuk halaman pembayaran.
  assert.equal(isSafeCheckoutUrl('https://evil.example.com/snap/abc'), false);
  assert.equal(isSafeCheckoutUrl('https://app.midtrans.com.evil.example.com/snap/abc'), false);
  assert.equal(isSafeCheckoutUrl('javascript:alert(1)'), false);
  assert.equal(isSafeCheckoutUrl('lerivo://checkout'), false);
  assert.equal(isSafeCheckoutUrl(''), false);
  assert.equal(isSafeCheckoutUrl(undefined), false);
  assert.equal(isSafeCheckoutUrl(null), false);
  assert.equal(isSafeCheckoutUrl(42), false);
});

test('order status mapping never invents success', () => {
  assert.equal(checkoutOutcome('paid'), 'paid');
  assert.equal(checkoutOutcome('pending'), 'pending');
  assert.equal(checkoutOutcome('failed'), 'failed');
  assert.equal(checkoutOutcome('expired'), 'expired');
  assert.equal(checkoutOutcome('cancelled'), 'cancelled');
  assert.equal(checkoutOutcome('refunded'), 'failed');
  assert.equal(checkoutOutcome('partially_refunded'), 'partially_refunded');
  assert.equal(checkoutOutcome('refund_requested'), 'refund_requested');
  assert.equal(checkoutOutcome('challenge'), 'unknown');
  assert.equal(checkoutOutcome(undefined), 'unknown');
  assert.equal(checkoutOutcome(null), 'unknown');
});

test('503 PAYMENT_NOT_CONFIGURED is honest bilingual copy, not generic', () => {
  const err = new RepositoryError('PAYMENT_NOT_CONFIGURED', 'Payment gateway is not configured yet', { status: 503 });
  assert.equal(isPaymentNotConfigured(err), true);
  // A waking host's bare 503 (SERVER_WAKING) is a different state.
  assert.equal(isPaymentNotConfigured(new RepositoryError('SERVER_WAKING', 'waking', { status: 503 })), false);
  try {
    setCurrentLanguage('en');
    assert.match(errorMessage(err), /not switched on yet/);
    assert.match(errorMessage(err), /Nothing was charged/);
    setCurrentLanguage('id');
    assert.match(errorMessage(err), /belum diaktifkan/);
    assert.match(errorMessage(err), /Tidak ada yang ditagih/);
    const gw = new RepositoryError('PAYMENT_GATEWAY_ERROR', 'x', { status: 502 });
    assert.match(errorMessage(gw), /Gateway pembayaran tidak bisa/);
  } finally {
    setCurrentLanguage('en');
  }
});

test('API client hits the real checkout + order endpoints', () => {
  const api = read('src/data/api.ts');
  assert.ok(api.includes("'/me/subscription/checkout'"));
  assert.ok(api.includes('body: { planId }'));
  assert.ok(api.includes('`/me/subscription/orders/${encodeURIComponent(orderId)}`'));
});

test('checkout screen: real button, Linking, status check, demo labelled', () => {
  const screen = read('src/screens/subscription.tsx');
  assert.ok(screen.includes('userApi.createCheckout(planId, idempotencyKeyRef.current)'));
  assert.ok(screen.includes('Linking.openURL(url)'));
  assert.ok(screen.includes('isSafeCheckoutUrl(created.checkoutUrl)'));
  assert.ok(screen.includes('userApi.checkoutOrder(order.orderId)'));
  assert.ok(screen.includes("t('payNowTotal'"));
  assert.ok(screen.includes("t('checkPaymentStatus')"));
  assert.ok(screen.includes('isPaymentNotConfigured(e)'));
  // Paid refreshes server entitlement instead of granting locally.
  assert.ok(screen.includes('actions.refreshBootstrap()'));
  assert.ok(!screen.includes('actions.setPlan(planId);\n    }, 1800)') || screen.includes('outcome === \'success\' && DEMO_MODE'));
  // Demo mode keeps the labelled simulation.
  assert.ok(screen.includes("t('previewCheckout')"));
  assert.ok(screen.includes("name: 'PaymentProcessing'"));
});

test('no stale not-available checkout copy in EN or ID catalog', () => {
  for (const lang of ['en', 'id'] as const) {
    for (const [key, value] of Object.entries(strings[lang])) {
      assert.ok(!/checkout is not available yet/i.test(value), `${lang}.${key}: ${value}`);
      assert.ok(!/checkout is not connected yet/i.test(value), `${lang}.${key}: ${value}`);
      assert.ok(!/pembayaran belum tersedia/i.test(value), `${lang}.${key}: ${value}`);
    }
  }
  // New gateway strings exist in both languages and actually differ.
  for (const key of ['payNowTotal', 'secureCheckoutNote', 'errPaymentNotConfigured', 'checkPaymentStatus'] as const) {
    assert.ok(strings.en[key].length > 0, key);
    assert.ok(strings.id[key].length > 0, key);
    assert.notEqual(strings.id[key], strings.en[key], key);
  }
  assert.equal(translate('id', 'payNowTotal', { v0: 'Rp49.000' }), 'Bayar Rp49.000 sekarang');
});

test('S5: plan aktif yang sama bisa diperpanjang dari overview + comparison', () => {
  const screen = read('src/screens/subscription.tsx');
  assert.ok(screen.includes("t('renewPlan', { v0: tPhrase(plan.name) })"));
  assert.ok(screen.includes("t('renewPlanPrice'"));
  // Comparison tidak lagi menyembunyikan plan yang sedang aktif.
  assert.ok(!screen.includes("p.id !== state.subscription.planId).map"));
  for (const key of ['renewPlan', 'renewPlanPrice',
    'paymentPartiallyRefundedStatus', 'paymentRefundRequestedStatus'] as const) {
    assert.ok(strings.en[key].length > 0, key);
    assert.ok(strings.id[key].length > 0, key);
    assert.notEqual(strings.id[key], strings.en[key], key);
  }
});
