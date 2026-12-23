// F1–F7 Subscription & billing (design system §8F).
// Plans, entitlement, and usage come from the API in API mode
// (contract 04 §8). Checkout itself is not connected yet (store IAP +
// server receipt verification is a later slice), so API mode says so
// honestly instead of simulating a purchase. Demo mode keeps the
// labelled simulated checkout with sample prices.
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  AchievementBadge, AppText, Badge, Banner, Button, Card, ChoiceRow, CircularProgress, Confetti, Dialog,
  ErrorState, Field, HeroCard, ListRow, LoadingList, Illustration, Page, ProgressBar,
  ScreenHeader, SectionHeader, VoiceOrb,
} from '../components/ui';
import { useApp, useAsync } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { formatDate, ScreenProps } from './shared';

const DEMO_PRICE_NOTE = 'Sample demo prices — not an offer. No payment is processed in this build.';
const API_PRICE_NOTE = 'Prices and limits come from the server. Checkout is not available in this build yet — your current plan and usage below are real.';

export function PlanOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  return (
    <Page>
      <ScreenHeader title="Plans" subtitle="Choose the practice level that fits you." onBack={nav.goBack} eyebrow="GO FURTHER" />
      <HeroCard eyebrow="LERIVO PRO" illustration="celebrate" gradient="sunset" minHeight={172} bubble="Go Pro!"
        title="Speak more, grow faster"
        subtitle="Full voice sessions, every course, and deep progress insights." />
      <Card>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <AchievementBadge icon="mic" label="300 Voice Min" />
          <AchievementBadge icon="book" label="All Courses" />
          <AchievementBadge icon="stats-chart" label="Deep Insights" />
          <AchievementBadge icon="trophy" label="Pro Badge" />
        </View>
      </Card>
      <Banner tone="info" icon="pricetag-outline" title={DEMO_MODE ? 'Demo pricing' : 'Pricing'} body={DEMO_MODE ? DEMO_PRICE_NOTE : API_PRICE_NOTE} />
      {plans.loading ? <LoadingList />
        : plans.error ? <ErrorState message={plans.error} onRetry={plans.retry} />
        : (plans.data ?? []).map((plan) => {
          const current = state.subscription.planId === plan.id;
          return (
            <Card key={plan.id} tone={plan.recommended ? 'hero' : 'surface'}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <AppText variant="h3" color={plan.recommended ? '#FFFFFF' : undefined}>{plan.name}</AppText>
                {plan.recommended ? <Badge label="Best value" tone="white" /> : null}
                {current ? <Badge label="✓ Your plan" tone={plan.recommended ? 'white' : 'soft'} /> : null}
              </View>
              <AppText color={plan.recommended ? '#EDE9FF' : 'secondary'}>{plan.tagline}</AppText>
              <AppText variant="metric" color={plan.recommended ? '#FFFFFF' : undefined}>
                {plan.priceLabel}
                <AppText color={plan.recommended ? '#EDE9FF' : 'secondary'}>{plan.interval === 'free' ? ' forever' : plan.interval === 'month' ? ' / month' : ' / year'}</AppText>
              </AppText>
              {plan.benefits.map((b) => <AppText key={b} color={plan.recommended ? '#FFFFFF' : 'secondary'}>✓ {b}</AppText>)}
              <AppText variant="caption" color={plan.recommended ? '#EDE9FF' : 'tertiary'}>
                {plan.interval === 'free' ? 'No card required.'
                  : 'Renews automatically in production until cancelled; cancel any time and keep access to period end.'}
              </AppText>
              {!current ? (
                <Button variant={plan.recommended ? 'white' : 'primary'}
                  title={plan.id === 'free' ? 'Switch to Free' : `Choose ${plan.name}`}
                  onPress={() => plan.id === 'free'
                    ? nav.navigate({ name: 'Cancellation' })
                    : nav.navigate({ name: 'Checkout', planId: plan.id })} />
              ) : null}
            </Card>
          );
        })}
      <Button title="Compare plans in detail" variant="secondary"
        onPress={() => nav.navigate({ name: 'PlanComparison' })} />
      <Button title="Manage subscription" variant="tertiary" size="small"
        onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />
    </Page>
  );
}

export function PlanComparisonScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  const labels = plans.data?.[0]?.limits.map((l) => l.label) ?? [];
  return (
    <Page>
      <ScreenHeader title="Compare plans" subtitle="Meaningful limits, no vague “unlimited”." onBack={nav.goBack} eyebrow="SIDE BY SIDE" />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={92} height={68} radius={20} bubble="Honest limits" />
        <AppText color="secondary" style={{ flex: 1 }}>Every limit below is a real number — pick the practice level you will actually use.</AppText>
      </Card>
      {plans.loading ? <LoadingList />
        : plans.error ? <ErrorState message={plans.error} onRetry={plans.retry} />
        : (
          <>
            <Card style={{ padding: 16 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <View style={{ flex: 1.35 }}><AppText variant="label">FEATURE</AppText></View>
                {(plans.data ?? []).map((p) => (
                  <View key={p.id} style={{ flex: 1 }}>
                    <AppText variant="label" color={state.subscription.planId === p.id ? 'primary' : undefined}>
                      {p.name.replace('Pro ', 'Pro\n')}
                    </AppText>
                  </View>
                ))}
              </View>
              {labels.map((label) => (
                <View key={label} style={{ flexDirection: 'row', gap: 6, paddingVertical: 10, borderTopWidth: 1, borderTopColor: 'rgba(139,124,246,0.18)' }}>
                  <View style={{ flex: 1.35 }}><AppText variant="bodyMedium">{label}</AppText></View>
                  {(plans.data ?? []).map((p) => (
                    <View key={p.id} style={{ flex: 1 }}>
                      <AppText variant="caption" color="secondary">
                        {p.limits.find((l) => l.label === label)?.value}
                      </AppText>
                    </View>
                  ))}
                </View>
              ))}
            </Card>
            {(plans.data ?? []).filter((p) => p.id !== 'free' && p.id !== state.subscription.planId).map((p) => (
              <Button key={p.id} title={`Choose ${p.name} — ${p.priceLabel}/${p.interval}`}
                variant={p.recommended ? 'primary' : 'secondary'}
                onPress={() => nav.navigate({ name: 'Checkout', planId: p.id })} />
            ))}
            <AppText variant="caption" color="tertiary">{DEMO_MODE ? DEMO_PRICE_NOTE : API_PRICE_NOTE}</AppText>
          </>
        )}
    </Page>
  );
}

export function CheckoutScreen({ nav, planId }: ScreenProps & { planId: string }) {
  const plans = useAsync(() => repository.listPlans(), []);
  const [method, setMethod] = useState<'card' | 'store' | 'fail'>('card');
  const [confirmed, setConfirmed] = useState(false);
  const plan = (plans.data ?? []).find((p) => p.id === planId);
  if (plans.loading) return <Page><ScreenHeader title="Checkout" onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  if (!plan) return <Page><ScreenHeader title="Checkout" onBack={nav.goBack} /><ErrorState message="Plan not found." onRetry={plans.retry} /></Page>;
  const tax = Math.round(plan.amountMinor * 0.1);
  const money = (minor: number) => `$${(minor / 100).toFixed(2)}`;
  return (
    <Page footer={(
      <Button title={!DEMO_MODE ? 'Checkout not available yet'
          : confirmed ? `Confirm demo checkout — ${money(plan.amountMinor + tax)}` : 'Tick “I confirm” below to continue'}
        disabled={!DEMO_MODE || !confirmed}
        onPress={() => nav.replace({
          name: 'PaymentProcessing', planId,
          outcome: method === 'fail' ? 'failed' : 'success',
        })} />
    )}>
      <ScreenHeader title="Checkout confirmation" subtitle="Review everything before confirming." onBack={nav.goBack} eyebrow="ALMOST THERE" />
      <HeroCard eyebrow={plan.name.toUpperCase()} illustration="cloud" gradient="violet" minHeight={172} bubble
        title={DEMO_MODE ? `${plan.priceLabel} / ${plan.interval} (demo)` : `${plan.priceLabel} / ${plan.interval}`}
        subtitle={DEMO_MODE
          ? `${plan.tagline}. Total today ${money(plan.amountMinor + tax)} including demo tax — cancel any time.`
          : `${plan.tagline}.`} />
      {DEMO_MODE ? (
        <Banner tone="warning" icon="shield-checkmark-outline" title="Demo checkout"
          body="No card is charged and no store purchase happens. Success is shown only after the simulated confirmation step." />
      ) : (
        <Banner tone="warning" icon="shield-checkmark-outline" title="Checkout not available yet"
          body="Purchases will go through the app store with server verification. That is not connected in this build, so no payment can be taken and your plan will not change here." />
      )}
      <Card>
        <ListRow icon="ribbon-outline" title={plan.name} subtitle={plan.tagline} value={plan.priceLabel} />
        <ListRow icon="calendar-outline" title="Billing interval"
          subtitle={plan.interval === 'year' ? 'Every 12 months' : 'Every month'} value={plan.interval} />
        {DEMO_MODE ? (
          <>
            <ListRow icon="receipt-outline" title="Taxes (demo estimate)" value={money(tax)} />
            <ListRow icon="cash-outline" title="Total due today (demo)" value={money(plan.amountMinor + tax)} />
          </>
        ) : (
          <ListRow icon="cash-outline" title="Price" value={plan.priceLabel} />
        )}
        <AppText variant="caption" color="tertiary">
          Renews automatically in production at {plan.priceLabel}/{plan.interval} until cancelled.
          Cancel any time; access continues to the end of the paid period.
        </AppText>
      </Card>
      <SectionHeader title="Payment method" />
      <ChoiceRow title="Card (demo)" subtitle="No card details are collected in this build."
        icon="card-outline" selected={method === 'card'} onPress={() => setMethod('card')} />
      <ChoiceRow title="App store billing (demo)" subtitle="Production uses Apple/Google in-app purchase with server verification."
        icon="storefront-outline" selected={method === 'store'} onPress={() => setMethod('store')} />
      <ChoiceRow title="Simulate a failed payment" subtitle="See the failure and retry state."
        icon="alert-circle-outline" selected={method === 'fail'} onPress={() => setMethod('fail')} />
      <ChoiceRow title="I confirm this demo checkout" subtitle="Explicit confirmation is required before processing."
        multi selected={confirmed} onPress={() => setConfirmed((v) => !v)} />
      <Button title="Cancel checkout" variant="tertiary"
        onPress={() => nav.replace({ name: 'PaymentProcessing', planId, outcome: 'cancelled' })} />
    </Page>
  );
}

export function PaymentProcessingScreen({ nav, planId, outcome }:
  ScreenProps & { planId: string; outcome: 'success' | 'failed' | 'cancelled' }) {
  const { actions } = useApp();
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
        <Card tone="deep" style={{ alignItems: 'center', gap: 14, paddingVertical: 34, marginTop: 30 }}>
          <VoiceOrb size={168} active icon="card" />
          <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>Processing…</AppText>
          <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
            Confirming with the payment provider (simulated). Do not close the app —
            success is never shown before confirmation.
          </AppText>
          <View style={{ alignSelf: 'stretch' }}><ProgressBar value={55} label="Payment processing" onDark /></View>
          <AppText variant="caption" color="#9890C4" style={{ textAlign: 'center' }}>Pending state: if this takes long, you can safely retry without double charge (idempotency in production).</AppText>
        </Card>
      </Page>
    );
  }
  if (outcome === 'success' && !DEMO_MODE) {
    return (
      <Page footer={<Button title="Back to plans" onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title="Checkout unavailable" onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow="NO CHARGE MADE" />
        <Banner tone="warning" icon="alert-circle-outline" title="No purchase was made"
          body="Checkout is not connected in this build, so nothing was charged and your plan did not change." />
      </Page>
    );
  }
  if (outcome === 'success') {
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title="Start learning with Pro" onPress={() => nav.resetToTab('learn')} />
          <Button title="View subscription" variant="secondary"
            onPress={() => nav.replace({ name: 'SubscriptionManage' })} />
        </View>
      )}>
        <Confetti />
        <HeroCard eyebrow="CONFIRMED (DEMO)" illustration="celebrate" bubble="Welcome to Pro!"
          title={`${plan?.name ?? 'Pro'} is active 🎉`}
          subtitle="All courses, full voice sessions, and 300 tutor minutes are unlocked in this demo. No real payment was processed." />
        <Card>
          <AppText variant="h4">What just unlocked</AppText>
          <ListRow icon="book-outline" title="Every course" subtitle="Including English for Work and B2 material" />
          <ListRow icon="mic-outline" title="Full voice sessions" subtitle="300 tutor minutes this period" />
          <ListRow icon="stats-chart-outline" title="Deep progress insights" subtitle="Skill trends and detailed reports" />
        </Card>
        <Banner tone="success" icon="receipt-outline" title="Demo receipt saved"
          body="Find it any time under Subscription → Invoices and receipts. Cancel whenever — Pro stays until period end." />
      </Page>
    );
  }
  if (outcome === 'failed') {
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title="Retry checkout" onPress={() => nav.replace({ name: 'Checkout', planId })} />
          <Button title="Stay on Free" variant="secondary" onPress={() => nav.replace({ name: 'PlanOverview' })} />
        </View>
      )}>
        <ScreenHeader title="Payment failed" onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow="NO CHARGE MADE" />
        <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="cloud" width={92} height={68} radius={20} bubble="Try again" />
          <AppText color="secondary" style={{ flex: 1 }}>Your plan did not change and Free features stay fully available.</AppText>
        </Card>
        <Banner tone="danger" icon="card-outline" title="Your card was declined (simulated)"
          body="No charge was made and your plan did not change. Check the payment method or try another one." />
        <Card>
          <AppText variant="h4">What happens next</AppText>
          <AppText color="secondary">• Free features remain fully available.</AppText>
          <AppText color="secondary">• Retrying will not create a duplicate payment.</AppText>
          <AppText color="secondary">• Need help? Contact support from Profile.</AppText>
        </Card>
      </Page>
    );
  }
  return (
    <Page footer={<Button title="Back to plans" onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
      <ScreenHeader title="Checkout cancelled" onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow="ALL GOOD" />
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 26 }}>
        <Illustration variant="cloud" width={210} height={150} radius={26} bubble />
        <AppText variant="h4" style={{ textAlign: 'center' }}>No pressure, ever</AppText>
        <AppText color="secondary" style={{ textAlign: 'center' }}>Keep practising on Free — Leri is still in your corner.</AppText>
      </Card>
      <Banner tone="info" title="Nothing was charged"
        body="You cancelled before confirming. Your current plan is unchanged." />
    </Page>
  );
}

export function SubscriptionManageScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  const plan = (plans.data ?? []).find((p) => p.id === state.subscription.planId);
  const sub = state.subscription;
  return (
    <Page>
      <ScreenHeader title="Subscription" subtitle="Plan, renewal, receipts, and controls." onBack={nav.goBack} eyebrow="YOUR PLAN" />
      <HeroCard eyebrow="YOUR PLAN" illustration="coffee" gradient="violet" minHeight={172} bubble
        title={plan?.name ?? sub.planId}
        subtitle={sub.status === 'active' ? `Active · renews ${sub.renewalDate ? formatDate(sub.renewalDate) : ''}`
          : sub.status === 'cancelled' ? `Cancelled · Pro until ${sub.renewalDate ? formatDate(sub.renewalDate) : 'period end'}`
          : 'Free plan · no renewal'}>
        <AppText variant="caption" color="#EDE9FF">Billing source: {sub.billingSource}</AppText>
      </HeroCard>
      <Card>
        <ListRow icon="pie-chart-outline" title="Usage and quota" subtitle="Tutor and voice minutes this period"
          onPress={() => nav.navigate({ name: 'UsageQuota' })} />
        <ListRow icon="swap-horizontal-outline" title="Change plan" subtitle="Upgrade or downgrade"
          onPress={() => nav.navigate({ name: 'PlanOverview' })} />
        <ListRow icon="refresh-outline" title="Restore purchase" subtitle="Check for an existing purchase"
          onPress={() => {
            const restored = actions.restorePurchase();
            if (DEMO_MODE) {
              actions.showToast(restored ? 'Purchase found and restored (demo).' : 'No previous purchase found in this demo.', restored ? 'success' : 'info');
            }
          }} />
        {sub.planId !== 'free' && sub.status === 'active' ? (
          <ListRow icon="close-circle-outline" title="Cancel subscription" subtitle="Keep Pro until period end" danger
            onPress={() => nav.navigate({ name: 'Cancellation' })} />
        ) : null}
        <ListRow icon="help-circle-outline" title="Billing support" onPress={() => nav.navigate({ name: 'HelpSupport' })} />
      </Card>
      <SectionHeader title="Invoices and receipts" />
      {sub.invoices.length === 0 ? (
        <Card><AppText color="secondary">{DEMO_MODE ? 'No invoices yet. Demo receipts appear here after a demo checkout.' : 'No invoices yet.'}</AppText></Card>
      ) : sub.invoices.map((invoice) => (
        <Card key={invoice.id}>
          <ListRow icon="receipt-outline" title={invoice.amountLabel}
            subtitle={`${formatDate(invoice.date)} · ${invoice.status}`} value={invoice.id.slice(0, 12)} />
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
  const sub = state.subscription;
  if (sub.planId === 'free') {
    return (
      <Page footer={<Button title="Back to plans" onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title="Cancellation" onBack={nav.goBack} />
        <Banner tone="info" title="You are on the Free plan" body="There is nothing to cancel." />
      </Page>
    );
  }
  if (done) {
    return (
      <Page footer={<Button title="Done" onPress={() => nav.replace({ name: 'SubscriptionManage' })} />}>
        <ScreenHeader title="Subscription cancelled" onBack={() => nav.replace({ name: 'SubscriptionManage' })} />
        <Banner tone="success" title="Cancellation confirmed"
          body={`Pro stays active until ${sub.renewalDate ? formatDate(sub.renewalDate) : 'the period end'}, then you move to Free. Your progress and saved words are kept.`} />
      </Page>
    );
  }
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title="Keep Pro" onPress={() => nav.goBack()} />
        <Button title="Cancel subscription" variant="destructive" onPress={() => setConfirm(true)} />
      </View>
    )}>
      <ScreenHeader title="Cancel subscription" subtitle="Clear terms, no pressure." onBack={nav.goBack} eyebrow="BEFORE YOU GO" />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={96} height={70} radius={20} bubble="We’ll miss you" />
        <AppText color="secondary" style={{ flex: 1 }}>
          Your streak, XP and saved words stay yours either way. Here is exactly what changes:
        </AppText>
      </Card>
      <Card>
        <AppText variant="h4">What changes</AppText>
        <AppText color="secondary">• Pro continues until {sub.renewalDate ? formatDate(sub.renewalDate) : 'the end of this period'}.</AppText>
        <AppText color="secondary">• After that: core courses and Free-plan limits apply.</AppText>
        <AppText color="secondary">• Progress, streak, saved words, and history are kept.</AppText>
        <AppText color="secondary">• You can resubscribe any time{DEMO_MODE ? '; pause is not offered in this demo' : ''}.</AppText>
      </Card>
      {cancelError ? <Banner tone="danger" title="Cancellation failed" body={cancelError} /> : null}
      <Field label="Reason (optional)" value={reason} onChangeText={setReason} multiline
        placeholder="What could we improve?" hint="Used only to improve the product." />
      <Dialog visible={confirm} title="Confirm cancellation?"
        body={`Pro remains until ${sub.renewalDate ? formatDate(sub.renewalDate) : 'period end'}.${DEMO_MODE ? ' No further demo renewals.' : ''}`}
        confirmLabel={cancelling ? 'Cancelling…' : 'Yes, cancel'} cancelLabel="Keep Pro" destructive
        onConfirm={() => {
          setCancelling(true); setCancelError(null);
          actions.cancelSubscription()
            .then(() => { setConfirm(false); setDone(true); })
            .catch((e) => {
              setConfirm(false);
              setCancelError(e instanceof Error ? e.message : 'Cancellation could not be completed.');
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
  const rows = [
    { label: 'AI tutor minutes', used: usage.tutorMinutesUsed, limit: usage.tutorMinutesLimit, unit: 'minutes of conversation' },
    { label: 'Voice minutes', used: usage.voiceMinutesUsed, limit: usage.voiceMinutesLimit, unit: 'minutes of voice session' },
    { label: 'Assessments', used: usage.assessmentsUsed, limit: usage.assessmentsLimit, unit: 'completed assessments' },
  ];
  return (
    <Page footer={state.subscription.planId === 'free'
      ? <Button title="See Pro plans" onPress={() => nav.navigate({ name: 'PlanOverview' })} />
      : <Button title="Manage subscription" variant="secondary" onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />}>
      <ScreenHeader title="Usage and quota" subtitle={usage.resetDate ? `Resets ${formatDate(usage.resetDate)}.` : 'Current period.'} onBack={nav.goBack} eyebrow="THIS PERIOD" />
      <HeroCard eyebrow="PRACTICE FUEL" illustration="coffee" gradient="sunset" minHeight={172} bubble
        title={`${Math.max(0, usage.tutorMinutesLimit - usage.tutorMinutesUsed)} tutor minutes left`}
        subtitle="Minutes refill on your reset date. Text lessons never run out." />
      {rows.map((row) => {
        const left = Math.max(0, row.limit - row.used);
        const pct = row.limit > 0 ? Math.min(100, (row.used / row.limit) * 100) : 0;
        return (
          <Card key={row.label}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText variant="h4">{row.label}</AppText>
              <Badge label={left === 0 ? 'Used up' : `${left} left`} tone={left === 0 ? 'danger' : pct > 80 ? 'warning' : 'success'} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <CircularProgress value={pct} size={84} label={`${Math.round(pct)}%`} sublabel="used" />
              <View style={{ flex: 1, gap: 8 }}>
                <ProgressBar value={pct} label={`${row.label} ${row.used} of ${row.limit}`} />
                <AppText color="secondary">{row.used} of {row.limit} {row.unit} used this period.</AppText>
              </View>
            </View>
            {left === 0 ? (
              <AppText variant="caption" color="warning">
                Limit reached. Text lessons, reviews, and saved words remain available until reset.
              </AppText>
            ) : null}
          </Card>
        );
      })}
      <Banner tone="info" title="How usage counts"
        body={DEMO_MODE
          ? 'Tutor minutes count conversation time; voice minutes count live session time. The server is authoritative in production — this demo counts locally.'
          : 'Tutor minutes count conversation time; voice minutes count live session time. Usage is metered by the server.'} />
    </Page>
  );
}
