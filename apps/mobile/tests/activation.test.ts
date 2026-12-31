// Activation regression (27 Dec 2026): 7-day Premium trial from
// sign-up (no card, no auto charge, no cancel), 20 free voice
// minutes once after the trial (no refill), Premium streak freeze
// 1/month automatic, legal draft 0.3-draft, speaking needs account.
// Pure helpers + source wiring. Run: npm run test:activation
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import {
  honestPlanBenefits, isDraftLegalVersion, isPremiumActivationTransition,
  isTrialSubscription, monthlyPremiumPriceLabel, normalizeStreakFreeze,
  normalizeSubscription, premiumTrialUntilLabel, streakFreezeView,
  trialBannerBodyWithPrice, trialBannerView, trialDaysLeftLabel,
  voiceQuotaKindOf, voiceQuotaView,
} from '../src/domain/format';
import { setCurrentLanguage, strings, tPhrase } from '../src/i18n/strings';
import { plans } from '../src/data/seed';

const MOBILE = [path.join(__dirname, '../..'), path.join(__dirname, '../../apps/mobile'), path.join(__dirname, '../../../apps/mobile')]
  .find((d) => existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (rel: string) => readFileSync(path.join(MOBILE, rel), 'utf8');

const trialSub = {
  planId: 'premium', planName: 'Premium Monthly', status: 'trial' as const,
  isTrial: true, trialEndsAt: '2027-01-03T00:00:00Z', trialDaysLeft: 5,
  streakFreeze: { available: true, usedThisMonth: false, usedOn: null, resetDate: '2027-02-01' },
  renewalDate: null, accessUntil: '2027-01-03T00:00:00Z', billingSource: 'Trial',
  usage: {
    tutorMinutesUsed: 0, tutorMinutesLimit: 300, voiceMinutesUsed: 42,
    voiceMinutesLimit: 300, assessmentsUsed: 0, assessmentsLimit: 0,
    voiceQuotaKind: 'trial' as const, resetDate: '2027-01-03',
  },
  invoices: [],
};
const freeOnceSub = {
  ...trialSub, planId: 'free', status: 'free' as const, isTrial: false,
  trialEndsAt: null, trialDaysLeft: 0,
  streakFreeze: { available: false, usedThisMonth: false, usedOn: null, resetDate: null },
  usage: { ...trialSub.usage, voiceMinutesLimit: 20, voiceQuotaKind: 'one-time' as const, resetDate: null },
};
const paidSub = {
  ...trialSub, status: 'active' as const, isTrial: false,
  trialEndsAt: null, trialDaysLeft: 0,
  usage: { ...trialSub.usage, voiceQuotaKind: 'monthly' as const, resetDate: '2027-02-01' },
};

test('trial detection + banner (incl. first-day variant)', () => {
  assert.equal(isTrialSubscription(trialSub), true);
  assert.equal(isTrialSubscription({ planId: 'premium', status: 'trial' }), true);
  assert.equal(isTrialSubscription(paidSub), false);
  assert.equal(isTrialSubscription(freeOnceSub), false);
  const banner = trialBannerView(trialSub);
  assert.match(banner?.title ?? '', /5 days/);
  assert.match(banner?.body ?? '', /3 Jan 2027/);
  assert.match(banner?.body ?? '', /no automatic charge/i);
  const firstDay = trialBannerView(trialSub, { firstDay: true });
  assert.match(firstDay?.title ?? '', /has started/);
  assert.equal(trialBannerView(paidSub), null);
  assert.equal(trialDaysLeftLabel(1), '1 day');
  assert.equal(trialDaysLeftLabel(0), 'ends today');
  assert.match(premiumTrialUntilLabel(trialSub) ?? '', /Premium Trial until 3 Jan 2027/);
  assert.equal(premiumTrialUntilLabel(paidSub), null);
});

test('voice quota view: one-time never promises refill/reset', () => {
  assert.equal(voiceQuotaKindOf(trialSub), 'trial');
  assert.equal(voiceQuotaKindOf(freeOnceSub), 'one-time');
  assert.equal(voiceQuotaKindOf(paidSub), 'monthly');
  // Legacy payloads without the field derive honestly.
  assert.equal(voiceQuotaKindOf({ planId: 'free', status: 'free' }), 'one-time');
  assert.equal(voiceQuotaKindOf({ planId: 'premium', status: 'trial' }), 'trial');
  const once = voiceQuotaView(freeOnceSub);
  assert.equal(once.promisesRefill, false);
  const onceCopy = [once.subtitle, once.heroSubtitle, once.unit, once.howBody].join(' ');
  assert.match(onceCopy, /do not refill|no monthly refill|no refill/);
  assert.doesNotMatch(onceCopy, /resets \d|refills on/);
  const monthly = voiceQuotaView(paidSub);
  assert.equal(monthly.promisesRefill, true);
  assert.match(monthly.subtitle, /1 Feb 2027/);
  const trial = voiceQuotaView(trialSub);
  assert.equal(trial.promisesRefill, false);
  assert.match(trial.subtitle, /3 Jan 2027/);
});

test('streak freeze view: available / used+reset / free', () => {
  const available = streakFreezeView(trialSub.streakFreeze, true);
  assert.equal(available.state, 'available');
  assert.match(available.note, /automatically/);
  assert.match(available.resetLabel ?? '', /1 Feb 2027/);
  const used = streakFreezeView(
    { available: false, usedThisMonth: true, usedOn: '2027-01-10', resetDate: '2027-02-01' }, true);
  assert.equal(used.state, 'used');
  assert.match(used.status, /10 Jan 2027/);
  assert.match(used.rowSubtitle, /1 Feb 2027/);
  const free = streakFreezeView(freeOnceSub.streakFreeze, false);
  assert.equal(free.state, 'free');
  assert.equal(free.resetLabel, null);
});

test('legal draft banner gate: 0.3-draft yes, final no', () => {
  assert.equal(isDraftLegalVersion('0.3-draft'), true);
  assert.equal(isDraftLegalVersion('0.1-draft'), true);
  assert.equal(isDraftLegalVersion('draft'), true);
  assert.equal(isDraftLegalVersion('1.0'), false);
  assert.equal(isDraftLegalVersion('0.3'), false);
  assert.equal(isDraftLegalVersion(undefined), false);
  assert.equal(isDraftLegalVersion(null), false);
  assert.ok(read('src/screens/progressProfile.tsx').includes('isDraftLegalVersion(remote.data?.version)'));
  assert.ok(read('src/screens/auth.tsx').includes('isDraftLegalVersion(data?.version)'));
});

test('premium_activated: trial start never fires, conversion does', () => {
  assert.equal(isPremiumActivationTransition(null, trialSub), false);
  assert.equal(isPremiumActivationTransition(freeOnceSub, trialSub), false);
  assert.equal(isPremiumActivationTransition(trialSub, trialSub), false);
  assert.equal(isPremiumActivationTransition(trialSub, paidSub), true);
  assert.equal(isPremiumActivationTransition(freeOnceSub, paidSub), true);
  assert.equal(isPremiumActivationTransition(paidSub, paidSub), false);
  assert.equal(isPremiumActivationTransition(paidSub, freeOnceSub), false);
  const ctx = read('src/state/AppContext.tsx');
  assert.ok(ctx.includes('isPremiumActivationTransition(prev, next)'));
});

test('normalizeSubscription: activation contract + legacy payloads', () => {
  const trial = normalizeSubscription(trialSub);
  assert.equal(trial.status, 'trial');
  assert.equal(trial.isTrial, true);
  assert.equal(trial.trialDaysLeft, 5);
  assert.equal(trial.usage.voiceQuotaKind, 'trial');
  assert.equal(trial.streakFreeze?.available, true);
  const once = normalizeSubscription({
    ...freeOnceSub,
    usage: { ...freeOnceSub.usage, resetDate: '2027-02-01' },
  });
  // Stale reset date on a one-time quota is dropped, never shown.
  assert.equal(once.usage.resetDate, null);
  const legacy = normalizeSubscription({
    planId: 'free', status: 'free', renewalDate: null, billingSource: 'Free',
    usage: {
      tutorMinutesUsed: 0, tutorMinutesLimit: 30, voiceMinutesUsed: 0,
      voiceMinutesLimit: 10, assessmentsUsed: 0, assessmentsLimit: 0,
      resetDate: '2027-02-01',
    },
    invoices: [],
  });
  assert.equal(legacy.isTrial, false);
  assert.equal(legacy.usage.voiceQuotaKind, 'one-time');
  assert.equal(legacy.usage.resetDate, null);
  assert.deepEqual(normalizeStreakFreeze(undefined), {
    available: false, usedThisMonth: false, usedOn: null, resetDate: null,
  });
  assert.ok(read('src/data/api.ts').includes("'/me/subscription'"));
  assert.ok(read('src/data/api.ts').includes('normalizeSubscription('));
  assert.ok(read('src/data/api.ts').includes("auth: false"));
});

test('benefit copy: new Free/Premium phrases, legacy Free claim fixed', () => {
  const free = honestPlanBenefits(
    ['All A1–C1 courses', '10 voice tutor minutes per month', '30 text messages per day'], 'free');
  assert.ok(free.some((b) => b.includes('20 voice tutor minutes once')));
  assert.ok(!free.some((b) => b.includes('10 voice')));
  const premium = honestPlanBenefits(
    ['300 voice tutor minutes per month', '7-day free Premium trial for new accounts',
      '1 streak freeze per month (automatic)'], 'premium');
  assert.ok(premium.some((b) => b.includes('7-day free Premium trial')));
  assert.ok(premium.some((b) => b.includes('streak freeze')));
  try {
    setCurrentLanguage('id');
    assert.match(tPhrase('20 voice tutor minutes once after your 7-day Premium trial'), /sekali saja/);
    assert.match(tPhrase('1 streak freeze per month (automatic)'), /otomatis/);
    assert.match(tPhrase('20 once after trial'), /sekali sesudah trial/);
  } finally {
    setCurrentLanguage('en');
  }
});

test('demo seed: consistent slugs, trial benefits, FAQ regimes', () => {
  assert.deepEqual(plans.map((p) => p.id), ['free', 'premium', 'premium-annual']);
  const free = plans[0];
  assert.ok(free.benefits.some((b) => b.includes('20 voice tutor minutes once')));
  assert.ok(!free.benefits.some((b) => /10 voice/.test(b)));
  for (const p of plans.slice(1)) {
    assert.ok(p.benefits.some((b) => b.includes('streak freeze')), p.id);
    assert.ok(p.benefits.some((b) => b.includes('7-day free Premium trial')), p.id);
  }
  const ctx = read('src/state/AppContext.tsx');
  assert.ok(ctx.includes("status: 'trial'"));
  assert.ok(ctx.includes("voiceQuotaKind: 'trial'"));
  assert.ok(!ctx.includes('pro-annual'));
  assert.ok(!read('App.tsx').includes('pro-annual'));
});

test('screen wiring: banner, chip, profile, manage, usage, legal tap', () => {
  const home = read('src/screens/homeLearn.tsx');
  assert.ok(home.includes('trialBannerView(state.subscription, { firstDay })'));
  assert.ok(home.includes("nav.navigate({ name: 'SubscriptionManage' })"));
  assert.ok(home.includes("accessibilityLabel={t('streakChipLabel'"));
  const profile = read('src/screens/progressProfile.tsx');
  assert.ok(profile.includes('premiumTrialUntilLabel(state.subscription)'));
  assert.ok(profile.includes("t('streakFreezeTitle')"));
  assert.ok(profile.includes('legalApi.get(doc)'));
  const sub = read('src/screens/subscription.tsx');
  assert.ok(sub.includes("trial ? t('activatePremium')"));
  assert.ok(sub.includes("t('trialHeroTitle')"));
  assert.ok(sub.includes("t('trialNoCancelNote')"));
  assert.ok(sub.includes("sub.status === 'active' && !trial"));
  assert.ok(sub.includes('voiceQuotaView(state.subscription)'));
  assert.ok(sub.includes('isTrialSubscription(sub) && !done'));
  const auth = read('src/screens/auth.tsx');
  assert.ok(auth.includes("setLegalDoc('terms')"));
  assert.ok(auth.includes("setLegalDoc('privacy')"));
  assert.ok(auth.includes("t('createTrialNote')"));
  assert.ok(read('src/screens/onboarding.tsx').includes("t('welcomeTrialBody')"));
  // Locked design decisions stay put.
  assert.equal(strings.id.speechScoreOverall, 'Skor pelafalan');
  assert.ok(!read('src/components/BottomNav.tsx').includes("label: 'Speak'"));
});

test('i18n: activation keys exist in ID and EN with same slots', () => {
  const keys = [
    'trialBannerTitle', 'trialBannerFirstDayTitle', 'premiumTrialUntil',
    'activatePremium', 'trialHeroBody', 'trialNoCancelNote',
    'streakFreezeTitle', 'usageVoiceOneTimeSub', 'benefitFreeVoiceOnce',
    'benefitPremiumTrial7', 'benefitStreakFreeze', 'welcomeTrialBody',
    'createTrialNote', 'legalTermsLink', 'legalPrivacyLink',
  ] as const;
  for (const key of keys) {
    assert.ok(strings.en[key].length > 0, `EN ${key}`);
    assert.ok(strings.id[key].length > 0, `ID ${key}`);
    assert.notEqual(strings.id[key], strings.en[key], `ID translated ${key}`);
  }
  assert.equal(strings.id.activatePremium, 'Aktifkan Premium');
  assert.match(strings.id.premiumTrialUntil, /Premium Trial s\.d\./);
  assert.match(strings.id.welcomeTrialBody, /7 hari/);
  assert.match(strings.en.welcomeTrialBody, /Speaking practice needs an account/);
});

test('doc 83: Welcome/Create Account banner shows after-trial monthly price from plan data (ID/EN)', () => {
  // Price comes from plan data, not hardcoded copy: seed/API monthly
  // plan is Rp49.000; a changed plan price changes the banner.
  assert.equal(monthlyPremiumPriceLabel(plans), 'Rp49.000');
  assert.equal(monthlyPremiumPriceLabel([
    { interval: 'free', amountMinor: 0, currency: 'IDR' },
    { interval: 'year', amountMinor: 399000, currency: 'IDR' },
    { interval: 'month', amountMinor: 59000, currency: 'IDR' },
  ]), 'Rp59.000');
  // No plan data -> no invented price, banner copy unchanged.
  assert.equal(monthlyPremiumPriceLabel(null), null);
  assert.equal(monthlyPremiumPriceLabel([]), null);
  assert.equal(trialBannerBodyWithPrice(strings.en.welcomeTrialBody, null),
    strings.en.welcomeTrialBody);

  setCurrentLanguage('en');
  const welcomeEn = trialBannerBodyWithPrice(strings.en.welcomeTrialBody, plans);
  assert.match(welcomeEn, /Speaking practice needs an account/);
  assert.match(welcomeEn, /After the trial, Premium is Rp49\.000\/month/);
  const createEn = trialBannerBodyWithPrice(strings.en.createTrialNote, plans);
  assert.match(createEn, /no automatic charge/);
  assert.match(createEn, /Rp49\.000\/month/);

  setCurrentLanguage('id');
  const welcomeId = trialBannerBodyWithPrice(strings.id.welcomeTrialBody, plans);
  assert.match(welcomeId, /tanpa tagihan otomatis/);
  assert.match(welcomeId, /Sesudah trial, Premium Rp49\.000\/bulan/);
  const createId = trialBannerBodyWithPrice(strings.id.createTrialNote, plans);
  assert.match(createId, /Latihan bicara butuh akun ini/);
  assert.match(createId, /Rp49\.000\/bulan/);
  setCurrentLanguage('en');

  // Both screens wire the price from repository plan data.
  const onboarding = read('src/screens/onboarding.tsx');
  assert.ok(onboarding.includes('trialBannerBodyWithPrice(t(\'welcomeTrialBody\'), plans.data)'));
  assert.ok(onboarding.includes('repository.listPlans()'));
  const auth = read('src/screens/auth.tsx');
  assert.ok(auth.includes('trialBannerBodyWithPrice(t(\'createTrialNote\'), plans.data)'));
  assert.ok(auth.includes('repository.listPlans()'));
  // No hardcoded price in the banner copy itself.
  assert.ok(!strings.en.trialPriceAfterNote.includes('49'));
  assert.ok(!strings.id.trialPriceAfterNote.includes('49'));
});
