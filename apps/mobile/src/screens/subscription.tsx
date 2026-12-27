// F1–F7 Subscription & billing (design system §8F).
// Plans, entitlement, and usage come from the API in API mode
// (contract 04 §8). Checkout is the real payment gateway: the
// backend creates a Midtrans hosted checkout (QRIS / e-wallet /
// virtual account / card), the app opens checkoutUrl via Linking,
// and Premium activates only from the server's verified webhook —
// the client polls GET /me/subscription/orders/{id} and never
// grants entitlement locally. A 503 PAYMENT_NOT_CONFIGURED (gateway
// not configured by the operator yet) is shown honestly. Demo mode
// keeps the labelled simulated checkout with sample prices.
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import {
  AchievementBadge, AppText, Badge, Banner, Button, Card, ChoiceRow, CircularProgress, Confetti, Dialog,
  ErrorState, Field, HeroCard, ListRow, LoadingList, Illustration, Page, ProgressBar,
  ScreenHeader, SectionHeader, VoiceOrb,
} from '../components/ui';
import { useApp, useAsync } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { errorMessage, userApi, CheckoutOrder } from '../data/api';
import { newIdempotencyKey } from '../data/httpClient';
import { checkoutOutcome, isPaymentNotConfigured, isSafeCheckoutUrl, CheckoutOutcome } from '../domain/checkout';
import { formatDate, ScreenProps } from './shared';
import { assessmentUsageView, checkoutPlanState, compareValueLabel, formatPlanMoney, honestPlanBenefits, isTrialSubscription, planPerDayLabel, planVoicePerDayLabel, streakFreezeView, trialBannerView, trialDaysLeftLabel, usageRowView, voiceQuotaView } from '../domain/format';
import { t, tPhrase } from '../i18n/strings';
import { trackAnalyticsEvent } from '../data/analytics';

const DEMO_PRICE_NOTE = 'Preview prices — no payment is taken here.';
const API_PRICE_NOTE = 'Prices are real — checkout opens a secure Midtrans page (QRIS, e-wallet, virtual account or card).';

export function PlanOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const trial = isTrialSubscription(state.subscription);
  const trialEnds = state.subscription.trialEndsAt
    ? formatDate(state.subscription.trialEndsAt) : '';
  const plans = useAsync(() => repository.listPlans(), []);
  useEffect(() => {
    trackAnalyticsEvent('paywall_viewed', { surface: 'plan-overview' });
  }, []);
  return (
    <Page>
      <ScreenHeader title={t('plans')} subtitle={t('chooseThePracticeLevelThatFitsYou')} onBack={nav.goBack} eyebrow={t('gOFURTHER')} />
      <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={132} bubble={t('goPremium')}
        title={t('speakMoreGrowFaster')}
        subtitle={t('moreVoiceMinutesPremiumTutorModesAnd')} />
      {plans.loading ? <LoadingList />
        : plans.error ? <ErrorState message={plans.error} onRetry={plans.retry} />
        : [...(plans.data ?? [])]
          .sort((a, b) => ({ month: 0, year: 1, free: 2 }[a.interval] - { month: 0, year: 1, free: 2 }[b.interval]))
          .map((plan) => {
          const current = state.subscription.planId === plan.id;
          // Doc 75 (69 M8 / 72 P1-8): monthly Premium is the hero
          // card, price in the first viewport; annual stays the
          // best-value alternative below it, Free last.
          const featured = plan.interval === 'month';
          const perDay = planPerDayLabel(plan);
          const voicePerDay = featured ? planVoicePerDayLabel(plan.limits) : null;
          return (
            <Card key={plan.id} tone={featured ? 'hero' : 'surface'}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <AppText variant="h3" color={featured ? '#FFFFFF' : undefined}>{tPhrase(plan.name)}</AppText>
                {plan.recommended ? <Badge label={t('bestValue')} tone={featured ? 'white' : 'soft'} /> : null}
                {current ? <Badge label={t('yourPlan')} tone={featured ? 'white' : 'soft'} /> : null}
              </View>
              <AppText color={featured ? '#EDE9FF' : 'secondary'}>{tPhrase(plan.tagline)}</AppText>
              <AppText variant="metric" color={featured ? '#FFFFFF' : undefined}>
                {plan.priceLabel}
                <AppText color={featured ? '#EDE9FF' : 'secondary'}>{plan.interval === 'free' ? t('forever') : plan.interval === 'month' ? t('month') : t('year')}</AppText>
              </AppText>
              {perDay ? <AppText variant="bodyMedium" color={featured ? '#FFFFFF' : 'primary'}>{perDay}</AppText> : null}
              {voicePerDay ? <AppText color={featured ? '#EDE9FF' : 'secondary'}>{voicePerDay}</AppText> : null}
              {honestPlanBenefits(plan.benefits, plan.id).map((b) => <AppText key={b} color={featured ? '#FFFFFF' : 'secondary'}>✓ {tPhrase(b)}</AppText>)}
              <AppText variant="caption" color={featured ? '#EDE9FF' : 'tertiary'}>
                {plan.interval === 'free' ? t('noCardRequired')
                  : DEMO_MODE
                    ? t('previewOnlyNoPaymentIsTaken')
                    : t('checkoutIsNotAvailableYetSoThere')}
              </AppText>
              {current && trial && plan.interval !== 'free' ? (
                <AppText variant="caption" color={featured ? '#EDE9FF' : 'secondary'}>
                  {t('trialPlanCurrentNote', { v0: trialEnds })}
                </AppText>
              ) : null}
              {current && plan.interval !== 'free' ? (
                // S5: plan berbayar yang sedang aktif tetap bisa
                // diperpanjang (checkout menambah periode berikutnya).
                // Saat trial tombolnya "Aktifkan Premium", bukan
                // "Perpanjang" — belum ada yang pernah dibayar.
                <Button variant={featured ? 'white' : 'primary'}
                  title={trial ? t('activatePremium') : t('renewPlan', { v0: tPhrase(plan.name) })}
                  onPress={() => nav.navigate({ name: 'Checkout', planId: plan.id })} />
              ) : !current ? (
                <Button variant={featured ? 'white' : 'primary'}
                  title={plan.id === 'free' ? t('switchToFree')
                    : trial ? t('activatePremium')
                    : DEMO_MODE ? t('choose', { v0: tPhrase(plan.name) }) : t('checkoutNotAvailableYetE70A', { v0: tPhrase(plan.name) })}
                  onPress={() => plan.id === 'free'
                    ? nav.navigate({ name: 'Cancellation' })
                    : nav.navigate({ name: 'Checkout', planId: plan.id })} />
              ) : null}
            </Card>
          );
        })}
      <AppText variant="caption" color="secondary">{tPhrase(DEMO_MODE ? DEMO_PRICE_NOTE : API_PRICE_NOTE)}</AppText>
      <Button title={t('comparePlansInDetail')} variant="secondary"
        onPress={() => nav.navigate({ name: 'PlanComparison' })} />
      <Button title={t('manageSubscription')} variant="tertiary" size="small"
        onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />
    </Page>
  );
}

export function PlanComparisonScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const trial = isTrialSubscription(state.subscription);
  const plans = useAsync(() => repository.listPlans(), []);
  useEffect(() => {
    trackAnalyticsEvent('paywall_viewed', { surface: 'plan-comparison' });
  }, []);
  const labels = plans.data?.[0]?.limits.map((l) => l.label) ?? [];
  return (
    <Page>
      <ScreenHeader title={t('comparePlans')} subtitle={t('meaningfulLimitsNoVagueUnlimited')} onBack={nav.goBack} eyebrow={t('sIDEBYSIDE')} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={92} height={68} radius={20} bubble={t('honestLimits')} />
        <AppText color="secondary" style={{ flex: 1 }}>{t('everyLimitBelowIsARealNumber')}</AppText>
      </Card>
      {plans.loading ? <LoadingList />
        : plans.error ? <ErrorState message={plans.error} onRetry={plans.retry} />
        : (
          <>
            <Card style={{ padding: 16 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <View style={{ flex: 1.05 }}><AppText variant="bodyMedium">{t('feature')}</AppText></View>
                {(plans.data ?? []).map((p) => (
                  <View key={p.id} style={{ flex: 1 }}>
                    <AppText variant="bodyMedium" color={state.subscription.planId === p.id ? 'primary' : undefined}>
                      {tPhrase(p.name).replace('Pro ', 'Pro\n').replace('Premium ', 'Premium\n')}
                    </AppText>
                  </View>
                ))}
              </View>
              {labels.map((label) => (
                <View key={label} style={{ flexDirection: 'row', gap: 6, paddingVertical: 10, borderTopWidth: 1, borderTopColor: 'rgba(139,124,246,0.18)' }}>
                  <View style={{ flex: 1.05 }}><AppText variant="bodyMedium">{compareValueLabel(label)}</AppText></View>
                  {(plans.data ?? []).map((p) => (
                    <View key={p.id} style={{ flex: 1 }}>
                      <AppText variant="bodyMedium" color="secondary">
                        {compareValueLabel(p.limits.find((l) => l.label === label)?.value ?? '')}
                      </AppText>
                    </View>
                  ))}
                </View>
              ))}
            </Card>
            {(plans.data ?? []).filter((p) => p.id !== 'free').map((p) => (
              <Button key={p.id} title={trial
                ? t('activatePremiumPrice', { v0: p.priceLabel, v1: tPhrase(p.interval) })
                : p.id === state.subscription.planId
                ? t('renewPlanPrice', { v0: tPhrase(p.name), v1: p.priceLabel, v2: p.interval })
                : DEMO_MODE ? t('choose9E54', { v0: tPhrase(p.name), v1: p.priceLabel, v2: p.interval }) : t('checkoutNotAvailableYet22D8', { v0: tPhrase(p.name), v1: p.priceLabel, v2: p.interval })}
                variant={p.recommended ? 'primary' : 'secondary'}
                onPress={() => nav.navigate({ name: 'Checkout', planId: p.id })} />
            ))}
            <AppText variant="caption" color="tertiary">{tPhrase(DEMO_MODE ? DEMO_PRICE_NOTE : API_PRICE_NOTE)}</AppText>
          </>
        )}
    </Page>
  );
}

export function CheckoutScreen({ nav, planId }: ScreenProps & { planId: string }) {
  const { actions } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  const [method, setMethod] = useState<'card' | 'store' | 'fail'>('card');
  const [confirmed, setConfirmed] = useState(false);
  // API-mode gateway checkout state. One idempotency key per checkout
  // intent: a retry of the same tap reuses it, a fresh checkout after
  // a terminal order gets a new one.
  const idempotencyKeyRef = useRef(newIdempotencyKey());
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [notice, setNotice] = useState<CheckoutOutcome | null>(null);
  const outcome = order ? checkoutOutcome(order.status) : null;

  const openCheckoutPage = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      // Order exists server-side; keep it and offer the reopen button.
      setCheckoutError(t('checkoutOpenFailed'));
    }
  };

  const startCheckout = async () => {
    if (busy) return;
    setBusy(true);
    setCheckoutError(null);
    setNotConfigured(false);
    setNotice(null);
    try {
      const created = await userApi.createCheckout(planId, idempotencyKeyRef.current);
      trackAnalyticsEvent('checkout_started', { planId });
      if (!isSafeCheckoutUrl(created.checkoutUrl)) {
        setCheckoutError(t('checkoutUrlInvalid'));
        return;
      }
      setOrder(created);
      await openCheckoutPage(created.checkoutUrl);
    } catch (e) {
      // Includes the honest 503 PAYMENT_NOT_CONFIGURED copy.
      setNotConfigured(isPaymentNotConfigured(e));
      setCheckoutError(errorMessage(e, t('checkoutCreateFailed')));
    } finally {
      setBusy(false);
    }
  };

  const checkPaymentStatus = async () => {
    if (!order || checking) return;
    setChecking(true);
    setCheckoutError(null);
    try {
      const fresh = await userApi.checkoutOrder(order.orderId);
      setOrder({ ...order, ...fresh, checkoutUrl: fresh.checkoutUrl || order.checkoutUrl });
      const freshOutcome = checkoutOutcome(fresh.status);
      setNotice(freshOutcome);
      if (freshOutcome === 'paid') {
        // Entitlement changed server-side (verified webhook); reload
        // account state so Premium shows everywhere, not just here.
        await actions.refreshBootstrap().catch(() => undefined);
      }
    } catch {
      setCheckoutError(t('paymentStatusCheckFailed'));
    } finally {
      setChecking(false);
    }
  };

  const startFreshCheckout = () => {
    idempotencyKeyRef.current = newIdempotencyKey();
    setOrder(null);
    setNotice(null);
    setCheckoutError(null);
    void startCheckout();
  };

  // Returning from the browser checkout: re-check the order once so a
  // just-paid Premium appears without hunting for the button.
  useEffect(() => {
    if (DEMO_MODE || !order || outcome === 'paid'
      || outcome === 'failed' || outcome === 'expired' || outcome === 'cancelled') {
      return undefined;
    }
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void checkPaymentStatus();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.orderId, outcome]);
  const plan = (plans.data ?? []).find((p) => p.id === planId);
  const planState = checkoutPlanState({ loading: plans.loading, planFound: Boolean(plan) });
  // PF13: #/Checkout?planId=free rendered "$0.00 / free" + "Every
  // month" nonsense. Free is not purchasable; say so plainly.
  if (plan && plan.interval === 'free') {
    return (
      <Page footer={<Button title={t('backToPlans')} onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title={t('checkout')} onBack={nav.goBack} />
        <Banner tone="info" icon="checkmark-circle-outline" title={t('freeNeedsNoCheckout')}
          body={t('theFreePlanIsAlreadyAvailableWithout')} />
      </Page>
    );
  }
  if (planState.kind === 'loading') return <Page><ScreenHeader title={t('checkout')} onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  if (!plan) {
    // QA29 R6: retrying an unknown plan id can never succeed.
    return (
      <Page footer={<Button title={t('backToPlans')} onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title={t('checkout')} onBack={nav.goBack} />
        <Banner tone="warning" icon="alert-circle-outline" title={t('thatPlanDoesNotExist')}
          body={t('noPlanCalledIsAvailableChooseA', { v0: planId })} />
      </Page>
    );
  }
  const tax = 0; // QA32 R3: preview total = listed price, no invented tax.
  const money = (minor: number) => formatPlanMoney(plan.currency, minor);
  return (
    <Page footer={(
      <View style={{ gap: 8 }}>
        {DEMO_MODE ? (
          <ChoiceRow title={t('iConfirmThisCheckout')} subtitle={t('noPaymentIsTakenInThisPreview')}
            multi selected={confirmed} onPress={() => setConfirmed((v) => !v)} />
        ) : null}
        {DEMO_MODE ? (
          <Button title={confirmed ? t('confirmTotal', { v0: money(plan.amountMinor + tax) }) : t('tickIConfirmAboveToContinue')}
            disabled={!confirmed}
            onPress={() => nav.replace({
              name: 'PaymentProcessing', planId,
              outcome: method === 'fail' ? 'failed' : 'success',
            })} />
        ) : outcome === 'paid' ? (
          <Button title={t('startLearningWithPremium')} onPress={() => nav.resetToTab('learn')} />
        ) : order && (outcome === 'pending' || outcome === 'unknown' || outcome === 'refund_requested') ? (
          <Button title={checking ? t('checkingPaymentStatus') : t('checkPaymentStatus')}
            loading={checking} disabled={checking}
            onPress={() => void checkPaymentStatus()} />
        ) : order ? (
          <Button title={t('retryCheckout')} loading={busy} disabled={busy}
            onPress={startFreshCheckout} />
        ) : (
          <Button title={busy ? t('openingCheckout') : t('payNowTotal', { v0: money(plan.amountMinor) })}
            loading={busy} disabled={busy}
            onPress={() => void startCheckout()} />
        )}
      </View>
    )}>
      <ScreenHeader title={t('checkoutConfirmation')} subtitle={t('reviewEverythingBeforeConfirming')} onBack={nav.goBack} eyebrow={t('aLMOSTTHERE')} />
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={`${tPhrase(plan.name)} · ${plan.priceLabel} / ${tPhrase(plan.interval)}`}
        subtitle={DEMO_MODE
          ? t('totalInThisPreviewNoTaxIs', { v0: tPhrase(plan.tagline), v1: money(plan.amountMinor + tax) })
          : tPhrase(plan.tagline)} />
      {DEMO_MODE ? (
        <Banner tone="info" icon="shield-checkmark-outline" title={t('previewCheckout')}
          body={t('noCardIsChargedAndNoStore')} />
      ) : (
        <Banner tone="info" icon="shield-checkmark-outline" title={t('secureCheckoutNote')}
          body={t('noPaymentCanBeTakenHereYet')} />
      )}
      {!DEMO_MODE && checkoutError ? (
        <Banner tone="danger" icon="alert-circle-outline"
          title={notConfigured ? t('checkoutNotAvailableYet') : t('checkout')}
          body={checkoutError} />
      ) : null}
      {!DEMO_MODE && order && outcome !== 'paid' ? (
        <Card>
          {(outcome === 'pending' || outcome === 'unknown') ? (
            <>
              <AppText variant="h4">{t('checkoutOpenedTitle')}</AppText>
              <AppText color="secondary">{t('checkoutOpenedBody')}</AppText>
            </>
          ) : null}
          <ListRow icon="cash-outline" title={t('price')}
            value={formatPlanMoney(order.currency, order.amountMinor)} />
          {order.expiresAt ? (
            <AppText variant="caption" color="tertiary">
              {t('checkoutExpires', { v0: formatDate(order.expiresAt.slice(0, 10)) })}
            </AppText>
          ) : null}
          {notice === 'pending' ? <AppText color="secondary">{t('paymentPending')}</AppText> : null}
          {notice === 'unknown' ? <AppText color="secondary">{t('paymentStatusUnknown')}</AppText> : null}
          {outcome === 'failed' ? <AppText color="secondary">{t('paymentFailedStatus')}</AppText> : null}
          {outcome === 'expired' ? <AppText color="secondary">{t('paymentExpiredStatus')}</AppText> : null}
          {outcome === 'cancelled' ? <AppText color="secondary">{t('paymentCancelledStatus')}</AppText> : null}
          {outcome === 'partially_refunded' ? <AppText color="secondary">{t('paymentPartiallyRefundedStatus')}</AppText> : null}
          {outcome === 'refund_requested' ? <AppText color="secondary">{t('paymentRefundRequestedStatus')}</AppText> : null}
          {(outcome === 'pending' || outcome === 'unknown') && isSafeCheckoutUrl(order.checkoutUrl) ? (
            <Button title={t('reopenCheckout')} variant="secondary"
              onPress={() => void openCheckoutPage(order.checkoutUrl)} />
          ) : null}
        </Card>
      ) : null}
      {!DEMO_MODE && outcome === 'paid' ? (
        <Banner tone="success" icon="checkmark-circle-outline"
          title={t('paymentPaidTitle')} body={t('paymentPaidBody')} />
      ) : null}
      <Card>
        <ListRow icon="ribbon-outline" title={tPhrase(plan.name)} subtitle={tPhrase(plan.tagline)} value={plan.priceLabel} />
        <ListRow icon="calendar-outline" title={t('billingInterval')}
          subtitle={plan.interval === 'year' ? t('every12Months') : t('everyMonth')} value={tPhrase(plan.interval)} />
        {DEMO_MODE ? (
          <>
            <ListRow icon="cash-outline" title={t('totalInThisPreview')} value={money(plan.amountMinor + tax)} />
          </>
        ) : (
          <ListRow icon="cash-outline" title={t('price')} value={plan.priceLabel} />
        )}
        <AppText variant="caption" color="tertiary">
          {DEMO_MODE
            ? t('isTheFullPreviewTotalNoInvented', { v0: plan.priceLabel })
            : t('listedPriceNoChargeCanBeMade', { v0: plan.priceLabel, v1: tPhrase(plan.interval) })}
        </AppText>
      </Card>
      {DEMO_MODE ? (
        <>
          <SectionHeader title={t('paymentMethod')} />
          <ChoiceRow title={t('card')} subtitle={t('noCardDetailsAreCollectedHere')}
            icon="card-outline" selected={method === 'card'} onPress={() => setMethod('card')} />
          <ChoiceRow title={t('appStoreBilling')} subtitle={t('appleGoogleInAppPurchase')}
            icon="storefront-outline" selected={method === 'store'} onPress={() => setMethod('store')} />
          <ChoiceRow title={t('previewAFailedPayment')} subtitle={t('seeTheFailureAndRetryState')}
            icon="alert-circle-outline" selected={method === 'fail'} onPress={() => setMethod('fail')} />
        </>
      ) : (
        <Card>
          <AppText variant="h4">{t('howPremiumWorksToday')}</AppText>
          <AppText color="secondary">
            {t('thereIsNoCheckoutYetSoNothing')} </AppText>
        </Card>
      )}
      <Button title={DEMO_MODE ? t('cancelCheckout') : t('backToPlans')} variant="tertiary"
        onPress={() => DEMO_MODE
          ? nav.replace({ name: 'PaymentProcessing', planId, outcome: 'cancelled' })
          : nav.replace({ name: 'PlanOverview' })} />
    </Page>
  );
}

export function PaymentProcessingScreen({ nav, planId, outcome }:
  ScreenProps & { planId: string; outcome: 'success' | 'failed' | 'cancelled' }) {
  const { state, actions } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  const [phase, setPhase] = useState<'processing' | 'done'>('processing');
  const plan = (plans.data ?? []).find((p) => p.id === planId);
  useEffect(() => {
    const id = setTimeout(() => {
      setPhase('done');
      if (outcome === 'success' && DEMO_MODE) actions.setPlan(planId);
    }, 1800);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === 'processing') {
    return (
      <Page>
        <Card tone="deep" style={{ alignItems: 'center', gap: 12, paddingVertical: 24, marginTop: 20 }}>
          <VoiceOrb size={140} active icon="card" />
          <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>{t('processing')}</AppText>
          <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
            {t('confirmingYourPlanPleaseKeepTheApp')} </AppText>
          <View style={{ alignSelf: 'stretch' }}><ProgressBar value={55} label={t('paymentProcessing')} onDark /></View>
          <View style={{ alignSelf: 'stretch', gap: 8 }}>
            {[t('checkingPaymentMethod'), t('confirmingYourPlan'), t('unlockingProFeatures')].map((step, i) => (
              <View key={step} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <AppText color={i === 0 ? '#6EE7B7' : '#C9C2E8'}>{i === 0 ? '✓' : '○'}</AppText>
                <AppText color={i === 0 ? '#FFFFFF' : '#C9C2E8'}>{step}</AppText>
              </View>
            ))}
          </View>
          <AppText variant="caption" color="#AEA6D8" style={{ textAlign: 'center' }}>{t('ifThisTakesLongYouCanSafely')}</AppText>
        </Card>
      </Page>
    );
  }
  if (outcome === 'success' && !DEMO_MODE) {
    return (
      <Page footer={<Button title={t('backToPlans')} onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title={t('checkoutUnavailable')} onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow={t('nOCHARGEMADE')} />
        <Banner tone="warning" icon="alert-circle-outline" title={t('noPurchaseWasMade')}
          body={t('checkoutIsNotConnectedYetSoNothing')} />
      </Page>
    );
  }
  if (outcome === 'success') {
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title={t('startLearningWithPremium')} onPress={() => nav.resetToTab('learn')} />
          <Button title={t('viewSubscription')} variant="secondary"
            onPress={() => nav.replace({ name: 'SubscriptionManage' })} />
        </View>
      )}>
        <Confetti />
        <HeroCard variant="compact" illustration="celebrate" bubble={t('welcomeToPremium')} minHeight={140}
          title={t('isActive', { v0: plan?.name ?? 'Premium' })}
          subtitle={t('fullVoiceSessionsPremiumTutorModesAnd')} />
        <Card>
          <AppText variant="h4">{t('whatJustUnlocked')}</AppText>
          <ListRow icon="book-outline" title={t('starterA1Course')} subtitle={t('theSame6LessonsWithProPractice')} />
          <ListRow icon="mic-outline" title={t('fullVoiceSessions')} subtitle={t('copy300TutorMinutesThisPeriod')} />
          <ListRow icon="stats-chart-outline" title={t('deepProgressInsights')} subtitle={t('skillTrendsAndDetailedReports')} />
        </Card>
        <Banner tone="success" icon="receipt-outline" title={t('receiptSaved')}
          body={t('findItAnyTimeUnderSubscriptionInvoices')} />
      </Page>
    );
  }
  if (outcome === 'failed') {
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title={t('retryCheckout')} onPress={() => nav.replace({ name: 'Checkout', planId })} />
          <Button title={t('stayOnFree')} variant="secondary" onPress={() => nav.replace({ name: 'PlanOverview' })} />
        </View>
      )}>
        <ScreenHeader title={t('paymentFailed')} onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow={t('nOCHARGEMADE')} />
        <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="cloud" width={92} height={68} radius={20} bubble={t('tryAgain')} />
          <AppText color="secondary" style={{ flex: 1 }}>{t('yourPlanDidNotChangeAndFree')}</AppText>
        </Card>
        <Banner tone="danger" icon="card-outline" title={t('yourCardWasDeclined')}
          body={t('noChargeWasMadeAndYourPlan')} />
        <Card>
          <AppText variant="h4">{t('whatHappensNext')}</AppText>
          <AppText color="secondary">{t('freeFeaturesRemainFullyAvailable')}</AppText>
          <AppText color="secondary">{t('retryingWillNotCreateADuplicatePayment')}</AppText>
          <AppText color="secondary">{t('needHelpContactSupportFromProfile')}</AppText>
        </Card>
      </Page>
    );
  }
  return (
    <Page footer={<Button title={t('backToPlans')} onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
      <ScreenHeader title={t('checkoutCancelled')} onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow={t('aLLGOOD')} />
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 26 }}>
        <Illustration variant="cloud" width={210} height={150} radius={26} bubble />
        <AppText variant="h4" style={{ textAlign: 'center' }}>{t('noPressureEver')}</AppText>
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          {state.subscription.planId === 'free'
            ? t('keepPractisingOnFreeLeriIsStill')
            : t('yourCurrentPlanIsUnchangedLeriIs')}
        </AppText>
      </Card>
      <Banner tone="info" title={t('nothingWasCharged')}
        body={t('youCancelledBeforeConfirmingYourCurrentPlan')} />
    </Page>
  );
}

export function SubscriptionManageScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  const plan = (plans.data ?? []).find((p) => p.id === state.subscription.planId);
  const sub = state.subscription;
  const trial = isTrialSubscription(sub);
  const freezeView = streakFreezeView(
    sub.streakFreeze ?? state.progress.streakFreeze,
    sub.planId !== 'free',
  );
  return (
    <Page>
      <ScreenHeader title={t('subscription')} subtitle={t('planRenewalReceiptsAndControls')} onBack={nav.goBack} />
      {trial ? (
        // Trial hero: no billing source, no renewal, no cancel —
        // the trial ends on its own and nothing is charged.
        <HeroCard variant="soft" illustration="celebrate" minHeight={120}
          title={t('trialHeroTitle')}
          subtitle={t('trialHeroBody', {
            v0: trialDaysLeftLabel(sub.trialDaysLeft),
            v1: sub.trialEndsAt ? formatDate(sub.trialEndsAt) : '',
          })}>
          <AppText variant="caption" color="secondary">{t('trialNoCancelNote')}</AppText>
          <Button title={t('activatePremium')} size="medium"
            onPress={() => nav.navigate({ name: 'PlanOverview' })} />
        </HeroCard>
      ) : (
        <HeroCard variant="soft" illustration="celebrate" minHeight={120}
          title={plan?.name ?? sub.planId}
          subtitle={sub.status === 'active'
            ? t('active7CB2', { v0: sub.renewalDate ? t('accessUntil', { v0: formatDate(sub.renewalDate) }) : '' })
            : sub.status === 'cancelled'
              ? t('cancelledPremiumUntil', { v0: formatDate((sub.accessUntil ?? sub.renewalDate ?? '').slice(0, 10)) || t('periodEnd') })
              : t('freePlanNoRenewal')}>
          <AppText variant="caption" color="secondary">{t('billingSource')} {sub.billingSource}</AppText>
        </HeroCard>
      )}
      <Card>
        <ListRow icon="pie-chart-outline" title={t('usageAndQuota')} subtitle={t('voiceMinutesAndDailyTextLimits')}
          onPress={() => nav.navigate({ name: 'UsageQuota' })} />
        <ListRow icon="snow-outline" title={t('streakFreezeTitle')}
          subtitle={freezeView.rowSubtitle}
          onPress={() => nav.navigate({ name: 'Milestones' })} />
{DEMO_MODE ? (
          <>
            <ListRow icon="swap-horizontal-outline" title={t('changePlan')} subtitle={t('upgradeOrDowngrade')}
              onPress={() => nav.navigate({ name: 'PlanOverview' })} />
            <ListRow icon="refresh-outline" title={t('restorePurchase')} subtitle={t('checkForAnExistingPurchase')}
              onPress={() => {
                const restored = actions.restorePurchase();
                if (DEMO_MODE) {
                  actions.showToast(restored ? t('purchaseFoundAndRestored') : t('noPreviousPurchaseFound'), restored ? 'success' : 'info');
                }
              }} />
          </>
        ) : (
          // API mode: no fake restore menu (gateway checkout has no
          // restore); one real row to the plans list to upgrade/renew.
          <ListRow icon="ribbon-outline" title={t('seeAllPlans')}
            subtitle={t('checkoutIsNotAvailableYetNothingTo')}
            onPress={() => nav.navigate({ name: 'PlanOverview' })} />
        )}
        {sub.planId !== 'free' && sub.status === 'active' && !trial ? (
          <ListRow icon="close-circle-outline" title={t('cancelSubscription')} subtitle={t('keepPremiumUntilPeriodEnd')} danger
            onPress={() => nav.navigate({ name: 'Cancellation' })} />
        ) : null}
        {sub.status === 'cancelled' ? (
          <ListRow icon="refresh-circle-outline" title={t('keepPremiumUndoCancellation')}
            subtitle={t('yourAccessContinuesWithoutInterruption')}
            onPress={() => {
              void actions.uncancelSubscription()
                .then(() => actions.showToast(t('cancellationUndonePremiumContinues')))
                .catch((e) => actions.showToast(e instanceof Error ? e.message : t('couldNotUndoCancellation'), 'error'));
            }} />
        ) : null}
        <ListRow icon="help-circle-outline" title={t('billingSupport')} onPress={() => nav.navigate({ name: 'HelpSupport' })} />
      </Card>
      <SectionHeader title={t('invoicesAndReceipts')} />
      {sub.invoices.length === 0 ? (
        <Card><AppText color="secondary">{t('noInvoicesYetReceiptsAppearHereAfter')}</AppText></Card>
      ) : sub.invoices.map((invoice) => (
        <Card key={invoice.id}>
          <ListRow icon="receipt-outline" title={invoice.amountLabel}
            subtitle={`${formatDate(invoice.date)} · ${tPhrase(invoice.status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))}`} value="Preview" />
        </Card>
      ))}
    </Page>
  );
}

export function CancellationScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [accessUntil, setAccessUntil] = useState<string | null>(null);
  const [manageUrl, setManageUrl] = useState<string | null>(null);
  const sub = state.subscription;
  // PF13: refreshing/deep-linking here after cancelling showed the
  // cancel form again (and lost the access date, since renewalDate
  // is null once cancelled). Show the real state + undo instead.
  if (sub.planId !== 'free' && sub.status === 'cancelled' && !done) {
    const until = (sub.accessUntil ?? '').slice(0, 10);
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title={t('keepPremiumUndoCancellation')} onPress={() => {
            void actions.uncancelSubscription()
              .then(() => { actions.showToast(t('cancellationUndonePremiumContinues')); nav.replace({ name: 'SubscriptionManage' }); })
              .catch((e) => actions.showToast(e instanceof Error ? e.message : t('couldNotUndoCancellation'), 'error'));
          }} />
          <Button title={t('backToSubscription')} variant="secondary"
            onPress={() => nav.replace({ name: 'SubscriptionManage' })} />
        </View>
      )}>
        <ScreenHeader title={t('subscriptionCancelled')} onBack={nav.goBack} />
        <Banner tone="info" title={t('cancellationAlreadyConfirmed')}
          body={t('premiumStaysActiveUntilThenYouMove', { v0: until ? formatDate(until) : t('thePeriodEnd') })} />
      </Page>
    );
  }
  if (isTrialSubscription(sub) && !done) {
    // Deep link / switch-to-Free during the trial: the API would
    // answer 422 — explain instead of offering a cancel form.
    const banner = trialBannerView(sub);
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title={t('activatePremium')}
            onPress={() => nav.replace({ name: 'PlanOverview' })} />
          <Button title={t('backToSubscription')} variant="secondary"
            onPress={() => nav.replace({ name: 'SubscriptionManage' })} />
        </View>
      )}>
        <ScreenHeader title={t('trialHeroTitle')} onBack={nav.goBack} />
        <Banner tone="info" title={banner?.title ?? t('trialHeroTitle')}
          body={t('trialNoCancelNote')} />
      </Page>
    );
  }
  if (sub.planId === 'free') {
    return (
      <Page footer={<Button title={t('backToPlans')} onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title={t('cancellation')} onBack={nav.goBack} />
        <Banner tone="info" title={t('youAreOnTheFreePlan')} body={t('thereIsNothingToCancel')} />
      </Page>
    );
  }
  if (done) {
    return (
      <Page footer={<Button title={t('done')} onPress={() => nav.replace({ name: 'SubscriptionManage' })} />}>
        <ScreenHeader title={t('subscriptionCancelled')} onBack={() => nav.replace({ name: 'SubscriptionManage' })} />
        <Banner tone="success" title={t('cancellationConfirmed')}
          body={t('premiumStaysActiveUntilThenYouMove352B', { v0: accessUntil ? formatDate(accessUntil.slice(0, 10)) : sub.renewalDate ? formatDate(sub.renewalDate) : t('thePeriodEnd'), v1: manageUrl ? t('manageItInYourStore', { v0: manageUrl }) : '' })} />
      </Page>
    );
  }
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title={t('keepPremium')} onPress={() => nav.goBack()} />
        <Button title={t('cancelSubscription')} variant="destructiveGhost" size="medium" onPress={() => setConfirm(true)} />
      </View>
    )}>
      <ScreenHeader title={t('cancelSubscription')} subtitle={t('clearTermsNoPressure')} onBack={nav.goBack} eyebrow={t('bEFOREYOUGO')} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={96} height={70} radius={20} bubble={t('weLlMissYou')} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {t('yourStreakXPAndSavedWordsStay')} </AppText>
      </Card>
      <Card>
        <AppText variant="h4">{t('whatChanges')}</AppText>
        <AppText color="secondary">{t('premiumContinuesUntil')} {sub.renewalDate ? formatDate(sub.renewalDate) : t('theEndOfThisPeriod')}.</AppText>
        <AppText color="secondary">{t('afterThatCoreCoursesAndFreePlan')}</AppText>
        <AppText color="secondary">{t('progressStreakSavedWordsAndHistoryAre')}</AppText>
        <AppText color="secondary">{t('youCanUndoThisCancellationAnyTime')}</AppText>
        {!DEMO_MODE ? (
          <AppText color="secondary">{t('thisCancelsYourLERIVOGrantThereIs')}</AppText>
        ) : null}
      </Card>
      {cancelError ? <Banner tone="danger" title={t('cancellationFailed')} body={cancelError} /> : null}
      <Field label={t('reasonOptional')} value={reason} onChangeText={setReason} multiline
        placeholder={t('whatCouldWeImprove')} hint={t('usedOnlyToImproveTheProduct')} />
      <Dialog visible={confirm} title={t('confirmCancellation')}
        body={t('premiumRemainsUntil', { v0: sub.renewalDate ? formatDate(sub.renewalDate) : t('periodEnd') })}
        confirmLabel={cancelling ? t('cancelling') : t('yesCancel')} cancelLabel={t('keepPremium')} destructive
        onConfirm={() => {
          setCancelling(true); setCancelError(null);
          actions.cancelSubscription(reason.trim() || undefined)
            .then((result) => {
              setAccessUntil(result.accessUntil ?? null);
              setManageUrl(result.manageUrl ?? null);
              setConfirm(false); setDone(true);
            })
            .catch((e) => {
              setConfirm(false);
              setCancelError(e instanceof Error ? e.message : t('cancellationCouldNotBeCompleted'));
            })
            .finally(() => setCancelling(false));
        }}
        onCancel={() => setConfirm(false)} />
    </Page>
  );
}

export function UsageQuotaScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const usage = state.subscription.usage;
  // Trial / one-time / monthly copy comes from one helper so the
  // one-time free quota never promises a refill or reset date.
  const quota = voiceQuotaView(state.subscription);
  const rows = [
    {
      label: t('voiceMinutes'), used: usage.voiceMinutesUsed,
      limit: usage.voiceMinutesLimit, unit: quota.unit, voice: true,
      unlimited: false,
    },
    {
      label: t('textMessages'), used: usage.textMessagesUsedToday ?? usage.tutorMinutesUsed,
      limit: usage.textMessagesLimitPerDay ?? usage.tutorMinutesLimit,
      unit: t('messagesToday'), unlimited: false,
    },
    {
      label: t('writingFeedback'), used: usage.writingFeedbackUsedToday ?? 0,
      limit: usage.writingFeedbackLimitPerDay ?? 0,
      unit: t('feedbackRequestsToday'), unlimited: false,
    },
    {
      label: t('assessments'), used: usage.assessmentsUsed,
      limit: usage.assessmentsLimit, unit: t('completedAssessments'),
      unlimited: false, assessments: true,
    },
  ];
  return (
    <Page footer={state.subscription.planId === 'free'
      ? <Button title={t('seePremiumPlans')} onPress={() => nav.navigate({ name: 'PlanOverview' })} />
      : isTrialSubscription(state.subscription)
        ? <Button title={t('activatePremium')} onPress={() => nav.navigate({ name: 'PlanOverview' })} />
        : <Button title={t('manageSubscription')} variant="secondary" onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />}>
      <ScreenHeader title={t('usageAndQuota')} subtitle={quota.subtitle} onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="cloud" minHeight={116}
        title={t('voiceMinutesLeft', { v0: Math.max(0, usage.voiceMinutesLimit - usage.voiceMinutesUsed) })}
        subtitle={quota.heroSubtitle} />
      {rows.map((row) => {
        // QA29 DS6/S2: each number appears once (badge = left,
        // body = used/limit); assessments state their cooldown.
        if ('assessments' in row && row.assessments) {
          const view = assessmentUsageView(row.used);
          return (
            <Card key={row.label}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <AppText variant="h4">{row.label}</AppText>
                <Badge label={view.badge} tone="info" />
              </View>
              <AppText color="secondary">{view.body}</AppText>
            </Card>
          );
        }
        const view = usageRowView(row);
        const left = Math.max(0, row.limit - row.used);
        return (
          <Card key={row.label}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText variant="h4">{row.label}</AppText>
              <Badge label={view.badge}
                tone={left === 0 ? 'danger' : view.pct > 80 ? 'warning' : 'success'} />
            </View>
            <ProgressBar value={view.pct} label={t('labelUsedOfLimit', { v0: tPhrase(row.label), v1: row.used, v2: row.limit })} />
            <AppText color="secondary">{view.body}</AppText>
            {left === 0 ? (
              <AppText variant="caption" color="warning">
                {'voice' in row && row.voice ? quota.limitReachedNote : t('limitReachedLessonsReviewsAndSavedWords')} </AppText>
            ) : null}
          </Card>
        );
      })}
      <Banner tone="info" title={t('howUsageCounts')}
        body={quota.howBody} />
    </Page>
  );
}
