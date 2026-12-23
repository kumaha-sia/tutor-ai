// F1–F7 Subscription & billing (design system §8F).
// Demo checkout only: no payment provider, no charge, sample prices are
// labelled as such everywhere they appear.
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  AppText, Badge, Banner, Button, Card, ChoiceRow, Dialog, ErrorState,
  Field, ListRow, LoadingList, Page, ProgressBar, ScreenHeader, SectionHeader,
} from '../components/ui';
import { useApp, useAsync } from '../state/AppContext';
import { repository } from '../data/mockRepository';
import { formatDate, ScreenProps } from './shared';

const DEMO_PRICE_NOTE = 'Sample demo prices — not an offer. No payment is processed in this build.';

export function PlanOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  return (
    <Page>
      <ScreenHeader title="Plans" subtitle="Choose the practice level that fits you." onBack={nav.goBack} />
      <Banner tone="info" icon="pricetag-outline" title="Demo pricing" body={DEMO_PRICE_NOTE} />
      {plans.loading ? <LoadingList />
        : plans.error ? <ErrorState message={plans.error} onRetry={plans.retry} />
        : (plans.data ?? []).map((plan) => {
          const current = state.subscription.planId === plan.id;
          return (
            <Card key={plan.id} tone={plan.recommended ? 'soft' : 'surface'}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <AppText variant="h3">{plan.name}</AppText>
                {plan.recommended ? <Badge label="Best value" tone="success" /> : null}
                {current ? <Badge label="Current plan" /> : null}
              </View>
              <AppText color="secondary">{plan.tagline}</AppText>
              <AppText variant="metric">
                {plan.priceLabel}
                <AppText color="secondary">{plan.interval === 'free' ? ' forever' : plan.interval === 'month' ? ' / month' : ' / year'}</AppText>
              </AppText>
              {plan.benefits.map((b) => <AppText key={b} color="secondary">✓ {b}</AppText>)}
              <AppText variant="caption" color="tertiary">
                {plan.interval === 'free' ? 'No card required.'
                  : 'Renews automatically in production until cancelled; cancel any time and keep access to period end.'}
              </AppText>
              {!current ? (
                <Button title={plan.id === 'free' ? 'Switch to Free' : `Choose ${plan.name}`}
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
      <ScreenHeader title="Compare plans" subtitle="Meaningful limits, no vague “unlimited”." onBack={nav.goBack} />
      {plans.loading ? <LoadingList />
        : plans.error ? <ErrorState message={plans.error} onRetry={plans.retry} />
        : (
          <>
            <Card>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1.2 }}><AppText variant="label">FEATURE</AppText></View>
                {(plans.data ?? []).map((p) => (
                  <View key={p.id} style={{ flex: 1 }}>
                    <AppText variant="label" color={state.subscription.planId === p.id ? 'primary' : undefined}>
                      {p.name.replace('Pro ', 'Pro\n')}
                    </AppText>
                  </View>
                ))}
              </View>
              {labels.map((label) => (
                <View key={label} style={{ flexDirection: 'row', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#E5E3EF' }}>
                  <View style={{ flex: 1.2 }}><AppText variant="bodyMedium">{label}</AppText></View>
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
            <AppText variant="caption" color="tertiary">{DEMO_PRICE_NOTE}</AppText>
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
      <Button title={`Confirm demo checkout — ${money(plan.amountMinor + tax)}`}
        disabled={!confirmed}
        onPress={() => nav.replace({
          name: 'PaymentProcessing', planId,
          outcome: method === 'fail' ? 'failed' : 'success',
        })} />
    )}>
      <ScreenHeader title="Checkout confirmation" subtitle="Review everything before confirming." onBack={nav.goBack} />
      <Banner tone="warning" icon="shield-checkmark-outline" title="Demo checkout"
        body="No card is charged and no store purchase happens. Success is shown only after the simulated confirmation step." />
      <Card>
        <ListRow icon="ribbon-outline" title={plan.name} subtitle={plan.tagline} value={plan.priceLabel} />
        <ListRow icon="calendar-outline" title="Billing interval"
          subtitle={plan.interval === 'year' ? 'Every 12 months' : 'Every month'} value={plan.interval} />
        <ListRow icon="receipt-outline" title="Taxes (demo estimate)" value={money(tax)} />
        <ListRow icon="cash-outline" title="Total due today (demo)" value={money(plan.amountMinor + tax)} />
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
      if (outcome === 'success') actions.setPlan(planId);
    }, 1800);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === 'processing') {
    return (
      <Page>
        <View style={{ alignItems: 'center', gap: 16, paddingTop: 48 }}>
          <AppText variant="h2" style={{ textAlign: 'center' }}>Processing…</AppText>
          <AppText color="secondary" style={{ textAlign: 'center' }}>
            Confirming with the payment provider (simulated). Do not close the app —
            success is never shown before confirmation.
          </AppText>
          <ProgressBar value={55} label="Payment processing" />
          <AppText variant="caption" color="tertiary">Pending state: if this takes long, you can safely retry without double charge (idempotency in production).</AppText>
        </View>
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
        <View style={{ alignItems: 'center', gap: 12, paddingTop: 36 }}>
          <Badge label="CONFIRMED (DEMO)" tone="success" />
          <AppText variant="h1" style={{ textAlign: 'center' }}>{plan?.name ?? 'Pro'} is active</AppText>
          <AppText color="secondary" style={{ textAlign: 'center' }}>
            All courses, full voice sessions, and 300 tutor minutes are unlocked in this demo.
            No real payment was processed.
          </AppText>
        </View>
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
        <ScreenHeader title="Payment failed" onBack={() => nav.replace({ name: 'PlanOverview' })} />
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
      <ScreenHeader title="Checkout cancelled" onBack={() => nav.replace({ name: 'PlanOverview' })} />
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
      <ScreenHeader title="Subscription" subtitle="Plan, renewal, receipts, and controls." onBack={nav.goBack} />
      <Card tone="deep">
        <AppText variant="caption" color="#B9AEFF">CURRENT PLAN</AppText>
        <AppText variant="h2" color="#FFFFFF">{plan?.name ?? sub.planId}</AppText>
        <AppText color="#E6E2FF">
          {sub.status === 'active' ? `Active · renews ${sub.renewalDate ? formatDate(sub.renewalDate) : ''}`
            : sub.status === 'cancelled' ? `Cancelled · Pro until ${sub.renewalDate ? formatDate(sub.renewalDate) : 'period end'}`
            : 'Free plan · no renewal'}
        </AppText>
        <AppText variant="caption" color="#B9AEFF">Billing source: {sub.billingSource}</AppText>
      </Card>
      <Card>
        <ListRow icon="pie-chart-outline" title="Usage and quota" subtitle="Tutor and voice minutes this period"
          onPress={() => nav.navigate({ name: 'UsageQuota' })} />
        <ListRow icon="swap-horizontal-outline" title="Change plan" subtitle="Upgrade or downgrade"
          onPress={() => nav.navigate({ name: 'PlanOverview' })} />
        <ListRow icon="refresh-outline" title="Restore purchase" subtitle="Check for an existing purchase"
          onPress={() => {
            const restored = actions.restorePurchase();
            actions.showToast(restored ? 'Purchase found and restored (demo).' : 'No previous purchase found in this demo.', restored ? 'success' : 'info');
          }} />
        {sub.planId !== 'free' && sub.status === 'active' ? (
          <ListRow icon="close-circle-outline" title="Cancel subscription" subtitle="Keep Pro until period end" danger
            onPress={() => nav.navigate({ name: 'Cancellation' })} />
        ) : null}
        <ListRow icon="help-circle-outline" title="Billing support" onPress={() => nav.navigate({ name: 'HelpSupport' })} />
      </Card>
      <SectionHeader title="Invoices and receipts" />
      {sub.invoices.length === 0 ? (
        <Card><AppText color="secondary">No invoices yet. Demo receipts appear here after a demo checkout.</AppText></Card>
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
      <ScreenHeader title="Cancel subscription" subtitle="Clear terms, no pressure." onBack={nav.goBack} />
      <Card>
        <AppText variant="h4">What changes</AppText>
        <AppText color="secondary">• Pro continues until {sub.renewalDate ? formatDate(sub.renewalDate) : 'the end of this period'}.</AppText>
        <AppText color="secondary">• After that: core courses, 10 tutor minutes/month, basic insights.</AppText>
        <AppText color="secondary">• Progress, streak, saved words, and history are kept.</AppText>
        <AppText color="secondary">• You can resubscribe any time; pause is not offered in this demo.</AppText>
      </Card>
      <Field label="Reason (optional)" value={reason} onChangeText={setReason} multiline
        placeholder="What could we improve?" hint="Used only to improve the product." />
      <Dialog visible={confirm} title="Confirm cancellation?"
        body={`Pro remains until ${sub.renewalDate ? formatDate(sub.renewalDate) : 'period end'}. No further demo renewals.`}
        confirmLabel="Yes, cancel" cancelLabel="Keep Pro" destructive
        onConfirm={() => { actions.cancelSubscription(); setConfirm(false); setDone(true); }}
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
      <ScreenHeader title="Usage and quota" subtitle={`Resets ${formatDate(usage.resetDate)}.`} onBack={nav.goBack} />
      {rows.map((row) => {
        const left = Math.max(0, row.limit - row.used);
        const pct = Math.min(100, (row.used / row.limit) * 100);
        return (
          <Card key={row.label}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText variant="h4">{row.label}</AppText>
              <Badge label={left === 0 ? 'Used up' : `${left} left`} tone={left === 0 ? 'danger' : pct > 80 ? 'warning' : 'success'} />
            </View>
            <ProgressBar value={pct} label={`${row.label} ${row.used} of ${row.limit}`} />
            <AppText color="secondary">{row.used} of {row.limit} {row.unit} used this period.</AppText>
            {left === 0 ? (
              <AppText variant="caption" color="warning">
                Limit reached. Text lessons, reviews, and saved words remain available until reset.
              </AppText>
            ) : null}
          </Card>
        );
      })}
      <Banner tone="info" title="How usage counts"
        body="Tutor minutes count conversation time; voice minutes count live session time. The server is authoritative in production — this demo counts locally." />
    </Page>
  );
}
