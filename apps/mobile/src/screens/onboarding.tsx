// A1–A9 Splash & onboarding (design system §8A)
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import {
  AppText, Banner, Button, Card, Chip, ChoiceRow, HeroCard, IconTile, LogoMark,
  Illustration, LeriVoiceHero, Page, Screen, ScreenHeader, SpeechBubble, StepDots, Tagline, Waveform, Wordmark,
} from '../components/ui';
import { useApp, useStrings } from '../state/AppContext';
import { onboardingOptions } from '../data/seed';
import { API_BASE_URL, DEMO_MODE } from '../data/index';
import { BOOT_GATE_TIMEOUT_MS } from '../data/startupGate';
import { ScreenProps } from './shared';
import { firstMissingOnboardingStep, onboardingReminderCopy, REMINDER_TIMES } from '../domain/format';

export function SplashScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [failed, setFailed] = useState(false);
  const [minTimePassed, setMinTimePassed] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setMinTimePassed(true), DEMO_MODE ? 1400 : 700);
    return () => clearTimeout(id);
  }, []);
  // Bootstrap must never spin forever (slow/paused server, hung secure
  // storage): past the limit, show the honest error + retry below.
  useEffect(() => {
    if (DEMO_MODE || failed) return undefined;
    const id = setTimeout(() => {
      if (state.bootStatus === 'loading') setFailed(true);
    }, BOOT_GATE_TIMEOUT_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootAttempt, failed]);
  useEffect(() => {
    if (!minTimePassed) return;
    if (DEMO_MODE) {
      if (state.offline) { setFailed(true); return; }
      nav.replace(state.onboarding.completed || state.session.signedIn ? { name: 'Home' } : { name: 'Welcome' });
      if (state.session.signedIn) nav.enterApp();
      return;
    }
    // API mode: routing waits for the real session check + bootstrap.
    if (state.bootStatus === 'loading') return;
    if (state.bootStatus === 'error') { setFailed(true); return; }
    if (state.bootStatus === 'ready' && state.session.signedIn) { nav.enterApp(); return; }
    nav.replace({ name: 'Welcome' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minTimePassed, state.bootStatus, state.offline]);
  return (
    <Screen dark style={{ flex: 1, alignItems: 'center', justifyContent: 'space-between', padding: 28, paddingVertical: 56, gap: 20 }}>
      <View style={{ alignItems: 'center', gap: 18, marginTop: 24 }}>
        <Illustration variant="welcome" width={300} height={238} radius={36} bubble="Hi!" />
      </View>
      <View style={{ alignItems: 'center', gap: 10 }}>
        <Wordmark size={54} onDark />
        <Tagline size={19} onDark />
      </View>
      <View style={{ alignItems: 'center', gap: 18, paddingBottom: 12 }}>
        <Waveform active={!failed} bars={17} dark />
      {failed ? (
        <View style={{ gap: 12, alignSelf: 'stretch' }}>
          <Banner tone="warning" icon="cloud-offline-outline" title="Offline startup"
            body={DEMO_MODE
              ? 'We could not check your session. You can continue offline.'
              : (state.bootError ?? 'We could not reach the LERIVO server to check your session. No sample data is shown instead.')} />
          {DEMO_MODE ? (
            <Button title="Continue offline" onPress={() => nav.replace({ name: 'Welcome' })} />
          ) : (
            <>
              <Button title="Try again" onPress={() => { setFailed(false); setBootAttempt((n) => n + 1); void actions.retryBootstrap(); }} />
              <Button title="Continue to sign in" variant="secondary" onPress={() => nav.replace({ name: 'Welcome' })} />
            </>
          )}
        </View>
      ) : <ActivityIndicator color="#FFB59E" accessibilityLabel="Loading LERIVO" />}
      </View>
    </Screen>
  );
}

export function WelcomeScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  return (
    <Page footer={(
      <>
        <Button title={t('getStarted')} onPress={() => nav.navigate({ name: 'OnboardingGoal' })} />
        <Button title={t('haveAccount')} variant="secondary" onPress={() => nav.navigate({ name: 'SignIn' })} />
      </>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <LogoMark size={46} wordmark />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="EN" selected={state.accessibility.appLanguage === 'en'}
            onPress={() => actions.setAccessibility({ appLanguage: 'en' })} />
          <Chip label="ID" selected={state.accessibility.appLanguage === 'id'}
            onPress={() => actions.setAccessibility({ appLanguage: 'id' })} />
        </View>
      </View>
      {state.onboardingRestored && !state.session.signedIn && (state.onboarding.goals.length > 0 || state.onboarding.experience || state.onboarding.interests.length > 0) ? (
        <Banner tone="info" icon="refresh-outline" title="Your onboarding answers were restored"
          body="We kept your choices from before the refresh on this device. Continue where you left off, or start over."
          actionLabel="Start over" onAction={() => actions.clearOnboardingDraft()} />
      ) : null}
      {state.sessionNotice ? (
        <Banner tone="warning" icon="time-outline" title="Session ended"
          body={state.sessionNotice}
          actionLabel="Sign in again"
          onAction={() => { actions.clearSessionNotice(); nav.navigate({ name: 'SignIn' }); }} />
      ) : null}
      <View style={{ position: 'relative' }}>
        <Illustration variant="welcome" height={228} radius={36} style={{ width: '100%' }} />
      </View>
      <View style={{ gap: 6 }}>
        <AppText variant="label" color="coral">{t('welcomeEyebrow')}</AppText>
        <AppText variant="display">{t('welcomeTitle')}</AppText>
        <AppText variant="bodyLarge" color="secondary">
          {t('welcomeBody')}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label="CEFR path" icon="map-outline" /><Chip label="Voice practice" icon="mic-outline" /><Chip label="Daily goals" icon="flag-outline" />
      </View>
      <SpeechBubble text="“I would like a coffee with oat milk, please.” — you, in week one." />
      <Card>
        <AppText variant="h4">A smarter way to learn English</AppText>
        <AppText color="secondary">
          Structured lessons, real conversation practice, and feedback that explains what to improve — in about ten minutes a day.
        </AppText>
        <Waveform active bars={24} />
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {([
          ['pulse', 'AI Voice Feedback', 'Real-time correction'],
          ['heart', 'Built for Confidence', 'Gentle & motivating'],
          ['stats-chart', 'Visible Growth', 'CEFR-aligned path'],
        ] as const).map(([icon, title, sub]) => (
          <Card key={title} tone="soft" style={{ flex: 1, padding: 14, gap: 7 }}>
            <IconTile icon={icon} size={42} toneKey={title} />
            <AppText variant="bodyMedium" style={{ fontWeight: '800' }}>{title}</AppText>
            <AppText variant="caption" color="secondary">{sub}</AppText>
          </Card>
        ))}
      </View>
      {DEMO_MODE ? (
        <Banner tone="info" title="Preview" body="Explore with sample data — no account or payment is created." />
      ) : API_BASE_URL ? (
        <Banner tone="info" title="Your account, synced" body="Create an account and your plan, progress, and tutor history stay in sync on every device." />
      ) : (
        <Banner tone="warning" icon="alert-circle-outline" title="API not configured"
          body="Sign-in and lessons cannot load right now. Please try again later." />
      )}
    </Page>
  );
}

function OnboardingShell({ step, title, subtitle, children, onBack, footer }: React.PropsWithChildren<{
  step: number; title: string; subtitle: string; onBack: () => void; footer: React.ReactNode;
}>) {
  return (
    <Page footer={footer}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <LogoMark size={38} />
        <Illustration variant={(['cloud','reading','coffee','travel','celebrate','cloud','coffee'] as const)[step] ?? 'cloud'} width={88} height={64} radius={20} />
      </View>
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} eyebrow={`STEP ${step + 1} OF 7`} />
      <StepDots total={7} current={step} />
      {children}
    </Page>
  );
}

export function OnboardingGoalScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const selected = state.onboarding.goals;
  const toggle = (id: string) => actions.setOnboarding({
    goals: selected.includes(id) ? selected.filter((g) => g !== id) : [...selected, id],
  });
  return (
    <OnboardingShell step={0} title="What would you like to achieve?"
      subtitle="Choose one or more. You can change this later." onBack={nav.goBack}
      footer={<Button title="Continue" disabled={selected.length === 0}
        onPress={() => nav.navigate({ name: 'OnboardingExperience' })} />}>
      {onboardingOptions.goals.map((goal) => (
        <ChoiceRow key={goal.id} title={goal.label} icon={goal.icon as never} multi
          selected={selected.includes(goal.id)} onPress={() => toggle(goal.id)} />
      ))}
      {selected.length === 0 ? <AppText variant="caption" color="tertiary">Select at least one goal to continue.</AppText> : null}
    </OnboardingShell>
  );
}

export function OnboardingExperienceScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  return (
    <OnboardingShell step={1} title="How would you describe your English today?"
      subtitle="This is a self-estimate, not a verified CEFR result." onBack={nav.goBack}
      footer={<Button title="Continue" disabled={!state.onboarding.experience}
        onPress={() => nav.navigate({ name: 'OnboardingDaily' })} />}>
      {onboardingOptions.experience.map((opt) => (
        <ChoiceRow key={opt.id} title={opt.label} subtitle={opt.detail}
          icon={opt.id === 'beginner' ? 'sparkles-outline' : opt.id === 'elementary' ? 'leaf-outline' : opt.id === 'intermediate' ? 'chatbubbles-outline' : opt.id === 'upper' ? 'flame-outline' : opt.id === 'advanced' ? 'trophy-outline' : 'compass-outline'}
          selected={state.onboarding.experience === opt.id}
          onPress={() => actions.setOnboarding({ experience: opt.id })} />
      ))}
    </OnboardingShell>
  );
}

export function OnboardingDailyScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  return (
    <OnboardingShell step={2} title="How much time each day?"
      subtitle="Small daily practice beats occasional marathons. Flexible — change it any time." onBack={nav.goBack}
      footer={<Button title="Continue" onPress={() => nav.navigate({ name: 'OnboardingInterests' })} />}>
      {onboardingOptions.dailyMinutes.map((minutes) => (
        <ChoiceRow key={minutes} title={`${minutes} minutes a day`}
          subtitle={minutes === 10 ? 'Recommended starting point' : minutes === 5 ? 'A tiny daily win' : minutes === 15 ? 'Steady, sustainable pace' : minutes === 20 ? 'Faster progress' : 'Deep practice days'}
          icon={minutes <= 10 ? 'cafe-outline' : minutes <= 15 ? 'walk-outline' : minutes <= 20 ? 'flame-outline' : 'rocket-outline'}
          selected={state.onboarding.dailyMinutes === minutes}
          onPress={() => actions.setOnboarding({ dailyMinutes: minutes })} />
      ))}
    </OnboardingShell>
  );
}

export function OnboardingInterestsScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const selected = state.onboarding.interests;
  const toggle = (topic: string) => actions.setOnboarding({
    interests: selected.includes(topic) ? selected.filter((t) => t !== topic) : [...selected, topic],
  });
  return (
    <OnboardingShell step={3} title="What topics interest you?"
      subtitle="Saved with your plan — they rank course recommendations in the catalog. Change them any time." onBack={nav.goBack}
      footer={<Button title="Continue" disabled={selected.length === 0}
        onPress={() => nav.navigate({ name: 'OnboardingPlan' })} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {onboardingOptions.interests.map((topic) => (
          <Chip key={topic} label={topic} selected={selected.includes(topic)} onPress={() => toggle(topic)} />
        ))}
      </View>
      <Card tone="peach">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="cloud" width={88} height={72} radius={18} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="h4">A taste of your dialogues</AppText>
            <AppText variant="caption" color="secondary">{selected.length} selected — change them any time in Learning preferences.</AppText>
          </View>
        </View>
        <SpeechBubble text={selected.length
          ? `“Courses about ${selected[0].toLowerCase()} will rank higher in your catalog.”`
          : '“Pick topics and matching courses will rank higher in your catalog.”'} />
      </Card>
    </OnboardingShell>
  );
}

export function OnboardingPlanScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const missing = firstMissingOnboardingStep(state.onboarding);
  const levelByExperience: Record<string, string> = {
    beginner: 'A1', elementary: 'A2', intermediate: 'B1', upper: 'B2', advanced: 'C1', unsure: 'To be placed',
  };
  const goalLabels = onboardingOptions.goals.filter((g) => state.onboarding.goals.includes(g.id)).map((g) => g.label);
  return (
    <OnboardingShell step={4} title="Your learning plan preview"
      subtitle="Provisional — it adapts as you practise." onBack={nav.goBack}
      footer={<Button title={missing ? 'Finish your answers first' : 'Build my learning plan'}
        onPress={() => nav.navigate({ name: missing ?? 'OnboardingNotifications' })} />}>
      <HeroCard variant="compact" illustration="celebrate" minHeight={132}
        title={levelByExperience[state.onboarding.experience] ?? 'To be placed'}
        subtitle="Provisional self-estimate only — not a verified level. The placement test gives a better starting point." />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card tone="soft" style={{ flex: 1, padding: 16, gap: 8 }}>
          <IconTile icon="time-outline" size={44} toneKey="daily" />
          <AppText variant="metric" style={{ fontSize: 26, lineHeight: 30 }}>{state.onboarding.dailyMinutes} min</AppText>
          <AppText variant="caption" color="secondary">a day, speaking first</AppText>
        </Card>
        <Card tone="peach" style={{ flex: 1, padding: 16, gap: 8 }}>
          <IconTile icon="flag-outline" size={44} toneKey="goals" />
          <AppText variant="metric" style={{ fontSize: 26, lineHeight: 30 }}>{goalLabels.length || '—'}</AppText>
          <AppText variant="caption" color="secondary">{goalLabels.length === 1 ? 'goal in focus' : 'goals in focus'}</AppText>
        </Card>
      </View>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile icon="heart-outline" size={46} toneKey="your-goals" />
          <AppText variant="h4">Your goals</AppText>
        </View>
        {goalLabels.length ? goalLabels.map((g) => (
          <View key={g} style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
            <IconTile icon="checkmark" size={26} toneKey={g} />
            <AppText color="secondary" style={{ flex: 1 }}>{g}</AppText>
          </View>
        )) : <AppText color="secondary">No goal selected yet — go back to choose one.</AppText>}
      </Card>
      <Card tone="soft">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Illustration variant="reading" width={104} height={92} radius={18} />
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="label" color="coral">FIRST STEPS</AppText>
            <AppText variant="h4">Start with your first lesson</AppText>
            <AppText variant="caption" color="secondary">After creating your account, Home points you to the lesson for your level. Voice practice is there when you want it.</AppText>
          </View>
        </View>
        <AppText variant="caption" color="tertiary">Interests: {state.onboarding.interests.join(', ') || 'none selected'}</AppText>
      </Card>
      <Banner tone="info" icon="shield-checkmark-outline" title="Ages 16+"
        body="LERIVO accounts are for ages 16 and over. You will confirm your date of birth when you create your account." />
    </OnboardingShell>
  );
}

export function OnboardingNotificationsScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const choose = (choice: 'enabled' | 'later') => {
    actions.setOnboarding({ notificationsChoice: choice });
    actions.setNotificationPrefs({ reminders: choice === 'enabled' });
    nav.navigate({ name: 'OnboardingMicrophone' });
  };
  return (
    <OnboardingShell step={5} title="Stay on track with gentle reminders"
      subtitle="One reminder a day at a time you choose. Never marketing without your opt-in." onBack={nav.goBack}
      footer={(
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Not now" variant="secondary" style={{ flex: 1 }} onPress={() => choose('later')} />
          <Button title="Enable reminders" style={{ flex: 1.4 }} onPress={() => choose('enabled')} />
        </View>
      )}>
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={onboardingReminderCopy(state.onboarding.dailyMinutes).title}
        subtitle={onboardingReminderCopy(state.onboarding.dailyMinutes).body} />
      <Card>
        <AppText variant="h4">Remind me at</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {REMINDER_TIMES.map((time) => (
            <Chip key={time} label={time} selected={state.notificationPrefs.reminderTime === time}
              onPress={() => actions.setNotificationPrefs({ reminderTime: time })} />
          ))}
        </View>
        <AppText variant="caption" color="secondary">
          One gentle nudge a day at {state.notificationPrefs.reminderTime} — never marketing without your opt-in.
        </AppText>
      </Card>
      <Banner tone="info" title="Please note"
        body="This records your preference only; it does not request the OS notification permission or send push notifications yet." />
    </OnboardingShell>
  );
}

export function OnboardingMicrophoneScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const finish = (choice: 'allowed' | 'text-only') => {
    // PF02: deep-linking here must not complete an empty onboarding.
    const missing = firstMissingOnboardingStep(state.onboarding);
    if (missing) { nav.navigate({ name: missing }); return; }
    actions.setOnboarding({ microphoneChoice: choice, completed: true });
    nav.navigate({ name: 'CreateAccount' });
  };
  return (
    <OnboardingShell step={6} title="Practise speaking out loud"
      subtitle="Voice practice uses your microphone only during a session you start, with a visible indicator." onBack={nav.goBack}
      footer={(
        <>
          <Button title="Continue with voice practice" icon="mic-outline" onPress={() => finish('allowed')} />
          <Button title="Use text-only learning" variant="secondary" onPress={() => finish('text-only')} />
        </>
      )}>
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 18 }}>
        <LeriVoiceHero size={170} active variant="celebrate" />
        <Waveform active dark />
        <AppText color="#EDE9FF" style={{ textAlign: 'center' }}>
          Speaking practice is where confidence grows. You can pause or end a session at any time, and nothing is recorded in the background.
        </AppText>
      </Card>
      <Banner tone="info" title="Please note"
        body={DEMO_MODE
          ? 'Voice sessions here use typed turns with the same feedback flow.'
          : 'Voice sessions are live with Leri; your microphone is only used during a session you start, after you agree to recording consent. Choosing text-only keeps voice behind a reminder you can change in AI Tutor.'} />
    </OnboardingShell>
  );
}
