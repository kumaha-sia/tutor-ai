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
import { assessmentUsageView, checkoutPlanState, compareValueLabel, formatPlanMoney, honestPlanBenefits, usageRowView } from '../domain/format';

const DEMO_PRICE_NOTE = 'Preview prices — no payment is taken here.';
const API_PRICE_NOTE = 'Checkout is not available yet — your current plan and usage below are real.';

export function PlanOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const plans = useAsync(() => repository.listPlans(), []);
  return (
    <Page>
      <ScreenHeader title="Plans" subtitle="Choose the practice level that fits you." onBack={nav.goBack} eyebrow="GO FURTHER" />
      <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={132} bubble="Go Premium!"
        title="Speak more, grow faster"
        subtitle="More voice minutes, Premium tutor modes, and higher daily text limits." />
      {(plans.data ?? []).some((plan) => plan.recommended) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {((plans.data ?? []).find((plan) => plan.recommended)?.limits ?? [])
            .slice(0, 4)
            .map((limit) => (
              <Card key={limit.label} tone="soft" style={{ flexBasis: '47%', flexGrow: 1, padding: 14, gap: 3 }}>
                <AppText variant="h3">{limit.value}</AppText>
                <AppText variant="caption" color="secondary">{limit.label}</AppText>
              </Card>
            ))}
        </View>
      ) : null}
      <AppText variant="caption" color="secondary">{DEMO_MODE ? DEMO_PRICE_NOTE : API_PRICE_NOTE}</AppText>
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
              {honestPlanBenefits(plan.benefits, plan.id).map((b) => <AppText key={b} color={plan.recommended ? '#FFFFFF' : 'secondary'}>✓ {b}</AppText>)}
              <AppText variant="caption" color={plan.recommended ? '#EDE9FF' : 'tertiary'}>
                {plan.interval === 'free' ? 'No card required.'
                  : DEMO_MODE
                    ? 'Preview only — no payment is taken.'
                    : 'Checkout is not available yet, so there is nothing to cancel.'}
              </AppText>
              {!current ? (
                <Button variant={plan.recommended ? 'white' : 'primary'}
                  title={plan.id === 'free' ? 'Switch to Free' : DEMO_MODE ? `Choose ${plan.name}` : `${plan.name} — checkout not available yet`}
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
                <View style={{ flex: 1.05 }}><AppText variant="bodyMedium">Feature</AppText></View>
                {(plans.data ?? []).map((p) => (
                  <View key={p.id} style={{ flex: 1 }}>
                    <AppText variant="bodyMedium" color={state.subscription.planId === p.id ? 'primary' : undefined}>
                      {p.name.replace('Pro ', 'Pro\n')}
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
            {(plans.data ?? []).filter((p) => p.id !== 'free' && p.id !== state.subscription.planId).map((p) => (
              <Button key={p.id} title={DEMO_MODE ? `Choose ${p.name} — ${p.priceLabel}/${p.interval}` : `${p.name} — ${p.priceLabel}/${p.interval} · checkout not available yet`}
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
  const planState = checkoutPlanState({ loading: plans.loading, planFound: Boolean(plan) });
  // PF13: #/Checkout?planId=free rendered "$0.00 / free" + "Every
  // month" nonsense. Free is not purchasable; say so plainly.
  if (plan && plan.interval === 'free') {
    return (
      <Page footer={<Button title="Back to plans" onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title="Checkout" onBack={nav.goBack} />
        <Banner tone="info" icon="checkmark-circle-outline" title="Free needs no checkout"
          body="The Free plan is already available without payment. Premium plans are listed on the plans screen — checkout for them is not available yet." />
      </Page>
    );
  }
  if (planState.kind === 'loading') return <Page><ScreenHeader title="Checkout" onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  if (!plan) {
    // QA29 R6: retrying an unknown plan id can never succeed.
    return (
      <Page footer={<Button title="Back to plans" onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title="Checkout" onBack={nav.goBack} />
        <Banner tone="warning" icon="alert-circle-outline" title="That plan does not exist"
          body={`No plan called “${planId}” is available. Choose a current plan instead — nothing was charged.`} />
      </Page>
    );
  }
  const tax = 0; // QA32 R3: preview total = listed price, no invented tax.
  const money = (minor: number) => formatPlanMoney(plan.currency, minor);
  return (
    <Page footer={(
      <View style={{ gap: 8 }}>
        {DEMO_MODE ? (
          <ChoiceRow title="I confirm this checkout" subtitle="No payment is taken in this preview."
            multi selected={confirmed} onPress={() => setConfirmed((v) => !v)} />
        ) : null}
        <Button title={!DEMO_MODE ? 'Checkout not available yet'
            : confirmed ? `Confirm — ${money(plan.amountMinor + tax)} total` : 'Tick “I confirm” above to continue'}
          disabled={!DEMO_MODE || !confirmed}
          onPress={() => nav.replace({
            name: 'PaymentProcessing', planId,
            outcome: method === 'fail' ? 'failed' : 'success',
          })} />
      </View>
    )}>
      <ScreenHeader title="Checkout confirmation" subtitle="Review everything before confirming." onBack={nav.goBack} eyebrow="ALMOST THERE" />
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={`${plan.name} · ${plan.priceLabel} / ${plan.interval}`}
        subtitle={DEMO_MODE
          ? `${plan.tagline}. Total in this preview ${money(plan.amountMinor + tax)} — no tax is added here; any store tax would be shown by the store at a real checkout.`
          : plan.tagline} />
      {DEMO_MODE ? (
        <Banner tone="info" icon="shield-checkmark-outline" title="Preview checkout"
          body="No card is charged and no store purchase happens here." />
      ) : (
        <Banner tone="warning" icon="shield-checkmark-outline" title="Checkout not available yet"
          body="No payment can be taken here yet, and your plan will not change on this screen." />
      )}
      <Card>
        <ListRow icon="ribbon-outline" title={plan.name} subtitle={plan.tagline} value={plan.priceLabel} />
        <ListRow icon="calendar-outline" title="Billing interval"
          subtitle={plan.interval === 'year' ? 'Every 12 months' : 'Every month'} value={plan.interval} />
        {DEMO_MODE ? (
          <>
            <ListRow icon="cash-outline" title="Total in this preview" value={money(plan.amountMinor + tax)} />
          </>
        ) : (
          <ListRow icon="cash-outline" title="Price" value={plan.priceLabel} />
        )}
        <AppText variant="caption" color="tertiary">
          {DEMO_MODE
            ? `${plan.priceLabel} is the full preview total — no invented tax. No renewal happens in this preview.`
            : `Listed price ${plan.priceLabel}/${plan.interval}. No charge can be made until checkout exists.`}
        </AppText>
      </Card>
      {DEMO_MODE ? (
        <>
          <SectionHeader title="Payment method" />
          <ChoiceRow title="Card" subtitle="No card details are collected here."
            icon="card-outline" selected={method === 'card'} onPress={() => setMethod('card')} />
          <ChoiceRow title="App store billing" subtitle="Apple/Google in-app purchase."
            icon="storefront-outline" selected={method === 'store'} onPress={() => setMethod('store')} />
          <ChoiceRow title="Preview a failed payment" subtitle="See the failure and retry state."
            icon="alert-circle-outline" selected={method === 'fail'} onPress={() => setMethod('fail')} />
        </>
      ) : (
        <Card>
          <AppText variant="h4">How Premium works today</AppText>
          <AppText color="secondary">
            There is no checkout yet, so nothing can be charged here. If the operator
            grants you Premium, it appears on your account automatically and you can
            cancel it from Subscription management.
          </AppText>
        </Card>
      )}
      <Button title={DEMO_MODE ? 'Cancel checkout' : 'Back to plans'} variant="tertiary"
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
          <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>Processing…</AppText>
          <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
            Confirming your plan. Please keep the app open —
            success is only shown after confirmation.
          </AppText>
          <View style={{ alignSelf: 'stretch' }}><ProgressBar value={55} label="Payment processing" onDark /></View>
          <View style={{ alignSelf: 'stretch', gap: 8 }}>
            {['Checking payment method', 'Confirming your plan', 'Unlocking Pro features'].map((step, i) => (
              <View key={step} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <AppText color={i === 0 ? '#6EE7B7' : '#C9C2E8'}>{i === 0 ? '✓' : '○'}</AppText>
                <AppText color={i === 0 ? '#FFFFFF' : '#C9C2E8'}>{step}</AppText>
              </View>
            ))}
          </View>
          <AppText variant="caption" color="#AEA6D8" style={{ textAlign: 'center' }}>If this takes long, you can safely retry — you will not be charged twice.</AppText>
        </Card>
      </Page>
    );
  }
  if (outcome === 'success' && !DEMO_MODE) {
    return (
      <Page footer={<Button title="Back to plans" onPress={() => nav.replace({ name: 'PlanOverview' })} />}>
        <ScreenHeader title="Checkout unavailable" onBack={() => nav.replace({ name: 'PlanOverview' })} eyebrow="NO CHARGE MADE" />
        <Banner tone="warning" icon="alert-circle-outline" title="No purchase was made"
          body="Checkout is not connected yet, so nothing was charged and your plan did not change." />
      </Page>
    );
  }
  if (outcome === 'success') {
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title="Start learning with Premium" onPress={() => nav.resetToTab('learn')} />
          <Button title="View subscription" variant="secondary"
            onPress={() => nav.replace({ name: 'SubscriptionManage' })} />
        </View>
      )}>
        <Confetti />
        <HeroCard variant="compact" illustration="celebrate" bubble="Welcome to Premium!" minHeight={140}
          title={`${plan?.name ?? 'Premium'} is active`}
          subtitle="Full voice sessions, Premium tutor modes, and 300 tutor minutes are unlocked. No payment was taken in this preview." />
        <Card>
          <AppText variant="h4">What just unlocked</AppText>
          <ListRow icon="book-outline" title="Starter A1 course" subtitle="The same 6 lessons, with Pro practice around them" />
          <ListRow icon="mic-outline" title="Full voice sessions" subtitle="300 tutor minutes this period" />
          <ListRow icon="stats-chart-outline" title="Deep progress insights" subtitle="Skill trends and detailed reports" />
        </Card>
        <Banner tone="success" icon="receipt-outline" title="Receipt saved"
          body="Find it any time under Subscription → Invoices and receipts. Cancel whenever — Premium stays until period end." />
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
        <Banner tone="danger" icon="card-outline" title="Your card was declined"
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
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          {state.subscription.planId === 'free'
            ? 'Keep practising on Free — Leri is still in your corner.'
            : 'Your current plan is unchanged — Leri is still in your corner.'}
        </AppText>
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
      <ScreenHeader title="Subscription" subtitle="Plan, renewal, receipts, and controls." onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="celebrate" minHeight={120}
        title={plan?.name ?? sub.planId}
        subtitle={sub.status === 'active'
          ? `Active${sub.renewalDate ? ` · access until ${formatDate(sub.renewalDate)}` : ''}`
          : sub.status === 'cancelled'
            ? `Cancelled · Premium until ${formatDate((sub.accessUntil ?? sub.renewalDate ?? '').slice(0, 10)) || 'period end'}`
            : 'Free plan · no renewal'}>
        <AppText variant="caption" color="secondary">Billing source: {sub.billingSource}</AppText>
      </HeroCard>
      <Card>
        <ListRow icon="pie-chart-outline" title="Usage and quota" subtitle="Voice minutes and daily text limits"
          onPress={() => nav.navigate({ name: 'UsageQuota' })} />
{DEMO_MODE ? (
          <>
            <ListRow icon="swap-horizontal-outline" title="Change plan" subtitle="Upgrade or downgrade"
              onPress={() => nav.navigate({ name: 'PlanOverview' })} />
            <ListRow icon="refresh-outline" title="Restore purchase" subtitle="Check for an existing purchase"
              onPress={() => {
                const restored = actions.restorePurchase();
                if (DEMO_MODE) {
                  actions.showToast(restored ? 'Purchase found and restored.' : 'No previous purchase found.', restored ? 'success' : 'info');
                }
              }} />
          </>
        ) : (
          // QA29 S3 + PF13: no checkout/IAP in API mode for ANY plan
          // (manual grant included) — no change/restore menus that
          // cannot do anything; one honest row to the plans list.
          <ListRow icon="ribbon-outline" title="See all plans"
            subtitle="Checkout is not available yet; nothing to restore"
            onPress={() => nav.navigate({ name: 'PlanOverview' })} />
        )}
        {sub.planId !== 'free' && sub.status === 'active' ? (
          <ListRow icon="close-circle-outline" title="Cancel subscription" subtitle="Keep Premium until period end" danger
            onPress={() => nav.navigate({ name: 'Cancellation' })} />
        ) : null}
        {sub.status === 'cancelled' ? (
          <ListRow icon="refresh-circle-outline" title="Keep Premium (undo cancellation)"
            subtitle="Your access continues without interruption"
            onPress={() => {
              void actions.uncancelSubscription()
                .then(() => actions.showToast('Cancellation undone. Premium continues.'))
                .catch((e) => actions.showToast(e instanceof Error ? e.message : 'Could not undo cancellation.', 'error'));
            }} />
        ) : null}
        <ListRow icon="help-circle-outline" title="Billing support" onPress={() => nav.navigate({ name: 'HelpSupport' })} />
      </Card>
      <SectionHeader title="Invoices and receipts" />
      {sub.invoices.length === 0 ? (
        <Card><AppText color="secondary">No invoices yet. Receipts appear here after checkout.</AppText></Card>
      ) : sub.invoices.map((invoice) => (
        <Card key={invoice.id}>
          <ListRow icon="receipt-outline" title={invoice.amountLabel}
            subtitle={`${formatDate(invoice.date)} · ${invoice.status}`} value="Preview" />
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
          <Button title="Keep Premium (undo cancellation)" onPress={() => {
            void actions.uncancelSubscription()
              .then(() => { actions.showToast('Cancellation undone. Premium continues.'); nav.replace({ name: 'SubscriptionManage' }); })
              .catch((e) => actions.showToast(e instanceof Error ? e.message : 'Could not undo cancellation.', 'error'));
          }} />
          <Button title="Back to subscription" variant="secondary"
            onPress={() => nav.replace({ name: 'SubscriptionManage' })} />
        </View>
      )}>
        <ScreenHeader title="Subscription cancelled" onBack={nav.goBack} />
        <Banner tone="info" title="Cancellation already confirmed"
          body={`Premium stays active until ${until ? formatDate(until) : 'the period end'}, then you move to Free. Your progress and saved words are kept. You can undo this any time before access ends.`} />
      </Page>
    );
  }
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
          body={`Premium stays active until ${accessUntil ? formatDate(accessUntil.slice(0, 10)) : sub.renewalDate ? formatDate(sub.renewalDate) : 'the period end'}, then you move to Free. Your progress and saved words are kept.${manageUrl ? ` Manage it in your store: ${manageUrl}` : ''}`} />
      </Page>
    );
  }
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title="Keep Premium" onPress={() => nav.goBack()} />
        <Button title="Cancel subscription" variant="destructiveGhost" size="medium" onPress={() => setConfirm(true)} />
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
        <AppText color="secondary">• Premium continues until {sub.renewalDate ? formatDate(sub.renewalDate) : 'the end of this period'}.</AppText>
        <AppText color="secondary">• After that: core courses and Free-plan limits apply.</AppText>
        <AppText color="secondary">• Progress, streak, saved words, and history are kept.</AppText>
        <AppText color="secondary">• You can undo this cancellation any time before access ends.</AppText>
        {!DEMO_MODE ? (
          <AppText color="secondary">• This cancels your LERIVO grant. There is no store subscription to cancel while checkout does not exist.</AppText>
        ) : null}
      </Card>
      {cancelError ? <Banner tone="danger" title="Cancellation failed" body={cancelError} /> : null}
      <Field label="Reason (optional)" value={reason} onChangeText={setReason} multiline
        placeholder="What could we improve?" hint="Used only to improve the product." />
      <Dialog visible={confirm} title="Confirm cancellation?"
        body={`Premium remains until ${sub.renewalDate ? formatDate(sub.renewalDate) : 'period end'}.`}
        confirmLabel={cancelling ? 'Cancelling…' : 'Yes, cancel'} cancelLabel="Keep Premium" destructive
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
    {
      label: 'Voice minutes', used: usage.voiceMinutesUsed,
      limit: usage.voiceMinutesLimit, unit: 'minutes of voice session this period',
      unlimited: false,
    },
    {
      label: 'Text messages', used: usage.textMessagesUsedToday ?? usage.tutorMinutesUsed,
      limit: usage.textMessagesLimitPerDay ?? usage.tutorMinutesLimit,
      unit: 'messages today', unlimited: false,
    },
    {
      label: 'Writing feedback', used: usage.writingFeedbackUsedToday ?? 0,
      limit: usage.writingFeedbackLimitPerDay ?? 0,
      unit: 'feedback requests today', unlimited: false,
    },
    {
      label: 'Assessments', used: usage.assessmentsUsed,
      limit: usage.assessmentsLimit, unit: 'completed assessments',
      unlimited: false, assessments: true,
    },
  ];
  return (
    <Page footer={state.subscription.planId === 'free'
      ? <Button title="See Premium plans" onPress={() => nav.navigate({ name: 'PlanOverview' })} />
      : <Button title="Manage subscription" variant="secondary" onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />}>
      <ScreenHeader title="Usage and quota" subtitle={usage.resetDate ? `Voice quota resets ${formatDate(usage.resetDate)}.` : 'Daily limits reset at midnight.'} onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="cloud" minHeight={116}
        title={`${Math.max(0, usage.voiceMinutesLimit - usage.voiceMinutesUsed)} voice minutes left`}
        subtitle="Voice refills on your reset date. Text limits reset daily; lessons never run out." />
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
            <ProgressBar value={view.pct} label={`${row.label} ${row.used} of ${row.limit}`} />
            <AppText color="secondary">{view.body}</AppText>
            {left === 0 ? (
              <AppText variant="caption" color="warning">
                Limit reached. Lessons, reviews, and saved words remain available.
              </AppText>
            ) : null}
          </Card>
        );
      })}
      <Banner tone="info" title="How usage counts"
        body="Voice minutes count live session time this period; text messages and writing feedback have daily limits." />
    </Page>
  );
}
