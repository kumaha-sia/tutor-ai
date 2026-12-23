// A1–A9 Splash & onboarding (design system §8A)
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AppText, Banner, Button, Card, Chip, ChoiceRow, Page, Screen, ScreenHeader,
  StepDots, TutorAvatar, Waveform,
} from '../components/ui';
import { useTheme } from '../theme/ThemeContext';
import { useApp } from '../state/AppContext';
import { onboardingOptions } from '../data/seed';
import { ScreenProps } from './shared';

export function SplashScreen({ nav }: ScreenProps) {
  const { theme } = useTheme();
  const { state } = useApp();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => {
      if (state.offline) { setFailed(true); return; }
      nav.replace(state.onboarding.completed || state.session.signedIn ? { name: 'Home' } : { name: 'Welcome' });
      if (state.session.signedIn) nav.enterApp();
    }, 1400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.offline]);
  return (
    <Screen style={{ alignItems: 'center', justifyContent: 'center', padding: 32, gap: 18 }}>
      <View accessible accessibilityLabel="LERIVO logo"
        style={{ width: 92, height: 92, borderRadius: 26, backgroundColor: theme.colors.deep, alignItems: 'center', justifyContent: 'center' }}>
        <AppText variant="display" color="#FFFFFF">L</AppText>
        <Waveform active={!failed} bars={9} />
      </View>
      <AppText variant="h1">LERIVO</AppText>
      <AppText color="secondary">Your voice. Your growth.</AppText>
      {failed ? (
        <View style={{ gap: 12, alignSelf: 'stretch' }}>
          <Banner tone="warning" icon="cloud-offline-outline" title="Offline startup"
            body="We could not check your session. You can continue with on-device demo data." />
          <Button title="Continue offline" onPress={() => nav.replace({ name: 'Welcome' })} />
        </View>
      ) : <ActivityIndicator color={theme.colors.primary} accessibilityLabel="Loading LERIVO" />}
    </Screen>
  );
}

export function WelcomeScreen({ nav }: ScreenProps) {
  const { theme } = useTheme();
  return (
    <Page footer={(
      <>
        <Button title="Get started" onPress={() => nav.navigate({ name: 'OnboardingGoal' })} />
        <Button title="I already have an account" variant="secondary" onPress={() => nav.navigate({ name: 'SignIn' })} />
      </>
    )}>
      <View style={{ alignItems: 'center', gap: 14, paddingTop: 28 }}>
        <TutorAvatar size={104} />
        <AppText variant="display" style={{ textAlign: 'center' }}>Speak English with confidence.</AppText>
        <AppText variant="bodyLarge" color="secondary" style={{ textAlign: 'center' }}>
          Build real-world English skills with a personal AI learning companion.
        </AppText>
      </View>
      <Card tone="deep">
        <AppText variant="h4" color="#FFFFFF">A smarter way to learn English</AppText>
        <AppText color={theme.colors.secondary}>
          Structured lessons, real conversation practice, and feedback that explains what to improve — in about ten minutes a day.
        </AppText>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip label="CEFR A2–B2" /><Chip label="Voice practice" /><Chip label="Daily goals" />
        </View>
      </Card>
      <Banner tone="info" title="Demo build" body="This build runs fully on-device with sample data. No account or payment is created." />
    </Page>
  );
}

function OnboardingShell({ step, title, subtitle, children, onBack, footer }: React.PropsWithChildren<{
  step: number; title: string; subtitle: string; onBack: () => void; footer: React.ReactNode;
}>) {
  return (
    <Page footer={footer}>
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} />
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
          subtitle={minutes === 10 ? 'Recommended starting point' : minutes >= 20 ? 'Faster progress' : 'Light and easy to keep'}
          icon="time-outline"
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
      subtitle="We will use these in examples and roleplays." onBack={nav.goBack}
      footer={<Button title="Continue" disabled={selected.length === 0}
        onPress={() => nav.navigate({ name: 'OnboardingPlan' })} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {onboardingOptions.interests.map((topic) => (
          <Chip key={topic} label={topic} selected={selected.includes(topic)} onPress={() => toggle(topic)} />
        ))}
      </View>
      <AppText variant="caption" color="tertiary">{selected.length} selected — pick at least one.</AppText>
    </OnboardingShell>
  );
}

export function OnboardingPlanScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const levelByExperience: Record<string, string> = {
    beginner: 'A1', elementary: 'A2', intermediate: 'B1', upper: 'B2', advanced: 'C1', unsure: 'To be placed',
  };
  const goalLabels = onboardingOptions.goals.filter((g) => state.onboarding.goals.includes(g.id)).map((g) => g.label);
  return (
    <OnboardingShell step={4} title="Your learning plan preview"
      subtitle="Provisional — it adapts as you practise." onBack={nav.goBack}
      footer={<Button title="Build my learning plan" onPress={() => nav.navigate({ name: 'OnboardingNotifications' })} />}>
      <Card tone="deep">
        <AppText variant="caption" color="#B9AEFF">ESTIMATED STARTING LEVEL</AppText>
        <AppText variant="metric" color="#FFFFFF">{levelByExperience[state.onboarding.experience] ?? 'B1'}</AppText>
        <AppText color="#E6E2FF">Self-estimate only. The placement test gives a better starting point.</AppText>
      </Card>
      <Card>
        <AppText variant="h4">Daily target</AppText>
        <AppText color="secondary">{state.onboarding.dailyMinutes} minutes a day, focused on speaking first.</AppText>
      </Card>
      <Card>
        <AppText variant="h4">Your goals</AppText>
        {goalLabels.length ? goalLabels.map((g) => <AppText key={g} color="secondary">• {g}</AppText>)
          : <AppText color="secondary">No goal selected yet — go back to choose one.</AppText>}
      </Card>
      <Card>
        <AppText variant="h4">Recommended first lesson</AppText>
        <AppText color="secondary">Introducing yourself with confidence (8 min) — then a short Free Talk with your tutor.</AppText>
        <AppText variant="caption" color="tertiary">Interests: {state.onboarding.interests.join(', ') || 'none selected'}</AppText>
      </Card>
    </OnboardingShell>
  );
}

export function OnboardingNotificationsScreen({ nav }: ScreenProps) {
  const { actions } = useApp();
  const choose = (choice: 'enabled' | 'later') => {
    actions.setOnboarding({ notificationsChoice: choice });
    actions.setNotificationPrefs({ reminders: choice === 'enabled' });
    nav.navigate({ name: 'OnboardingMicrophone' });
  };
  return (
    <OnboardingShell step={5} title="Stay on track with gentle reminders"
      subtitle="One reminder a day at a time you choose. Never marketing without your opt-in." onBack={nav.goBack}
      footer={(
        <>
          <Button title="Enable reminders" onPress={() => choose('enabled')} />
          <Button title="Not now" variant="tertiary" onPress={() => choose('later')} />
        </>
      )}>
      <Card style={{ alignItems: 'center', paddingVertical: 26 }}>
        <Ionicons name="notifications-outline" size={44} color="#7562E8" />
        <AppText variant="h4" style={{ textAlign: 'center' }}>Your daily goal is close</AppText>
        <AppText color="secondary" style={{ textAlign: 'center' }}>6 of 10 minutes done. One short lesson finishes today.</AppText>
      </Card>
      <Banner tone="info" title="Demo note"
        body="This build records your preference only; it does not request the OS notification permission or send push notifications." />
    </OnboardingShell>
  );
}

export function OnboardingMicrophoneScreen({ nav }: ScreenProps) {
  const { actions } = useApp();
  const finish = (choice: 'allowed' | 'text-only') => {
    actions.setOnboarding({ microphoneChoice: choice, completed: true });
    nav.navigate({ name: 'CreateAccount' });
  };
  return (
    <OnboardingShell step={6} title="Practise speaking out loud"
      subtitle="Voice practice uses your microphone only during a session you start, with a visible indicator." onBack={nav.goBack}
      footer={(
        <>
          <Button title="Continue to microphone permission" icon="mic-outline" onPress={() => finish('allowed')} />
          <Button title="Use text-only learning" variant="secondary" onPress={() => finish('text-only')} />
        </>
      )}>
      <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
        <Waveform active />
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          Speaking practice is where confidence grows. You can pause or end a session at any time, and nothing is recorded in the background.
        </AppText>
      </Card>
      <Banner tone="info" title="Demo note"
        body="This build has no audio capture: voice sessions use typed turns with the same feedback flow, clearly labelled in-session." />
    </OnboardingShell>
  );
}
