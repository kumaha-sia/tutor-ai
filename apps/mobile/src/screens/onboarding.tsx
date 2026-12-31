// A1–A9 Splash & onboarding (design system §8A)
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, useWindowDimensions, View } from 'react-native';
import {
  AppText, Banner, Button, Card, Chip, ChoiceRow, HeroCard, IconTile, LogoMark,
  Illustration, LeriVoiceHero, Page, Screen, ScreenHeader, SpeechBubble, StepDots, Tagline, Waveform, Wordmark,
} from '../components/ui';
import { useApp, useAsync, useStrings } from '../state/AppContext';
import { onboardingOptions } from '../data/seed';
import { API_BASE_URL, DEMO_MODE, repository } from '../data/index';
import { BOOT_GATE_TIMEOUT_MS } from '../data/startupGate';
import { ScreenProps } from './shared';
import { firstMissingOnboardingStep, onboardingReminderCopy, REMINDER_TIMES, trialBannerBodyWithPrice } from '../domain/format';
import { t, tPhrase } from '../i18n/strings';
import { trackAnalyticsEvent } from '../data/analytics';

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
          <Banner tone="warning" icon="cloud-offline-outline" title={t('offlineStartup')}
            body={DEMO_MODE
              ? t('weCouldNotCheckYourSessionYou')
              : (state.bootError ?? t('weCouldNotReachTheLERIVOServer'))} />
          {DEMO_MODE ? (
            <Button title={t('continueOffline')} onPress={() => nav.replace({ name: 'Welcome' })} />
          ) : (
            <>
              <Button title={t('tryAgain')} onPress={() => { setFailed(false); setBootAttempt((n) => n + 1); void actions.retryBootstrap(); }} />
              <Button title={t('continueToSignIn')} variant="secondary" onPress={() => nav.replace({ name: 'Welcome' })} />
            </>
          )}
        </View>
      ) : <ActivityIndicator color="#FFB59E" accessibilityLabel={t('loadingLERIVO')} />}
      </View>
    </Screen>
  );
}

export function WelcomeScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  // Harga Premium bulanan sesudah trial dari data plan (doc 83);
  // belum termuat/gagal -> banner tanpa kalimat harga, bukan hardcode.
  const plans = useAsync(() => repository.listPlans(), []);
  const { width } = useWindowDimensions();
  // Desktop web (audit 69 M7): the brand panel beside this column
  // already shows logo, Leri and the same headline — repeating them
  // here duplicated the screen and pushed the CTA down.
  const desktopPanel = Platform.OS === 'web' && width >= 900;
  return (
    <Page footer={(
      <>
        <Button title={t('getStarted')} onPress={() => nav.navigate({ name: 'OnboardingGoal' })} />
        <Button title={t('haveAccount')} variant="secondary" onPress={() => nav.navigate({ name: 'SignIn' })} />
      </>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: desktopPanel ? 'flex-end' : 'space-between' }}>
        {desktopPanel ? null : <LogoMark size={46} wordmark />}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label={t('eN')} selected={state.accessibility.appLanguage === 'en'}
            onPress={() => actions.setAccessibility({ appLanguage: 'en' })} />
          <Chip label="ID" selected={state.accessibility.appLanguage === 'id'}
            onPress={() => actions.setAccessibility({ appLanguage: 'id' })} />
        </View>
      </View>
      {state.onboardingRestored && !state.session.signedIn && (state.onboarding.goals.length > 0 || state.onboarding.experience || state.onboarding.interests.length > 0) ? (
        <Banner tone="info" icon="refresh-outline" title={t('yourOnboardingAnswersWereRestored')}
          body={t('weKeptYourChoicesFromBeforeThe')}
          actionLabel={t('startOver')} onAction={() => actions.clearOnboardingDraft()} />
      ) : null}
      {state.sessionNotice ? (
        <Banner tone="warning" icon="time-outline" title={t('sessionEnded')}
          body={state.sessionNotice}
          actionLabel={t('signInAgain')}
          onAction={() => { actions.clearSessionNotice(); nav.navigate({ name: 'SignIn' }); }} />
      ) : null}
      {desktopPanel ? null : (
        <View style={{ position: 'relative' }}>
          <Illustration variant="welcome" height={228} radius={36} style={{ width: '100%' }} />
        </View>
      )}
      <View style={{ gap: 6 }}>
        <AppText variant="label" color="coral">{t('welcomeEyebrow')}</AppText>
        {desktopPanel ? null : (
          <AppText variant="display" accessibilityRole="header">{t('welcomeTitle')}</AppText>
        )}
        <AppText variant="bodyLarge" color="secondary">
          {t('welcomeBody')}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label={t('cEFRPath')} icon="map-outline" /><Chip label={t('voicePractice')} icon="mic-outline" /><Chip label={t('dailyGoals')} icon="flag-outline" />
      </View>
      <Banner tone="success" icon="ribbon-outline" title={t('welcomeTrialTitle')}
        body={trialBannerBodyWithPrice(t('welcomeTrialBody'), plans.data)} />
      <SpeechBubble text="“I would like a coffee with oat milk, please.” — you, in week one." />
      <Card>
        <AppText variant="h4">{t('aSmarterWayToLearnEnglish')}</AppText>
        <AppText color="secondary">
          {t('structuredLessonsRealConversationPracticeAndFeedback')} </AppText>
        <Waveform active bars={24} />
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {([
          ['pulse', t('aIVoiceFeedback'), 'Real-time correction'],
          ['heart', t('builtForConfidence'), 'Gentle & motivating'],
          ['stats-chart', 'Visible Growth', 'CEFR-aligned path'],
        ] as const).map(([icon, title, sub]) => (
          <Card key={title} tone="soft" style={{ flex: 1, padding: 14, gap: 7 }}>
            <IconTile icon={icon} size={42} toneKey={title} />
            <AppText variant="bodyMedium" style={{ fontWeight: '800' }}>{tPhrase(title)}</AppText>
            <AppText variant="caption" color="secondary">{tPhrase(sub)}</AppText>
          </Card>
        ))}
      </View>
      {DEMO_MODE ? (
        <Banner tone="info" title={t('preview')} body={t('exploreWithSampleDataNoAccountOr')} />
      ) : API_BASE_URL ? (
        <Banner tone="info" title={t('yourAccountSynced')} body={t('createAnAccountAndYourPlanProgress')} />
      ) : (
        <Banner tone="warning" icon="alert-circle-outline" title={t('aPINotConfigured')}
          body={t('signInAndLessonsCannotLoadRight')} />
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
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} eyebrow={t('sTEPOF7', { v0: step + 1 })} />
      <StepDots total={7} current={step} />
      {children}
    </Page>
  );
}

export function OnboardingGoalScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  useEffect(() => {
    trackAnalyticsEvent('onboarding_started', { source: 'onboarding' });
  }, []);
  const selected = state.onboarding.goals;
  const toggle = (id: string) => actions.setOnboarding({
    goals: selected.includes(id) ? selected.filter((g) => g !== id) : [...selected, id],
  });
  return (
    <OnboardingShell step={0} title={t('whatWouldYouLikeToAchieve')}
      subtitle={t('chooseOneOrMoreYouCanChange')} onBack={nav.goBack}
      footer={<Button title={t('continue')} disabled={selected.length === 0}
        onPress={() => nav.navigate({ name: 'OnboardingExperience' })} />}>
      {onboardingOptions.goals.map((goal) => (
        <ChoiceRow key={goal.id} title={tPhrase(goal.label)} icon={goal.icon as never} multi
          selected={selected.includes(goal.id)} onPress={() => toggle(goal.id)} />
      ))}
      {selected.length === 0 ? <AppText variant="caption" color="tertiary">{t('selectAtLeastOneGoalToContinue')}</AppText> : null}
    </OnboardingShell>
  );
}

export function OnboardingExperienceScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  return (
    <OnboardingShell step={1} title={t('howWouldYouDescribeYourEnglishToday')}
      subtitle={t('thisIsASelfEstimateNotA')} onBack={nav.goBack}
      footer={<Button title={t('continue')} disabled={!state.onboarding.experience}
        onPress={() => nav.navigate({ name: 'OnboardingDaily' })} />}>
      {onboardingOptions.experience.map((opt) => (
        <ChoiceRow key={opt.id} title={tPhrase(opt.label)} subtitle={tPhrase(opt.detail)}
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
    <OnboardingShell step={2} title={t('howMuchTimeEachDay')}
      subtitle={t('smallDailyPracticeBeatsOccasionalMarathonsFlexible')} onBack={nav.goBack}
      footer={<Button title={t('continue')} onPress={() => nav.navigate({ name: 'OnboardingInterests' })} />}>
      {onboardingOptions.dailyMinutes.map((minutes) => (
        <ChoiceRow key={minutes} title={t('minutesADay', { v0: minutes })}
          subtitle={minutes === 10 ? t('recommendedStartingPoint') : minutes === 5 ? t('aTinyDailyWin') : minutes === 15 ? t('steadySustainablePace') : minutes === 20 ? t('fasterProgress') : t('deepPracticeDays')}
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
    <OnboardingShell step={3} title={t('whatTopicsInterestYou')}
      subtitle={t('savedWithYourPlanTheyRankCourse')} onBack={nav.goBack}
      footer={<Button title={t('continue')} disabled={selected.length === 0}
        onPress={() => nav.navigate({ name: 'OnboardingPlan' })} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {onboardingOptions.interests.map((topic) => (
          <Chip key={topic} label={tPhrase(topic)} selected={selected.includes(topic)} onPress={() => toggle(topic)} />
        ))}
      </View>
      <Card tone="peach">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="cloud" width={88} height={72} radius={18} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="h4">{t('aTasteOfYourDialogues')}</AppText>
            <AppText variant="caption" color="secondary">{selected.length} {t('selectedChangeThemAnyTimeInLearning')}</AppText>
          </View>
        </View>
        <SpeechBubble text={selected.length
          ? t('coursesAboutWillRankHigherInYour', { v0: selected[0].toLowerCase() })
          : t('pickTopicsAndMatchingCoursesWillRank')} />
      </Card>
    </OnboardingShell>
  );
}

export function OnboardingPlanScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const missing = firstMissingOnboardingStep(state.onboarding);
  const levelByExperience: Record<string, string> = {
    beginner: 'A1', elementary: 'A2', intermediate: 'B1', upper: 'B2', advanced: 'C1', unsure: t('toBePlaced'),
  };
  const goalLabels = onboardingOptions.goals.filter((g) => state.onboarding.goals.includes(g.id)).map((g) => tPhrase(g.label));
  return (
    <OnboardingShell step={4} title={t('yourLearningPlanPreview')}
      subtitle={t('provisionalItAdaptsAsYouPractise')} onBack={nav.goBack}
      footer={<Button title={missing ? t('finishYourAnswersFirst') : t('buildMyLearningPlan')}
        onPress={() => nav.navigate({ name: missing ?? 'OnboardingNotifications' })} />}>
      <HeroCard variant="compact" illustration="celebrate" minHeight={132}
        title={levelByExperience[state.onboarding.experience] ?? t('toBePlaced')}
        subtitle={t('provisionalSelfEstimateOnlyNotAVerified')} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card tone="soft" style={{ flex: 1, padding: 16, gap: 8 }}>
          <IconTile icon="time-outline" size={44} toneKey="daily" />
          <AppText variant="metric" style={{ fontSize: 26, lineHeight: 30 }}>{state.onboarding.dailyMinutes} min</AppText>
          <AppText variant="caption" color="secondary">{t('aDaySpeakingFirst')}</AppText>
        </Card>
        <Card tone="peach" style={{ flex: 1, padding: 16, gap: 8 }}>
          <IconTile icon="flag-outline" size={44} toneKey="goals" />
          <AppText variant="metric" style={{ fontSize: 26, lineHeight: 30 }}>{goalLabels.length || '—'}</AppText>
          <AppText variant="caption" color="secondary">{goalLabels.length === 1 ? t('goalInFocus') : t('goalsInFocus')}</AppText>
        </Card>
      </View>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile icon="heart-outline" size={46} toneKey="your-goals" />
          <AppText variant="h4">{t('yourGoals')}</AppText>
        </View>
        {goalLabels.length ? goalLabels.map((g) => (
          <View key={g} style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
            <IconTile icon="checkmark" size={26} toneKey={g} />
            <AppText color="secondary" style={{ flex: 1 }}>{g}</AppText>
          </View>
        )) : <AppText color="secondary">{t('noGoalSelectedYetGoBackTo')}</AppText>}
      </Card>
      <Card tone="soft">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Illustration variant="reading" width={104} height={92} radius={18} />
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="label" color="coral">{t('fIRSTSTEPS')}</AppText>
            <AppText variant="h4">{t('startWithYourFirstLesson')}</AppText>
            <AppText variant="caption" color="secondary">{t('afterCreatingYourAccountHomePointsYou')}</AppText>
          </View>
        </View>
        <AppText variant="caption" color="tertiary">{t('interests')} {state.onboarding.interests.length ? state.onboarding.interests.map((i) => tPhrase(i)).join(', ') : t('phraseNoneSelected')}</AppText>
      </Card>
      <Banner tone="info" icon="shield-checkmark-outline" title={t('ages16')}
        body={t('lERIVOAccountsAreForAges16And')} />
    </OnboardingShell>
  );
}

export function OnboardingNotificationsScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const choose = async (choice: 'enabled' | 'later') => {
    actions.setOnboarding({ notificationsChoice: choice });
    actions.setNotificationPrefs({ reminders: choice === 'enabled' });
    if (choice === 'enabled') {
      // The explicit enable tap is when the OS permission is asked
      // (native only); the token registers after account creation.
      // Any honest non-ready status still lets onboarding continue.
      await actions.enablePushReminders().catch(() => undefined);
    }
    nav.navigate({ name: 'OnboardingMicrophone' });
  };
  return (
    <OnboardingShell step={5} title={t('stayOnTrackWithGentleReminders')}
      subtitle={t('oneReminderADayAtATime')} onBack={nav.goBack}
      footer={(
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title={t('notNow')} variant="secondary" style={{ flex: 1 }} onPress={() => void choose('later')} />
          <Button title={t('enableReminders')} style={{ flex: 1.4 }} onPress={() => void choose('enabled')} />
        </View>
      )}>
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={onboardingReminderCopy(state.onboarding.dailyMinutes).title}
        subtitle={onboardingReminderCopy(state.onboarding.dailyMinutes).body} />
      <Card>
        <AppText variant="h4">{t('remindMeAt')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {REMINDER_TIMES.map((time) => (
            <Chip key={time} label={time} selected={state.notificationPrefs.reminderTime === time}
              onPress={() => actions.setNotificationPrefs({ reminderTime: time })} />
          ))}
        </View>
        <AppText variant="caption" color="secondary">
          {t('oneGentleNudgeADayAt')} {state.notificationPrefs.reminderTime} {t('neverMarketingWithoutYourOptIn')} </AppText>
      </Card>
      <Banner tone="info" title={t('pleaseNote')}
        body={t('pushOnboardingNote')} />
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
    <OnboardingShell step={6} title={t('practiseSpeakingOutLoud')}
      subtitle={t('voicePracticeUsesYourMicrophoneOnlyDuring')} onBack={nav.goBack}
      footer={(
        <>
          <Button title={t('continueWithVoicePractice')} icon="mic-outline" onPress={() => finish('allowed')} />
          <Button title={t('useTextOnlyLearning')} variant="secondary" onPress={() => finish('text-only')} />
        </>
      )}>
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 18 }}>
        <LeriVoiceHero size={170} active variant="celebrate" />
        <Waveform active dark />
        <AppText color="#EDE9FF" style={{ textAlign: 'center' }}>
          {t('speakingPracticeIsWhereConfidenceGrowsYou')} </AppText>
      </Card>
      <Banner tone="info" title={t('pleaseNote')}
        body={DEMO_MODE
          ? t('voiceSessionsHereUseTypedTurnsWith')
          : t('voiceSessionsAreLiveWithLeriYour')} />
    </OnboardingShell>
  );
}
