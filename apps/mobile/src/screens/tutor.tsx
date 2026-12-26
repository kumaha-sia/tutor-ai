// D1–D10 AI Tutor & voice (design system §8D).
// API mode: tutor modes/scenarios and text replies come from the API
// (contract 04 §6); usage shown is the server entitlement. Voice
// D4–D7 is a real live session (docs/bmad/08–10): recording consent,
// server quota reservation, WebSocket PCM streaming with web
// microphone capture/playback, live transcript, and server-reported
// duration/quota — no local scores and no XP/quota decided locally.
// Android uses the native audio module (docs/bmad/12); iOS has none
// yet and says so honestly. Demo mode is a
// labelled simulation: typed turns, local rule-based replies, demo
// scores, no microphone and no server session.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { Pressable } from '../components/pressable';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AppText, Badge, Banner, Button, Card, Chip, ChoiceRow, CircularProgress, Confetti,
  Dialog, EmptyState, ErrorState, Field, Gradient, HeroCard, IconButton,
  IconTile, ListRow, ListenButton, LoadingList, Illustration, Page, ProgressBar, SamplePlayer,
  useSpeechConsentGate,
  LeriVoiceHero, ScreenHeader, SectionHeader, SkillBar, SpeechBubble,
  Waveform,
} from '../components/ui';
import { uid, useApp, useAsync } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { apiRequest } from '../data/httpClient';
import { conversationApi, errorMessage, isConsentRequired } from '../data/api';
import { RepositoryError } from '../data/repository';
import {
  createVoiceSession, getRecordingConsent, getVoiceAvailability, getVoiceQuotaAvailableSeconds,
  getVoiceSessionResult, grantRecordingConsent, isTerminalVoiceStatus,
  newIdempotencyKey, toVoiceCorrectionStyle, voiceEndReasonLabel,
  voiceErrorMessage, voiceLiveSupport, VoiceLiveClient,
  VOICE_MIN_SESSION_SECONDS,
} from '../data/voiceLive';
import {
  assessPronunciation, createSpeechRecorder, PronunciationResult, speechSupport,
} from '../data/speech';
import { FiniteRecording, FiniteSpeechRecorder, VoiceAudioError } from '../data/voiceAudioEngine';
import { ConversationMessage, ConversationSetup } from '../domain/types';
import { formatDate, formatDurationMinutes, ScreenProps } from './shared';
import {
  defaultTutorDifficulty, markMessageFailed, markMessageStatus, parseLastVoiceSetup,
  pronunciationSet, pronunciationTypedCopy, replaceRegeneratedReply, tutorReportTarget,
  typedPhraseScore,
} from '../domain/format';
import { lastVoiceSetupKey, readDraft, readDraftSync, writeDraft } from '../data/localDrafts';
import { useTheme } from '../theme/ThemeContext';
import { t, tPhrase } from '../i18n/strings';
import { trackAnalyticsEvent } from '../data/analytics';
import { durationBucket } from '../data/analyticsCore';

const defaultSetup = (modeId: string, scenarioId: string): ConversationSetup => ({
  modeId, scenarioId, difficulty: 'B1', style: 'guided', voice: 'Warm', accent: 'American',
  correction: 'balanced', durationMinutes: 5,
});

/* ---------------- D1 Tutor landing ---------------- */
export function TutorHomeScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const modes = useAsync(() => repository.listTutorModes(), []);
  const isPro = state.subscription.planId !== 'free';
  const usage = state.subscription.usage;
  // Doc 75 (72 P1-6): one-tap speaking with the last setup used on
  // this device, or sensible defaults the first time. The full
  // setup panel stays one tap away under "Adjust setup".
  const [lastSetup, setLastSetup] = useState<ConversationSetup | null>(
    () => parseLastVoiceSetup(readDraftSync(lastVoiceSetupKey)) as ConversationSetup | null);
  useEffect(() => {
    if (lastSetup) return;
    let alive = true;
    void readDraft(lastVoiceSetupKey).then((raw) => {
      const parsed = parseLastVoiceSetup(raw);
      if (alive && parsed) setLastSetup(parsed as ConversationSetup);
    }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const freeTalk = (modes.data ?? []).find((m) => m.id === 'free-talk') ?? (modes.data ?? [])[0];
  const quickSetup: ConversationSetup = lastSetup ?? {
    ...defaultSetup(freeTalk?.id ?? 'free-talk', freeTalk?.defaultScenarioId ?? ''),
    difficulty: defaultTutorDifficulty(
      state.user.estimatedLevel, state.learningPrefs.difficulty,
      Boolean(state.learningPrefs.difficultyChosen),
    ) as ConversationSetup['difficulty'],
    accent: state.learningPrefs.targetAccent,
    correction: state.learningPrefs.correctionStyle,
  };
  const quickScenarios = useAsync(
    () => repository.listScenarios(quickSetup.modeId), [quickSetup.modeId]);
  const quickScenario = (quickScenarios.data ?? []).find((sc) => sc.id === quickSetup.scenarioId);
  const quickMode = (modes.data ?? []).find((m) => m.id === quickSetup.modeId);
  const quickLocked = Boolean(quickMode?.proOnly) && !isPro && !DEMO_MODE;
  return (
    <Page>
      <ScreenHeader title={t('aITutor')} subtitle={t('practiseSpeakingAndWritingWithFeedback')} eyebrow={t('sPEAKFREELY')}
        right={<Badge label={t('leriIsHere')} tone="success" />} />
      <HeroCard variant="compact" illustration="coffee" minHeight={136} bubble={t('hiThere')}
        title={t('yourFriendlySpeakingPartner')}
        subtitle={t('guidedPracticeAtYourLevelCorrectionsExplained')} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Badge label={t('textToday', { v0: usage.textMessagesUsedToday ?? usage.tutorMinutesUsed, v1: usage.textMessagesLimitPerDay ?? usage.tutorMinutesLimit })} tone="info" />
        <Badge label={t('voiceMin', { v0: usage.voiceMinutesUsed, v1: usage.voiceMinutesLimit })} tone="peach" />
      </View>
      {(usage.textMessagesLimitPerDay ?? 0) > 0
        && (usage.textMessagesUsedToday ?? 0) >= (usage.textMessagesLimitPerDay ?? 0) ? (
        <Banner tone="warning" icon="time-outline" title={t('dailyTextMessagesUsedUp')}
          body={t('lessonsAndReviewsStayAvailableTextMessages')}
          actionLabel={t('seeUsageAndPlans')} onAction={() => nav.navigate({ name: 'UsageQuota' })} />
      ) : null}
      <Card tone="soft" style={{ gap: 8 }}>
        <Button title={lastSetup ? t('continueSpeaking') : t('startSpeakingNow')}
          icon="mic-outline" disabled={!quickSetup.scenarioId}
          onPress={() => {
            if (quickLocked) { nav.navigate({ name: 'PlanOverview' }); return; }
            writeDraft(lastVoiceSetupKey, JSON.stringify(quickSetup));
            nav.navigate({ name: 'VoiceReady', setup: quickSetup });
          }} />
        <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
          {t(lastSetup ? 'lastSetupSummary' : 'defaultSetupSummary', {
            v0: tPhrase(quickScenario?.title ?? quickMode?.title ?? 'Free Talk'),
            v1: quickSetup.durationMinutes,
            v2: `${quickSetup.difficulty} \u00b7 ${tPhrase(quickSetup.accent)}`,
          })}
        </AppText>
        <Button title={t('adjustSetup')} variant="tertiary" size="small"
          onPress={() => nav.navigate({ name: 'ConversationSetup', modeId: quickSetup.modeId })} />
      </Card>
      <SectionHeader title={t('practiceModes')} />
      {modes.loading ? <LoadingList />
        : modes.error ? <ErrorState message={modes.error} onRetry={modes.retry} />
        : (modes.data ?? []).map((mode, modeIdx) => {
          const locked = mode.proOnly && !isPro;
          return (
            <Card key={mode.id} tone={modeIdx % 3 === 1 ? 'peach' : modeIdx % 3 === 2 ? 'soft' : 'surface'}
              onPress={() => locked
                ? nav.navigate({ name: 'PlanOverview' })
                : mode.id === 'pronunciation'
                  ? nav.navigate({ name: 'Pronunciation', level: state.user.estimatedLevel })
                  : nav.navigate({ name: 'ConversationSetup', modeId: mode.id })}
              accessibilityLabel={`${tPhrase(mode.title)}${locked ? t('pro') : ''}`}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <IconTile icon={mode.icon as never} size={54} toneKey={mode.title} />
                <View style={{ flex: 1 }}>
                  <AppText variant="h4">{tPhrase(mode.title)}</AppText>
                  <AppText variant="caption" color="secondary">{tPhrase(mode.description)}</AppText>
                </View>
                {locked ? <Badge label={t('pRO')} tone="coral" /> : <Ionicons name="chevron-forward" size={18} color="#A49EC2" />}
              </View>
            </Card>
          );
        })}
      <SectionHeader title={t('recentConversations')} />
      {state.conversations.length === 0 ? (
        <EmptyState icon="chatbubbles-outline" title={t('noConversationsYet')}
          body={t('startFreeTalkAndYourSessionsWill')} />
      ) : state.conversations.slice(0, 4).map((conv) => {
        const isText = DEMO_MODE || Boolean(conv.status);
        return (
          <Card key={conv.id}
            onPress={() => isText
              ? nav.navigate({
                name: 'TextConversation',
                setup: conv.setup ?? defaultSetup(conv.modeId, conv.scenarioId),
                conversationId: DEMO_MODE ? undefined : conv.id,
              })
              : conv.scenarioId
                ? nav.navigate({ name: 'Roleplay', scenarioId: conv.scenarioId })
                : nav.navigate({ name: 'ConversationSetup', modeId: conv.modeId || 'free-talk' })}
            accessibilityLabel={t('conversationC7AB', { v0: tPhrase(conv.title) })}>
            <AppText variant="bodyMedium">{tPhrase(conv.title)}</AppText>
            <AppText variant="caption" color="secondary">
              {isText ? t('text') : t('voice')} · {formatDate(conv.startedAt)} · {formatDurationMinutes(conv.durationMinutes)} · {conv.messages.length} {conv.messages.length === 1 ? t('message78E7') : t('messages')}
              {conv.status === 'active' ? t('inProgressTapToContinue') : ''}
            </AppText>
            <AppText variant="caption" color="tertiary">
              {conv.summary || (conv.status === 'ended' ? t('endedNoSummaryWasRecordedForThis') : t('tapToOpen'))}
            </AppText>
          </Card>
        );
      })}
      <Button title={t('voicePracticeNeedsHelp')} variant="tertiary" size="small"
        onPress={() => nav.navigate({ name: 'TutorError', reason: 'help' })} />
      <AppText variant="caption" color="tertiary">
        {DEMO_MODE
          ? t('repliesHereArePracticeFeedbackVoiceSessions')
          : t('textRepliesAndVoiceSessionsRunOn')}
      </AppText>
    </Page>
  );
}

/* ---------------- D2 Conversation setup ---------------- */
export function ConversationSetupScreen({ nav, modeId }: ScreenProps & { modeId: string }) {
  const { state, actions } = useApp();
  const modes = useAsync(() => repository.listTutorModes(), []);
  const scenarios = useAsync(() => repository.listScenarios(modeId), [modeId]);
  const mode = (modes.data ?? []).find((m) => m.id === modeId);
  const [setup, setSetup] = useState<ConversationSetup>(() => {
    const last = parseLastVoiceSetup(readDraftSync(lastVoiceSetupKey));
    if (last && last.modeId === modeId) return last as ConversationSetup;
    return {
    ...defaultSetup(modeId, ''),
    difficulty: defaultTutorDifficulty(
      state.user.estimatedLevel, state.learningPrefs.difficulty,
      Boolean(state.learningPrefs.difficultyChosen),
    ) as ConversationSetup['difficulty'],
    accent: state.learningPrefs.targetAccent,
    correction: state.learningPrefs.correctionStyle,
    };
  });
  useEffect(() => {
    if (!setup.scenarioId && scenarios.data?.length) {
      setSetup((s) => ({ ...s, scenarioId: mode?.defaultScenarioId ?? scenarios.data![0].id }));
    }
  }, [scenarios.data, mode, setup.scenarioId]);
  const ready = !!setup.scenarioId;
  const proLocked = Boolean(mode?.proOnly) && state.subscription.planId === 'free' && !DEMO_MODE;
  return (
    <Page footer={proLocked ? (
      <Button title={t('seeProPlans')} onPress={() => nav.navigate({ name: 'PlanOverview' })} />
    ) : (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('textChat')} variant="secondary" disabled={!ready} style={{ flex: 1 }}
          onPress={() => { writeDraft(lastVoiceSetupKey, JSON.stringify(setup)); nav.navigate({ name: 'TextConversation', setup }); }} />
        <Button title={t('startVoice')} icon="mic-outline" disabled={!ready} style={{ flex: 1.3 }}
          onPress={() => { writeDraft(lastVoiceSetupKey, JSON.stringify(setup)); nav.navigate({ name: 'VoiceReady', setup }); }} />
      </View>
    )}>
      <ScreenHeader title={mode?.title ?? t('conversationSetup')} subtitle={t('sensibleDefaultsStartInOneTap')} onBack={nav.goBack} eyebrow={t('sETUPYOURSESSION')} />
      <HeroCard variant="soft" illustration="cloud" minHeight={108}
        title={t('readyWhenYouAre')}
        subtitle={t('minCorrections', { v0: setup.difficulty, v1: setup.durationMinutes, v2: setup.accent, v3: setup.style === 'guided' ? t('guided') : t('freeFlow'), v4: setup.correction })} />
      {proLocked ? (
        <Banner tone="warning" icon="lock-closed-outline" title={t('partOfPro')}
          body={t('thisTutorModeIsIncludedWithPro')} />
      ) : null}
      <SectionHeader title={t('topicOrScenario')} />
      {scenarios.loading ? <LoadingList count={1} />
        : scenarios.error ? <ErrorState message={scenarios.error} onRetry={scenarios.retry} />
        : (scenarios.data ?? []).map((scenario) => (
          <ChoiceRow key={scenario.id} title={scenario.title} subtitle={scenario.objective} icon="chatbubbles-outline"
            selected={setup.scenarioId === scenario.id}
            onPress={() => setSetup((s) => ({ ...s, scenarioId: scenario.id }))} />
        ))}
      <SectionHeader title={t('difficulty')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((level) => (
          <Chip key={level} label={level} selected={setup.difficulty === level}
            onPress={() => { setSetup((s) => ({ ...s, difficulty: level })); }} />
        ))}
      </View>
      <SectionHeader title={t('style')} />
      <ChoiceRow title={t('guided')} icon="compass-outline" subtitle={t('tutorLeadsWithQuestionsAndHints')}
        selected={setup.style === 'guided'} onPress={() => setSetup((s) => ({ ...s, style: 'guided' }))} />
      <ChoiceRow title={t('freeFlow')} icon="paper-plane-outline" subtitle={t('youLeadTutorFollowsYourTopics')}
        selected={setup.style === 'free-flow'} onPress={() => setSetup((s) => ({ ...s, style: 'free-flow' }))} />
      {state.onboarding.microphoneChoice === 'text-only' ? (
        <Banner tone="info" icon="mic-off-outline" title={t('youChoseTextOnlyLearning')}
          body={t('voiceSessionsUseYourMicrophoneKeepText')}
          actionLabel={t('allowVoicePractice')}
          onAction={() => actions.setOnboarding({ microphoneChoice: 'allowed' })} />
      ) : null}
      <SectionHeader title={t('tutorPersonaAndAccent')} />
      <AppText variant="caption" color="secondary">
        {t('warmCalmEnergeticChangeTheTutorS')} </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['Warm', 'Calm', 'Energetic'].map((voice) => (
          <Chip key={voice} label={tPhrase(voice)} selected={setup.voice === voice}
            onPress={() => setSetup((s) => ({ ...s, voice }))} />
        ))}
        {['American', 'British', 'Australian'].map((accent) => (
          <Chip key={accent} label={t('accent', { v0: tPhrase(accent) })} selected={setup.accent === accent}
            onPress={() => setSetup((s) => ({ ...s, accent }))} />
        ))}
      </View>
      <SectionHeader title={t('corrections')} />
      {(['gentle', 'balanced', 'detailed'] as const).map((style) => (
        <ChoiceRow key={style} icon={style === 'gentle' ? 'heart-outline' : style === 'balanced' ? 'scale-outline' : 'list-outline'}
          title={tPhrase(style[0].toUpperCase() + style.slice(1))}
          subtitle={style === 'gentle' ? t('onlyTheMostImportantFix') : style === 'balanced' ? t('fixPlusShortExplanation') : t('fixExplanationAndAlternatives')}
          selected={setup.correction === style} onPress={() => setSetup((s) => ({ ...s, correction: style }))} />
      ))}
      <SectionHeader title={t('voiceSessionLength')} />
      <AppText variant="caption" color="secondary">{t('appliesToVoiceSessionsTextChatHas')}</AppText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[3, 5, 10].map((minutes) => (
          <Chip key={minutes} label={t('durationMin', { v0: minutes })} selected={setup.durationMinutes === minutes}
            onPress={() => setSetup((s) => ({ ...s, durationMinutes: minutes }))} />
        ))}
      </View>
    </Page>
  );
}

/* ---------------- D3 Text conversation ----------------
   API mode: the conversation is created on the server with the full
   chosen setup, messages are stored server-side, regenerate asks for
   a new reply without duplicating the learner message, and End shows
   the server summary + XP (never a local toast claim). Consent and
   provider-not-configured errors are stated honestly. Demo mode keeps
   the labelled local simulation. */
export function TextConversationScreen({ nav, setup, conversationId }:
  ScreenProps & { setup: ConversationSetup; conversationId?: string }) {
  const { state, actions } = useApp();
  const { theme } = useTheme();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  // QA29 T5: failure state lives on each message (status/error), never
  // in one global failedId — a later send/validation error cannot
  // erase an earlier bubble's "Not sent" label.
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [consentNeeded, setConsentNeeded] = useState(false);
  const [endConfirm, setEndConfirm] = useState(false);
  const [ending, setEnding] = useState(false);
  const [ended, setEnded] = useState<{ summary: string; xpEarned: number } | null>(null);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  // PF09: a bogus/other-user conversationId deep link must not leave
  // a live composer that can only fail — show the error + way back.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reportReason, setReportReason] = useState('Inaccurate correction');
  const serverIdRef = useRef<string | null>(conversationId ?? null);
  const scrollRef = useRef<ScrollView>(null);
  const failedMessages = messages.filter((m) => m.status === 'failed');

  useEffect(() => {
    if (!scenario.data || messages.length > 0) return;
    let alive = true;
    void (async () => {
      try {
        if (DEMO_MODE) {
          if (alive) {
            setMessages([{
              id: uid('m'), speaker: 'tutor', text: scenario.data!.openingLine,
              at: new Date().toISOString(), status: 'sent',
            }]);
          }
          return;
        }
        const conv = serverIdRef.current
          ? await conversationApi.get(serverIdRef.current)
          : await conversationApi.create(setup);
        serverIdRef.current = conv.id;
        if (!alive) return;
        // PF09: put the server conversation id in the route/hash so
        // a refresh restores this thread instead of creating a new
        // orphan conversation with the same setup.
        if (!conversationId) {
          nav.replace({ name: 'TextConversation', setup, conversationId: conv.id });
        }
        setMessages((conv.messages.length ? conv.messages : [{
          id: 'opening-local', speaker: 'tutor' as const, text: scenario.data!.openingLine,
          at: new Date().toISOString(),
        }]).map((m) => ({ ...m, status: 'sent' as const })));
        if (conv.status === 'ended') {
          setEnded({ summary: conv.summary ?? '', xpEarned: 0 });
        }
      } catch (e) {
        if (alive) {
          setBannerError(errorMessage(e, t('theConversationCouldNotBeStarted')));
          if (conversationId) setLoadFailed(true);
        }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario.data]);

  useEffect(() => {
    const id = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 150);
    return () => clearTimeout(id);
  }, [messages.length, failedMessages.length]);

  const suggestions = useMemo(
    () => (scenario.data?.hints.length
      ? scenario.data.hints
      : ['Could you help me say that more naturally?']),
    [scenario.data],
  );

  const send = async (raw: string, regenerate = false, retryId?: string) => {
    const text = raw.trim();
    if (!text || sending || !scenario.data || ended) return;
    if (regenerate && failedMessages.length) {
      actions.showToast(t('aMessageAboveWasNotSentYet'), 'error');
      return;
    }
    // Client-side length check: an over-long draft is a validation
    // problem, not a sent message, and must not disturb other bubbles.
    if (!regenerate && text.length > 2000) {
      setValidationError(t('messageIsTooLong2000CharactersShorten', { v0: text.length }));
      return;
    }
    setValidationError(null);
    if (!retryId && !regenerate) setDraft('');
    setSending(true);
    let learnerId: string | null = retryId ?? null;
    if (!regenerate && !retryId) {
      learnerId = uid('m');
      const id = learnerId;
      setMessages((m) => [...m, {
        id, speaker: 'learner', text, at: new Date().toISOString(), status: 'sending',
      }]);
    } else if (learnerId) {
      const id = learnerId;
      setMessages((m) => markMessageStatus(m, id, 'sending'));
    }
    try {
      if (DEMO_MODE) {
        const reply = await repository.tutorReply(text, scenario.data, setup.correction);
        const tutorMsg: ConversationMessage = {
          id: uid('m'), speaker: 'tutor', text: reply.text,
          correction: reply.correction, explanation: reply.explanation,
          at: new Date().toISOString(), status: 'sent',
        };
        setMessages((m) => (regenerate ? replaceRegeneratedReply(m, tutorMsg) : [...m, tutorMsg]));
      } else {
        if (!serverIdRef.current) {
          const conv = await conversationApi.create(setup);
          serverIdRef.current = conv.id;
          nav.replace({ name: 'TextConversation', setup, conversationId: conv.id });
        }
        const result = await conversationApi.sendMessage(serverIdRef.current, text, regenerate);
        // PF09: keep the server message ids (report target needs the
        // real tutor message id, not a local uid).
        const tutorMsg: ConversationMessage = {
          id: result.tutorReply.id, speaker: 'tutor', text: result.tutorReply.text,
          correction: result.tutorReply.correction,
          explanation: result.tutorReply.explanation,
          at: result.tutorReply.at, status: 'sent',
        };
        setMessages((m) => (regenerate ? replaceRegeneratedReply(m, tutorMsg) : [...m, tutorMsg]));
        if (learnerId && result.learnerMessage) {
          const localId = learnerId;
          const serverMsg = result.learnerMessage;
          setMessages((m) => m.map((x) => (x.id === localId
            ? { ...x, id: serverMsg.id, at: serverMsg.at, status: 'sent' as const, error: undefined }
            : x)));
          learnerId = null;
        }
      }
      if (learnerId) {
        const id = learnerId;
        setMessages((m) => markMessageStatus(m, id, 'sent'));
      }
      setBannerError(null);
    } catch (e) {
      if (regenerate) {
        setBannerError(t('regenerateFailedYourMessagesAboveAreUnchanged', { v0: errorMessage(e, t('theTutorCouldNotReply')) }));
      } else if (learnerId) {
        const id = learnerId;
        if (isConsentRequired(e)) {
          setConsentNeeded(true);
          setMessages((m) => markMessageFailed(m, id, t('aIProcessingConsentNeededAgreeAboveTo')));
        } else {
          setMessages((m) => markMessageFailed(m, id, errorMessage(e, t('messageNotSent'))));
        }
      }
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  const grantConsentAndRetry = async () => {
    try {
      await actions.setAiProcessingConsent(true);
    } catch {
      // Consent was NOT saved: keep the banner, do not retry blind.
      return;
    }
    setConsentNeeded(false);
    const failed = failedMessages[0];
    if (failed) void send(failed.text, false, failed.id);
  };

  const endSession = async () => {
    if (!scenario.data) return;
    if (DEMO_MODE) {
      const minutes = Math.max(1, Math.round(messages.filter((m) => m.speaker === 'learner').length * 1.5));
      actions.addConversation({
        id: uid('conv'), modeId: setup.modeId, scenarioId: setup.scenarioId,
        title: scenario.data.title, startedAt: new Date().toISOString(),
        durationMinutes: minutes, messages,
        summary: t('sessionSavedReviewCorrectionsInTheTranscript'),
      });
      actions.addHistory({ title: t('textConversation', { v0: scenario.data.title }), type: 'conversation', durationMinutes: minutes, scoreLabel: t('feedbackGiven'), xpEarned: 20 });
      actions.addXp(20, minutes);
      actions.bumpSkill('speaking', 1);
      actions.showToast(t('conversationSaved20XP'));
      nav.resetToTab('tutor');
      return;
    }
    setEnding(true);
    try {
      if (!serverIdRef.current) {
        nav.resetToTab('tutor');
        return;
      }
      const result = await conversationApi.end(serverIdRef.current);
      setEnded({ summary: result.summary, xpEarned: result.xpEarned });
      void actions.refreshBootstrap().catch(() => undefined);
    } catch (e) {
      actions.showToast(t('conversationNotEnded', { v0: errorMessage(e) }), 'error');
    } finally {
      setEnding(false);
    }
  };

  return (
    <Page scroll={false} footer={ended || loadFailed ? (
      <Button title={t('backToAITutor')} onPress={() => nav.resetToTab('tutor')} />
    ) : (
      <View style={{ gap: 8 }}>
        {/* DT3: suggestion chips wrap fully instead of cutting off
            at the right edge of a horizontal scroller. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {suggestions.map((hint) => (
            <Chip key={hint} label={hint} onPress={() => setDraft(hint)} />
          ))}
        </View>
        {validationError ? (
          <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">
            {validationError}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label={t('message')} value={draft} onChangeText={(v) => { setDraft(v); setValidationError(null); }}
              placeholder={t('typeInEnglish')}
              multiline returnKeyType="send" onSubmitEditing={() => void send(draft)}
              style={{ minHeight: 56 }}
              hint={`${draft.length}/2000`}
              onKeyPress={(e) => {
                const ev = e as unknown as { nativeEvent: { key: string; shiftKey?: boolean }; preventDefault?: () => void };
                if (Platform.OS === 'web' && ev.nativeEvent.key === 'Enter' && !ev.nativeEvent.shiftKey) {
                  ev.preventDefault?.();
                  void send(draft);
                }
              }} />
          </View>
          <IconButton icon="mic-outline" label={t('switchToVoiceSession')}
            onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
          <Button title={t('send')} size="medium" loading={sending} disabled={!draft.trim()} onPress={() => void send(draft)} />
        </View>
      </View>
    )}>
      <ScreenHeader title={scenario.data?.title ?? t('conversation')}
        subtitle={t('corrections668E', { v0: setup.difficulty, v1: setup.style, v2: setup.correction })}
        onBack={() => (ended || loadFailed ? nav.resetToTab('tutor') : setEndConfirm(true))}
        right={ended || loadFailed ? undefined : (
          <Button title={t('end')} size="small" variant="secondary" loading={ending}
            onPress={() => setEndConfirm(true)} />
        )} />
      {messages.length <= 1 && !consentNeeded && !bannerError ? (
      // PF09: one compact intro card — two stacked cards pushed
      // Leri's opening message and the third starter below the fold
      // at 390px.
      <Card tone="soft">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="welcome" width={72} height={58} radius={18} bubble="Hi!" />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyMedium">{scenario.data?.objective ?? t('chatWithLeri')}</AppText>
            <AppText variant="caption" color="secondary">
              {t('correctionsAreGentleAndExplainedTapA')}
            </AppText>
          </View>
        </View>
        {[
          'Hi Leri! Today I want to practise speaking.',
          'Can you ask me a question about my day?',
          'Please correct me gently when I make a mistake.',
        ].map((starter) => (
          <Chip key={starter} label={starter} onPress={() => setDraft(starter)} />
        ))}
      </Card>
      ) : null}
      {consentNeeded ? (
        <Banner tone="warning" icon="shield-checkmark-outline" title={t('aIProcessingConsentNeeded')}
          body={t('yourTextIsSentToTheAI')}
          actionLabel={t('iAgreeSendMyMessage')} onAction={() => void grantConsentAndRetry()} />
      ) : null}
      {bannerError ? (
        <Banner tone="danger" icon="cloud-offline-outline" title={t('somethingWentWrong')}
          body={bannerError} />
      ) : null}
      {ended ? (
        <Banner tone="success" icon="checkmark-circle-outline" title={t('conversationEnded')}
          body={`${ended.summary || t('noSummaryWasRecordedForThisSession')}${ended.xpEarned > 0 ? t('xPAwardedByTheServer', { v0: ended.xpEarned }) : ''}`} />
      ) : null}
      {scenario.loading ? <LoadingList count={2} />
        : scenario.error ? <ErrorState message={scenario.error} onRetry={scenario.retry} />
        : (
          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false}
            style={{ flex: 1, minHeight: 140 }}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
            contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
            {messages.map((msg) => (
              <View key={msg.id} style={{ alignSelf: msg.speaker === 'learner' ? 'flex-end' : 'flex-start', maxWidth: '88%', gap: 6 }}>
                <AppText variant="caption" color="tertiary">
                  {msg.speaker === 'learner' ? state.user.name.split(' ')[0] : t('leriTutor')}
                </AppText>
                {msg.speaker === 'learner' ? (
                  <Gradient colors={theme.gradients.primary} direction="diagonal"
                    style={{ borderRadius: 22, borderBottomRightRadius: 6, padding: 14, ...theme.shadows.soft, opacity: msg.status === 'failed' ? 0.75 : 1 }}>
                    <AppText color="#FFFFFF" variant="bodyMedium">{msg.text}</AppText>
                  </Gradient>
                ) : (
                <View style={{
                  backgroundColor: theme.colors.surface, borderRadius: 22, borderBottomLeftRadius: 6,
                  padding: 14, ...theme.shadows.soft,
                }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                    <Illustration variant="coffee" width={36} height={36} radius={18} />
                    <AppText style={{ flex: 1 }}>{msg.text}</AppText>
                  </View>
                  {msg.correction ? (
                    <View style={{ marginTop: 8, gap: 2 }}>
                      <AppText variant="bodyMedium" color="success">{t('try')}{msg.correction}”</AppText>
                      {msg.explanation ? <AppText variant="caption" color="secondary">{msg.explanation}</AppText> : null}
                    </View>
                  ) : null}
                </View>
                )}
                {msg.status === 'sending' ? (
                  <AppText variant="caption" color="tertiary" style={{ alignSelf: 'flex-end' }}>{t('sending')}</AppText>
                ) : null}
                {msg.status === 'failed' ? (
                  <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', gap: 2 }}>
                    {ended ? (
                      // PF09: retry is a no-op once ended — say so
                      // instead of inviting a tap that does nothing.
                      <AppText variant="caption" color="danger" style={{ fontWeight: '800', minHeight: 44, textAlignVertical: 'center' }}>
                        {t('notSentConversationEnded')} </AppText>
                    ) : (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('retrySendingThisMessage')}
                      onPress={() => void send(msg.text, false, msg.id)}
                      hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
                      <AppText variant="caption" color="danger" style={{ fontWeight: '800' }}>
                        {t('notSentTapToRetry')} </AppText>
                    </Pressable>
                    )}
                    {msg.error ? (
                      <AppText variant="caption" color="danger" style={{ textAlign: 'right' }}>{msg.error}</AppText>
                    ) : null}
                  </View>
                ) : null}
                {msg.speaker === 'tutor' && !ended ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('reportThisResponse8C1B')}
                      onPress={() => setReportTarget(msg.id)}
                      hitSlop={6} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.colors.lavenderSoft }}>
                      <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>
                        {msg.reported ? t('reported') : t('report')}
                      </AppText>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('regenerateResponse')}
                      onPress={() => {
                        const lastLearner = [...messages].reverse().find((m) => m.speaker === 'learner' && m.status !== 'failed');
                        if (failedMessages.length) {
                          actions.showToast(t('aMessageAboveWasNotSentYet'), 'error');
                        } else if (lastLearner) void send(lastLearner.text, true);
                        else actions.showToast(t('sendAMessageFirstThereIsNothing'), 'info');
                      }}
                      hitSlop={6} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.colors.lavenderSoft }}>
                      <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>{t('regenerate')}</AppText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
            {sending ? <AppText color="secondary">{t('leriIsReplying')}</AppText> : null}
          </ScrollView>
        )}
      <Dialog visible={endConfirm} title={t('endThisConversation')}
        body={DEMO_MODE
          ? t('theTranscriptAndFeedbackWillBeSaved')
          : t('theTranscriptStaysOnYourAccountThe')}
        confirmLabel={t('endAndSave')} cancelLabel={t('keepPractising')}
        onConfirm={() => { setEndConfirm(false); void endSession(); }}
        onCancel={() => setEndConfirm(false)} />
      <Dialog visible={reportTarget !== null} title={t('reportThisResponse')}
        body={t('reasonTheResponseIsFlaggedForReview', { v0: tPhrase(reportReason) })}
        confirmLabel={t('report')} cancelLabel={t('cancel')}
        onConfirm={() => {
          const target = reportTarget;
          setReportTarget(null);
          if (!target) return;
          if (DEMO_MODE) {
            setMessages((m) => m.map((x) => (x.id === target ? { ...x, reported: true } : x)));
            actions.showToast(t('responseReportedForReviewPreview'), 'info');
            return;
          }
          if (!serverIdRef.current || target.startsWith('opening') || target.startsWith('local')) {
            actions.showToast(t('thisOpeningMessageIsNotStoredOn'), 'info');
            return;
          }
          // M16: toast only after the server confirms the report.
          void actions.reportContent(tutorReportTarget(serverIdRef.current, target), reportReason)
            .then((ok) => {
              if (!ok) return;
              setMessages((m) => m.map((x) => (x.id === target ? { ...x, reported: true } : x)));
              actions.showToast(t('responseReportedForReview'), 'info');
            });
        }}
        onCancel={() => setReportTarget(null)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          {['Inaccurate correction', 'Inappropriate', 'Off-topic', 'Other'].map((reason) => (
            <Chip key={reason} label={tPhrase(reason)} selected={reportReason === reason}
              onPress={() => setReportReason(reason)} />
          ))}
        </View>
      </Dialog>
    </Page>
  );
}

/* ---------------- D4 Voice ready ---------------- */
function DemoVoiceReadyScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const { state } = useApp();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const usage = state.subscription.usage;
  const quotaLeft = usage.voiceMinutesLimit - usage.voiceMinutesUsed;
  return (
    <Page footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('useText')} variant="secondary" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
        <Button title={t('startSpeaking')} icon="mic" disabled={!scenario.data || quotaLeft <= 0} style={{ flex: 1.4 }}
          onPress={() => nav.navigate({ name: 'VoiceActive', setup })} />
      </View>
    )}>
      <ScreenHeader title={t('voiceSession')} subtitle={t('typedTurnsNoMicrophoneNeeded')} onBack={nav.goBack} />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 20 }}>
        <Badge label={t('leriIsReady')} tone="white" />
        <LeriVoiceHero size={154} active={false} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>{scenario.data?.title ?? t('loadingScenario')}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>{scenario.data?.objective}</AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Illustration variant="coffee" width={72} height={56} radius={18} />
          <SpeechBubble text={t('typeEachSpokenTurnMistakesAreWelcome')} />
        </View>
      </Card>
      <Card>
        <ListRow icon="mic-outline" title={t('microphone')} subtitle={state.onboarding.microphoneChoice === 'text-only'
          ? t('youChoseTextOnlyDuringOnboardingVoice')
          : t('noAudioCaptureHereYouTypeEach')} />
        <ListRow icon="headset-outline" title={t('audioDevice')} subtitle={t('defaultOutput')} />
        <ListRow icon="time-outline" title={t('sessionLength')} subtitle={t('minutesAccentVoice', { v0: setup.durationMinutes, v1: setup.accent, v2: setup.voice })} />
        <ListRow icon="pie-chart-outline" title={t('voiceMinutesLeftA14A')} subtitle={t('ofThisPeriod', { v0: Math.max(0, quotaLeft), v1: usage.voiceMinutesLimit })} />
      </Card>
      {quotaLeft <= 0 ? (
        <Banner tone="warning" icon="time-outline" title={t('voiceQuotaReached')}
          body={t('textConversationAndLessonsRemainAvailable')}
          actionLabel={t('seeUsage')} onAction={() => nav.navigate({ name: 'UsageQuota' })} />
      ) : null}
      <Banner tone="info" icon="shield-checkmark-outline" title={t('privacy')}
        body={t('recordingRetentionNothingIsCapturedInThe', { v0: state.privacy.recordingRetention })} />
    </Page>
  );
}

/* ---------------- D5 Voice active ---------------- */
function DemoVoiceActiveScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const { state, actions } = useApp();
  const { theme } = useTheme();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const [seconds, setSeconds] = useState(42);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [connection, setConnection] = useState<'connected' | 'reconnecting'>('connected');
  const [showTranscript, setShowTranscript] = useState(state.accessibility.captions);
  const [showInput, setShowInput] = useState(false);
  const [turns, setTurns] = useState<{ speaker: string; text: string }[]>([
    { speaker: 'Leri', text: 'Great job! Try saying it once more, a little slower.' },
    { speaker: 'You', text: 'I would like a coffee with oat milk, please.' },
  ]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [paused]);
  const fmt = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const sendTurn = async () => {
    if (!draft.trim() || busy || !scenario.data || muted || paused) return;
    const text = draft.trim();
    setDraft(''); setBusy(true);
    setTurns((prev) => [...prev, { speaker: 'You', text }]);
    try {
      const reply = await repository.tutorReply(text, scenario.data, setup.correction);
      setTurns((prev) => [...prev, { speaker: 'Leri', text: reply.correction ? t('tryC3A7', { v0: reply.text, v1: reply.correction }) : reply.text }]);
    } catch {
      setConnection('reconnecting');
      setTimeout(() => setConnection('connected'), 2500);
    } finally { setBusy(false); }
  };
  const end = () => {
    const transcript = turns.map((t) => `${t.speaker === 'You' ? 'You' : 'Leri'}: ${t.text}`).join('\n');
    nav.replace({ name: 'VoiceProcessing', setup, transcript, durationSeconds: Math.max(seconds, 20) });
  };
  const active = !paused && !muted && connection === 'connected';
  return (
    <Page dark gap={10} footer={(
      <View style={{ gap: 8 }}>
        {showInput ? (
          <View style={{ gap: 8 }}>
            <Field dark label={t('yourSpokenTurnTyped')} value={draft} onChangeText={setDraft}
              placeholder={muted ? t('microphoneMutedUnmuteToSpeak') : t('typeWhatYouWouldSay')}
              editable={!muted && !paused} />
            <Button title={t('sendTurn')} loading={busy} disabled={!draft.trim() || muted || paused} onPress={sendTurn} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
          <Pressable onPress={() => setShowInput((v) => !v)} accessibilityRole="button"
            accessibilityLabel={t('typeYourTurnInstead')}
            style={({ pressed }) => ({
              width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
              opacity: pressed ? 0.8 : 1,
            })}>
            <Ionicons name="keypad-outline" size={23} color="#FFFFFF" />
          </Pressable>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Pressable onPress={() => setMuted((m) => !m)} accessibilityRole="button"
              accessibilityLabel={muted ? t('unmuteMicrophone') : t('muteMicrophone')}
              style={({ pressed }) => ({ opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] })}>
              <Gradient colors={muted ? ['#8B7FE8', '#6D28D9'] : ['#FF7A59', '#FF4D3D', '#E93D30']} direction="diagonal"
                style={{
                  width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center',
                  borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.glow,
                }}>
                <View style={{ position: 'absolute', top: 8, left: 15, width: 28, height: 12, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.45)', transform: [{ rotate: '-18deg' }] }} />
                <Ionicons name={muted ? 'mic-off' : 'mic'} size={34} color="#FFFFFF" />
              </Gradient>
            </Pressable>
            <AppText variant="caption" color="#C9C2E8">{muted ? t('mutedTapToSpeak') : t('tapToSpeak')}</AppText>
          </View>
          <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
            accessibilityLabel={showTranscript ? t('hideTranscript') : t('showTranscript')}
            style={({ pressed }) => ({
              width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
              opacity: pressed ? 0.8 : 1,
            })}>
            <Ionicons name="volume-high-outline" size={23} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={nav.goBack} accessibilityRole="button" accessibilityLabel={t('goBack')}
          style={({ pressed }) => ({
            width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1,
          })}>
          <Ionicons name="chevron-back" size={21} color="#FFFFFF" />
        </Pressable>
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
          borderRadius: 999, paddingHorizontal: 15, paddingVertical: 9,
        }}>
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>{t('aIVoiceTutor')}</AppText>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connection === 'connected' ? '#3ED6A4' : '#FFC24D' }} />
          <AppText variant="caption" color="#A7F3D0" style={{ fontWeight: '800' }}>
            {paused ? t('paused') : connection === 'connected' ? t('live') : t('reconnecting')}
          </AppText>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
          accessibilityLabel={showTranscript ? t('hideTranscript') : t('showTranscript')}
          style={({ pressed }) => ({
            width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1,
          })}>
          <Ionicons name="chatbubbles-outline" size={21} color="#FFFFFF" />
        </Pressable>
      </View>

      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 24, padding: 11,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <Illustration variant="coffee" width={46} height={46} radius={23} />
        <View style={{ flex: 1, gap: 1 }}>
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>{t('leriAITutor')}</AppText>
          <AppText variant="caption" color="#C9C2E8">{setup.difficulty} {t('friendlyEncouraging')}</AppText>
        </View>
        <Ionicons name="pulse" size={24} color="#FF7A59" />
      </View>

      <View style={{ alignItems: 'center', gap: 4 }}>
        <LeriVoiceHero size={180} active={active} />
        <Waveform active={active} dark bars={34} height={34} />
        <AppText variant="bodyMedium" color="#E9E2FF" style={{ fontWeight: '800' }}>{fmt}</AppText>
        {paused || muted ? (
          <AppText variant="caption" color="#9890C4" style={{ textAlign: 'center' }}>
            {paused ? t('sessionPausedTimerStopped') : t('youAreMutedTheTutorCannotHear')}
          </AppText>
        ) : null}
      </View>

      <View style={{ gap: 10 }}>
        {turns.slice(-2).map((turn, i) => turn.speaker === 'You' ? (
          <View key={i} style={{ alignSelf: 'flex-end', maxWidth: '86%' }}>
            <Gradient colors={['#4F46E5', '#7C3AED', '#C026D3']} direction="diagonal"
              style={{ borderRadius: 22, borderBottomRightRadius: 6, padding: 13, ...theme.shadows.button }}>
              <AppText color="#FFFFFF" variant="bodyMedium">{turn.text}</AppText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 7 }}>
                <Ionicons name="volume-high" size={14} color="#E9E2FF" />
                <AppText variant="caption" color="#E9E2FF">0:06</AppText>
              </View>
            </Gradient>
          </View>
        ) : (
          <View key={i} style={{ alignSelf: 'flex-start', maxWidth: '88%', gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Illustration variant="coffee" width={26} height={26} radius={13} />
              <AppText variant="caption" color="#C9C2E8" style={{ fontWeight: '800' }}>Leri</AppText>
            </View>
            <View style={{
              backgroundColor: theme.colors.surface, borderRadius: 22, borderBottomLeftRadius: 6, padding: 13,
              borderWidth: 1, borderColor: theme.colors.border, ...theme.shadows.floating,
            }}>
              <AppText variant="bodyMedium">{turn.text}</AppText>
              <Ionicons name="volume-high" size={15} color={theme.colors.violet} style={{ marginTop: 7 }} />
            </View>
          </View>
        ))}
        {busy ? <AppText color="#C9C2E8">{t('leriIsPreparingAReply')}</AppText> : null}
      </View>

      <View style={{
        borderRadius: 28, padding: 15, gap: 9,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color="#C9C2E8">{t('pronunciationPracticeScore')}</AppText>
            <AppText variant="metric" color="#FFFFFF">92<AppText variant="h4" color="#C9C2E8"> /100</AppText></AppText>
          </View>
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(62,214,164,0.18)',
            borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
          }}>
            <AppText variant="caption" color="#6EE7B7" style={{ fontWeight: '800' }}>{t('excellent')}</AppText>
            <Ionicons name="sparkles" size={13} color="#6EE7B7" />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          {([['Fluency', 90], ['Accuracy', 94], ['Intonation', 88]] as const).map(([label, score]) => (
            <View key={label} style={{ flex: 1, gap: 5 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <AppText variant="caption" color="#C9C2E8">{label}</AppText>
                <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>{score}</AppText>
              </View>
              <ProgressBar value={score} label={`${label} ${score}`} onDark height={8} />
            </View>
          ))}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label={paused ? t('resumeSession') : t('pauseSession')} selected={paused}
          onPress={() => setPaused((p) => !p)} />
        <Chip label={t('endGetFeedback')} onPress={end} />
      </View>
      {showTranscript ? (
        <Card>
          <AppText variant="h4">{t('liveTranscript')}</AppText>
          {turns.map((turn, i) => (
            <AppText key={i} color={turn.speaker === 'You' ? undefined : 'secondary'}>
              <AppText variant="bodyMedium">{turn.speaker}: </AppText>{turn.text}
            </AppText>
          ))}
        </Card>
      ) : null}
      <AppText variant="caption" color="#AEA6D8">
        {t('typedTurnsNoMicrophoneInThisSession')} </AppText>
    </Page>
  );
}

/* ---------------- D6 Voice processing ---------------- */
function DemoVoiceProcessingScreen({ nav, setup, transcript, durationSeconds }:
  ScreenProps & { setup: ConversationSetup; transcript: string; durationSeconds: number }) {
  const [cancelled, setCancelled] = useState(false);
  useEffect(() => {
    if (cancelled) return;
    const id = setTimeout(() => nav.replace({ name: 'VoiceResults', setup, transcript, durationSeconds }), 2200);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cancelled]);
  if (cancelled) {
    return (
      <Page footer={<Button title={t('backToAITutor')} onPress={() => nav.resetToTab('tutor')} />}>
        <ScreenHeader title={t('reviewCancelled')} onBack={() => nav.resetToTab('tutor')} />
        <Banner tone="info" title={t('sessionEndedWithoutFeedback')}
          body={t('yourTranscriptWasNotSavedTheTutor')} />
        <Card><AppText variant="h4">{t('transcript')}</AppText><AppText color="secondary">{transcript}</AppText></Card>
      </Page>
    );
  }
  return (
    <Page footer={<Button title={t('cancelReview')} variant="secondary" onPress={() => setCancelled(true)} />}>
      <Card tone="deep" style={{ alignItems: 'center', gap: 12, paddingVertical: 24, marginTop: 16 }}>
        <LeriVoiceHero size={180} active variant="celebrate" />
        <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>{t('reviewingYourConversation')}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
          {t('theSessionHasEndedTheMicrophoneIs')} </AppText>
        <Waveform active={false} dark />
        <View style={{ alignSelf: 'stretch' }}>
          <ProgressBar value={65} label={t('reviewProgress')} onDark />
        </View>
        <Illustration variant="celebrate" width={164} height={128} radius={22} bubble={t('almostThere')} />
      </Card>
    </Page>
  );
}

/* ---------------- D7 Voice results ---------------- */
function DemoVoiceResultsScreen({ nav, setup, transcript, durationSeconds }:
  ScreenProps & { setup: ConversationSetup; transcript: string; durationSeconds: number }) {
  const { actions } = useApp();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const [saved, setSaved] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const learnerWords = transcript.split('\n').filter((l) => l.startsWith('You:'))
    .join(' ').split(/\s+/).filter(Boolean).length;
  const fluency = Math.min(92, 52 + learnerWords);
  const grammar = transcript.includes('Try:') ? 68 : 82;
  const pronunciation = 92;
  const save = () => {
    if (saved || !scenario.data) return;
    const minutes = Math.max(1, Math.round(durationSeconds / 60));
    actions.addConversation({
      id: uid('conv'), modeId: setup.modeId, scenarioId: setup.scenarioId,
      title: scenario.data.title, startedAt: new Date().toISOString().slice(0, 10),
      durationMinutes: minutes,
      messages: transcript.split('\n').map((line, i) => ({
        id: `vm-${i}`, speaker: line.startsWith('You:') ? 'learner' as const : 'tutor' as const,
        text: line.replace(/^(You|Leri): /, ''), at: new Date().toISOString(),
      })),
      summary: t('fluency100Grammar100PracticeEstimate', { v0: fluency, v1: grammar }),
    });
    actions.addHistory({ title: t('voiceSessionAA09', { v0: scenario.data.title }), type: 'voice', durationMinutes: minutes, scoreLabel: t('copy100Fluency', { v0: fluency }), xpEarned: 30 });
    actions.addXp(30, minutes);
    actions.useTutorMinutes(minutes, true);
    actions.bumpSkill('speaking', 2);
    actions.bumpSkill('pronunciation', 1);
    setSaved(true);
    actions.showToast(DEMO_MODE ? t('sessionSaved30XP') : t('sessionKeptOnThisScreenVoiceResults'));
  };
  useEffect(() => { save(); }, [scenario.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('returnHome')} variant="secondary" onPress={() => nav.resetToTab('home')} style={{ flex: 1 }} />
        <Button title={t('practiceAgain')} onPress={() => nav.replace({ name: 'VoiceReady', setup })} style={{ flex: 1.3 }} />
      </View>
    )}>
      <ScreenHeader title={t('sessionResults')} subtitle={t('practiceFeedbackNotAFormalCertification')} onBack={() => nav.resetToTab('tutor')} />
      <Confetti />
      <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={140} bubble={t('greatJob')}
        title={t('copy100Pronunciation', { v0: pronunciation })}
        subtitle={`${scenario.data?.title ?? t('voiceSession')} · ${Math.floor(durationSeconds / 60)}m ${durationSeconds % 60}s${learnerWords > 0 ? t('wordsInYourTurns', { v0: learnerWords }) : ''}`}>
        <AppText variant="caption" color="#EDE9FF">{t('objective')} {scenario.data?.objective}</AppText>
        <Badge label={t('excellent3482')} tone="white" />
      </HeroCard>
      <Card>
        {[
          ['Pronunciation clarity', pronunciation, t('clearStressedWordsKeepFinalConsonantsAudible')],
          ['Fluency', fluency, learnerWords > 25 ? t('goodTurnLengthFewerPausesBeforeConnectors') : t('extendTurnsWithBecauseAndThen')],
          ['Grammar', grammar, grammar < 75 ? t('oneCorrectionWasFlaggedInTheTranscript') : t('pastAndPresentFormsWereUsedAccurately')],
        ].map(([label, score, note]) => (
          <View key={label as string} style={{ gap: 5 }}>
            <SkillBar label={tPhrase(label as string)} score={score as number} />
            <AppText variant="caption" color="secondary">{note}</AppText>
          </View>
        ))}
      </Card>
      <Card>
        <AppText variant="h4">{t('usefulVocabulary')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label="confident" onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: 'v-confident' })} />
          <Chip label="although" onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: 'v-although' })} />
          <Chip label="schedule" onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: 'v-schedule' })} />
        </View>
        <AppText variant="h4">{t('nextImprovements')}</AppText>
        <AppText color="secondary">{t('copy1AddAReasonToEachAnswer')}</AppText>
        <AppText color="secondary">{t('copy2PractisePoliteRequestIntonationInPronunciation')}</AppText>
      </Card>
      <Button title={showTranscript ? t('hideTranscript') : t('showTranscriptAndReplay')} variant="secondary"
        onPress={() => setShowTranscript((v) => !v)} />
      {showTranscript ? (
        <>
          <SamplePlayer title={t('sessionReplay')} durationSeconds={Math.max(20, durationSeconds)}
            transcript={transcript} showTranscript />
        </>
      ) : null}
    </Page>
  );
}

/* ---------------- D4–D7 live voice (API mode) ----------------
   Real session: consent + server quota gate (D4) -> microphone first,
   then session create + WebSocket stream (D5) -> poll server result
   (D6) -> server duration/transcript/quota (D7). No local scores, no
   local XP/quota decisions; pronunciation is honestly not assessed. */

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function formatMinutesSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s} seconds`;
  return `${Math.floor(s / 60)} min ${s % 60} sec`;
}

export function LiveVoiceReadyScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const gate = useAsync(async () => {
    const [consent, quotaSeconds, availability] = await Promise.all([
      getRecordingConsent(),
      getVoiceQuotaAvailableSeconds(),
      getVoiceAvailability().catch(() => null),
    ]);
    return { consent, quotaSeconds, availability };
  }, []);
  const [consentOverride, setConsentOverride] = useState<boolean | null>(null);
  const [granting, setGranting] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);
  const support = voiceLiveSupport();
  const consentGranted = consentOverride ?? gate.data?.consent.granted ?? false;
  const quotaSeconds = gate.data?.quotaSeconds ?? null;
  const quotaEnough = quotaSeconds !== null && quotaSeconds >= VOICE_MIN_SESSION_SECONDS;
  const requestedSeconds = setup.durationMinutes * 60;
  const capped = quotaSeconds !== null && quotaSeconds < requestedSeconds;
  const providerReady = gate.data?.availability?.available ?? false;
  const canStart = Boolean(scenario.data) && support.supported && consentGranted && quotaEnough && providerReady && !gate.loading;
  // PF08-R: the disabled Start button says why, even when the reason
  // card is below the fold.
  const startLabel = gate.loading ? t('checkingConsentAndMinutes')
    : !support.supported ? t('voiceUnavailableHere872F')
    : !providerReady && gate.data ? t('voiceTutorUnavailable6A4B')
    : !consentGranted && gate.data ? t('agreeBelowToStart')
    : !quotaEnough && gate.data ? t('notEnoughVoiceMinutes')
    : 'Start speaking';

  const agree = async () => {
    if (!gate.data || granting) return;
    setGranting(true);
    setGrantError(null);
    try {
      const updated = await grantRecordingConsent(gate.data.consent.policyVersion);
      setConsentOverride(updated.granted);
    } catch (e) {
      setGrantError(voiceErrorMessage(e));
    } finally {
      setGranting(false);
    }
  };

  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title={startLabel} icon="mic"
          disabled={!canStart} loading={gate.loading}
          onPress={() => nav.navigate({ name: 'VoiceActive', setup })} />
        <Button title={t('useTextInstead')} variant="secondary"
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
      </View>
    )}>
      <ScreenHeader title={t('voiceSession')} subtitle={t('readyWhenYouAreC52C')} onBack={nav.goBack} eyebrow={t('aIVOICETUTORLIVE')} />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Badge label={!support.supported ? t('voiceUnavailableHere')
          : gate.loading ? t('checkingCDA2')
          : providerReady ? t('leriIsReady') : t('voiceTutorUnavailable')} tone="white" />
        <LeriVoiceHero size={154} active={false} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>{scenario.data?.title ?? t('loadingScenario')}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>{scenario.data?.objective}</AppText>
        <Waveform active={false} dark />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Illustration variant="coffee" width={72} height={56} radius={18} />
          <SpeechBubble text={providerReady || gate.loading
            ? t('tapStartAndJustTalkMistakesAre')
            : t('voiceIsUnavailableRightNowTextPractice')} />
        </View>
      </Card>

      {!support.supported ? (
        <Banner tone="warning" icon="phone-portrait-outline" title={t('liveVoiceNotSupportedOnThisDevice')}
          body={support.reason ?? undefined}
          actionLabel={t('useTextConversation')}
          onAction={() => nav.navigate({ name: 'TextConversation', setup })} />
      ) : null}
      {gate.error ? (
        <ErrorState message={gate.error} onRetry={gate.retry} />
      ) : null}
      {support.supported && gate.data && !providerReady ? (
        <Banner tone="warning" icon="cloud-offline-outline" title={t('voiceTutorUnavailableRightNow')}
          body={gate.data.availability?.reason === 'budget_exhausted'
            ? t('voicePracticeIsPausedForTodayDaily93F6')
            : t('theVoiceTutorIsNotConfiguredOr')}
          actionLabel={t('useTextConversation')}
          onAction={() => nav.navigate({ name: 'TextConversation', setup })} />
      ) : null}
      {support.supported && gate.data && !consentGranted ? (
        <Card>
          <AppText variant="h4">{t('beforeYourFirstVoiceSession')}</AppText>
          <AppText color="secondary">{tPhrase(gate.data.consent.policyText)}</AppText>
          <AppText variant="caption" color="tertiary">
            {t('policy')} {gate.data.consent.policyVersion}{t('nothingIsCapturedUntilYouTapStart')} </AppText>
          {grantError ? <Banner tone="danger" title={t('consentWasNotSaved')} body={grantError} /> : null}
          <Button title={t('iAgreeEnableVoice')} icon="shield-checkmark-outline" loading={granting} onPress={agree} />
        </Card>
      ) : null}
      {quotaSeconds !== null && !quotaEnough ? (
        <Banner tone="warning" icon="time-outline" title={t('notEnoughVoiceMinutes')}
          body={t('youHaveLeftThisPeriodALive', { v0: formatMinutesSeconds(quotaSeconds), v1: formatMinutesSeconds(VOICE_MIN_SESSION_SECONDS) })}
          actionLabel={t('seeUsage')} onAction={() => nav.navigate({ name: 'UsageQuota' })} />
      ) : null}
      {capped && quotaEnough ? (
        <Banner tone="info" icon="time-outline" title={t('sessionCappedByRemainingMinutes')}
          body={t('youAskedForMinutesButHaveLeft', { v0: setup.durationMinutes, v1: formatMinutesSeconds(quotaSeconds ?? 0) })} />
      ) : null}

      <Card>
        <ListRow icon="mic-outline" title={t('microphone')}
          subtitle={support.supported
            ? Platform.OS === 'web'
              ? t('yourBrowserWillAskForMicrophonePermission')
              : t('yourPhoneWillAskForMicrophonePermission')
            : t('voiceCannotCaptureAudioInThisBuild')} />
        <ListRow icon="headset-outline" title={t('audioDevice')} subtitle={t('defaultOutputHeadphonesRecommendedSoLeriDoes')} />
        <ListRow icon="time-outline" title={t('sessionLength')}
          subtitle={t('minutesCorrections', { v0: setup.durationMinutes, v1: setup.difficulty, v2: setup.correction })} />
        <ListRow icon="pie-chart-outline" title={t('voiceMinutesLeftServer')}
          subtitle={gate.loading ? t('checkingWithTheServer')
            : quotaSeconds === null ? t('theServerDidNotReportRemainingMinutes')
            : t('thisPeriod', { v0: formatMinutesSeconds(quotaSeconds) })} />
      </Card>
      <Banner tone="info" icon="shield-checkmark-outline" title={t('privacy')}
        body={t('audioIsStreamedToTheTutorProvider')} />
    </Page>
  );
}

interface LiveTurn { speaker: 'learner' | 'tutor'; text: string; final: boolean }

export function LiveVoiceActiveScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const { state } = useApp();
  const { theme } = useTheme();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const [phase, setPhase] = useState<'starting' | 'live' | 'ending' | 'failed'>('starting');
  const [statusLine, setStatusLine] = useState(t('askingForYourMicrophone'));
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [tutorSpeaking, setTutorSpeaking] = useState(false);
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [showTranscript, setShowTranscript] = useState(state.accessibility.captions);
  const [elapsed, setElapsed] = useState(0);
  const [reservedSeconds, setReservedSeconds] = useState(setup.durationMinutes * 60);
  const [wrapUpLeft, setWrapUpLeft] = useState<number | null>(null);
  const [idleWarned, setIdleWarned] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [voiceLevel, setVoiceLevel] = useState(0);

  const clientRef = useRef<VoiceLiveClient | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const idempotencyKeyRef = useRef<string>(newIdempotencyKey());
  const startedAtRef = useRef<number | null>(null);
  const endedRef = useRef(false);
  const navigatedRef = useRef(false);
  const turnsRef = useRef<LiveTurn[]>([]);
  turnsRef.current = turns;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const goProcessing = (durationSeconds: number) => {
    if (navigatedRef.current || !sessionIdRef.current) return;
    navigatedRef.current = true;
    const transcript = turnsRef.current
      .map((t) => `${t.speaker === 'learner' ? 'You' : 'Leri'}: ${t.text.trim()}`)
      .join('\n');
    nav.replace({
      name: 'VoiceProcessing', setup, transcript,
      durationSeconds, sessionId: sessionIdRef.current,
    });
  };
  const goProcessingRef = useRef(goProcessing);
  goProcessingRef.current = goProcessing;

  useEffect(() => {
    if (phase !== 'live' && phase !== 'ending') return;
    const id = setInterval(() => {
      if (startedAtRef.current) {
        setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }
    }, 500);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    let cancelled = false;
    endedRef.current = false;
    navigatedRef.current = false;
    sessionIdRef.current = null;
    startedAtRef.current = null;
    setPhase('starting');
    setError(null);
    setTurns([]);
    setElapsed(0);
    setWrapUpLeft(null);
    setIdleWarned(false);
    setMuted(false);
    setTutorSpeaking(false);
    setStatusLine(t('askingForYourMicrophone'));

    const client = new VoiceLiveClient({
      onEvent: (event) => {
        if (cancelled) return;
        switch (event.type) {
          case 'session_active':
            startedAtRef.current = Date.now();
            if (event.reservedSeconds > 0) setReservedSeconds(event.reservedSeconds);
            setPhase('live');
            setStatusLine(t('liveLeriCanHearYouSayHello'));
            break;
          case 'transcript':
            setIdleWarned(false);
            setTurns((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === event.speaker && !last.final) {
                const next = [...prev];
                next[next.length - 1] = { ...last, text: last.text + event.text, final: event.final };
                return next;
              }
              return [...prev, { speaker: event.speaker, text: event.text, final: event.final }];
            });
            break;
          case 'tutor_speaking':
            setTutorSpeaking(true);
            setStatusLine(t('leriIsSpeakingTalkAnyTimeTo'));
            break;
          case 'interrupted':
            setTutorSpeaking(false);
            setStatusLine(t('youInterruptedLeriStoppedToListen'));
            break;
          case 'turn_complete':
            setTutorSpeaking(false);
            setTurns((prev) => prev.map((t) => ({ ...t, final: true })));
            if (phaseRef.current === 'live') setStatusLine(t('yourTurnLeriIsListening'));
            break;
          case 'wrap_up':
            setWrapUpLeft(event.secondsLeft);
            break;
          case 'idle_warning':
            setIdleWarned(true);
            break;
          case 'error':
            setError(t('theVoiceTutorHitAProblemThe'));
            break;
          case 'session_ended': {
            endedRef.current = true;
            setTutorSpeaking(false);
            setPhase('ending');
            setStatusLine(voiceEndReasonLabel(event.reason));
            const settled = event.settledSeconds;
            // Brief pause so the last tutor audio already received can play.
            setTimeout(() => { if (!cancelled) goProcessingRef.current(settled); }, 900);
            break;
          }
        }
      },
      onLevel: ({ input, output }) => {
        if (!cancelled) setVoiceLevel(Math.max(input, output));
      },
      onInterruption: (reason) => {
        if (cancelled) return;
        if (reason === 'focus_loss') {
          setStatusLine(t('interruptedByACallOrAnotherApp'));
        } else if (reason === 'noisy') {
          setStatusLine(t('headphonesDisconnectedAudioMovedToTheSpeaker'));
        } else {
          setStatusLine(t('audioDeviceChangedSessionContinues'));
        }
      },
      onClose: ({ ended }) => {
        if (cancelled || ended || endedRef.current) return;
        if (sessionIdRef.current && startedAtRef.current) {
          // Connection dropped mid-session: the server settles what was
          // used; fetch the authoritative result instead of guessing.
          setError(t('theConnectionDroppedFetchingTheSessionResult'));
          goProcessingRef.current(elapsed);
        }
      },
    });
    clientRef.current = client;

    (async () => {
      try {
        // Microphone first: a denied permission must not reserve quota.
        await client.acquireMicrophone();
        if (cancelled) { client.dispose(); return; }
        setStatusLine(t('startingYourSession'));
        const created = await createVoiceSession({
          difficulty: setup.difficulty,
          correctionStyle: toVoiceCorrectionStyle(setup.correction),
          requestedSeconds: setup.durationMinutes * 60,
          idempotencyKey: idempotencyKeyRef.current,
          modeId: setup.modeId,
          scenarioId: setup.scenarioId,
          style: setup.style,
          voicePersona: setup.voice,
          accent: setup.accent,
        });
        if (cancelled) { client.dispose(); return; }
        sessionIdRef.current = created.sessionId;
        setReservedSeconds(created.reservedSeconds);
        setStatusLine(t('connectingToLeri'));
        await client.connect(created);
        if (cancelled) { client.dispose(); return; }
        trackAnalyticsEvent('voice_started', { source: 'voice' });
      } catch (e) {
        if (cancelled) { client.dispose(); return; }
        // A replayed session that already ran has no fresh token; the
        // next manual retry must be a genuinely new session.
        if (e instanceof RepositoryError && e.code === 'SESSION_ALREADY_ACTIVE') {
          idempotencyKeyRef.current = newIdempotencyKey();
        }
        setError(voiceErrorMessage(e));
        setPhase('failed');
        setStatusLine(t('sessionDidNotStartNoMinutesWere'));
        client.dispose();
      }
    })();

    return () => {
      cancelled = true;
      if (!endedRef.current && phaseRef.current === 'live') client.end();
      client.dispose();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const toggleMute = () => {
    if (phase !== 'live') return;
    const next = !muted;
    setMuted(next);
    clientRef.current?.setMuted(next);
    setStatusLine(next ? t('youAreMutedLeriCannotHearYou') : t('unmutedLeriCanHearYouAgain'));
  };

  const end = () => {
    if (phase === 'ending') return;
    if (phase === 'failed' || phase === 'starting') {
      nav.goBack();
      return;
    }
    setPhase('ending');
    setStatusLine(t('endingTheSession'));
    clientRef.current?.end();
    // If session_ended never arrives, still fetch the server result.
    setTimeout(() => goProcessingRef.current(elapsed), 6000);
  };

  const remaining = Math.max(0, reservedSeconds - elapsed);
  const active = phase === 'live' && !muted;

  return (
    <Page dark gap={10} footer={(
      <View style={{ gap: 8 }}>
        {phase === 'failed' ? (
          <View style={{ gap: 10 }}>
            <Button title={t('tryAgain')} icon="refresh-outline" onPress={() => setAttempt((a) => a + 1)} />
            <Button title={t('useTextInstead')} variant="secondary"
              onPress={() => nav.replace({ name: 'TextConversation', setup })} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
            <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
              accessibilityLabel={showTranscript ? t('hideTranscript') : t('showTranscript')}
              style={({ pressed }) => ({
                width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
                backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
                opacity: pressed ? 0.8 : 1,
              })}>
              <Ionicons name="chatbubbles-outline" size={23} color="#FFFFFF" />
            </Pressable>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Pressable onPress={toggleMute} accessibilityRole="button" disabled={phase !== 'live'}
                accessibilityLabel={muted ? t('unmuteMicrophone') : t('muteMicrophone')}
                style={({ pressed }) => ({ opacity: phase !== 'live' ? 0.5 : pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] })}>
                <Gradient colors={muted ? ['#8B7FE8', '#6D28D9'] : ['#FF7A59', '#FF4D3D', '#E93D30']} direction="diagonal"
                  style={{
                    width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center',
                    borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.glow,
                  }}>
                  <View style={{ position: 'absolute', top: 8, left: 15, width: 28, height: 12, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.45)', transform: [{ rotate: '-18deg' }] }} />
                  <Ionicons name={muted ? 'mic-off' : 'mic'} size={34} color="#FFFFFF" />
                </Gradient>
              </Pressable>
              <AppText variant="caption" color="#C9C2E8">
                {phase === 'starting' ? t('connecting182E') : muted ? t('mutedTapToUnmute') : t('listeningTapToMute')}
              </AppText>
            </View>
            <Pressable onPress={end} accessibilityRole="button" accessibilityLabel={t('endSession')}
              style={({ pressed }) => ({
                width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
                backgroundColor: 'rgba(255,77,61,0.22)', borderWidth: 1, borderColor: 'rgba(255,122,89,0.55)',
                opacity: pressed ? 0.8 : 1,
              })}>
              <Ionicons name="call" size={23} color="#FFB4A2" style={{ transform: [{ rotate: '135deg' }] }} />
            </Pressable>
          </View>
        )}
      </View>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={end} accessibilityRole="button" accessibilityLabel={t('endSessionAndGoBack')}
          style={({ pressed }) => ({
            width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1,
          })}>
          <Ionicons name="chevron-back" size={21} color="#FFFFFF" />
        </Pressable>
        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
          borderRadius: 999, paddingHorizontal: 15, paddingVertical: 9,
        }}>
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>{t('aIVoiceTutor')}</AppText>
          <View style={{
            width: 8, height: 8, borderRadius: 4,
            backgroundColor: phase === 'live' ? '#3ED6A4' : phase === 'failed' ? '#FF7A59' : '#FFC24D',
          }} />
          <AppText variant="caption" color="#A7F3D0" style={{ fontWeight: '800' }}>
            {phase === 'live' ? t('live') : phase === 'starting' ? t('connecting') : phase === 'ending' ? t('ending') : t('notStarted')}
          </AppText>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
          accessibilityLabel={showTranscript ? t('hideTranscript') : t('showTranscript')}
          style={({ pressed }) => ({
            width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1,
          })}>
          <Ionicons name="chatbubbles-outline" size={21} color="#FFFFFF" />
        </Pressable>
      </View>

      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 24, padding: 11,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <Illustration variant="coffee" width={46} height={46} radius={23} />
        <View style={{ flex: 1, gap: 1 }}>
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>{t('leriAITutor')}</AppText>
          <AppText variant="caption" color="#C9C2E8">
            {scenario.data?.title ?? 'Voice session'} · {setup.difficulty} {t('friendlyEncouraging')} </AppText>
        </View>
        <Ionicons name="pulse" size={24} color="#FF7A59" />
      </View>

      <View style={{ alignItems: 'center', gap: 4 }}>
        <LeriVoiceHero size={180} active={active || tutorSpeaking} />
        <Waveform active={active || tutorSpeaking} dark bars={34} height={34} />
        <AppText variant="bodyMedium" color="#E9E2FF" style={{ fontWeight: '800' }}>
          {formatClock(elapsed)} / {formatClock(reservedSeconds)}
        </AppText>
        <AppText variant="caption" color="#9890C4" style={{ textAlign: 'center' }}>
          {statusLine}
        </AppText>
        {phase === 'live' ? (
          <View
            accessibilityLabel={t('voiceLevel')}
            style={{
              width: 160, height: 6, borderRadius: 3, overflow: 'hidden',
              backgroundColor: 'rgba(255,255,255,0.14)',
            }}>
            <View style={{
              height: 6, borderRadius: 3, backgroundColor: '#3ED6A4',
              width: `${Math.round(Math.min(1, voiceLevel) * 100)}%`,
            }} />
          </View>
        ) : null}
        {phase === 'live' ? (
          <AppText variant="caption" color="#9890C4">
            {formatMinutesSeconds(remaining)} {t('ofReservedTimeLeftTheServerEnds')} </AppText>
        ) : null}
      </View>

      {wrapUpLeft !== null && phase === 'live' ? (
        <Banner tone="warning" icon="time-outline" title={t('almostOutOfReservedMinutes')}
          body={t('aboutLeftWrapUpYourLastThought', { v0: formatMinutesSeconds(wrapUpLeft) })} />
      ) : null}
      {idleWarned && phase === 'live' ? (
        <Banner tone="warning" icon="mic-off-outline" title={t('stillThere')}
          body={t('noSpeechWasHeardForAWhile')} />
      ) : null}
      {error ? (
        <Banner tone="danger" icon="cloud-offline-outline"
          title={phase === 'failed' ? t('voiceSessionDidNotStart') : t('voiceProblem')}
          body={error} />
      ) : null}

      <View style={{ gap: 10 }}>
        {turns.slice(-4).map((turn, i) => turn.speaker === 'learner' ? (
          <View key={`${i}-${turn.text.slice(0, 12)}`} style={{ alignSelf: 'flex-end', maxWidth: '86%' }}>
            <Gradient colors={['#4F46E5', '#7C3AED', '#C026D3']} direction="diagonal"
              style={{ borderRadius: 22, borderBottomRightRadius: 6, padding: 13, ...theme.shadows.button }}>
              <AppText color="#FFFFFF" variant="bodyMedium">{turn.text.trim()}</AppText>
            </Gradient>
          </View>
        ) : (
          <View key={`${i}-${turn.text.slice(0, 12)}`} style={{ alignSelf: 'flex-start', maxWidth: '88%', gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Illustration variant="coffee" width={26} height={26} radius={13} />
              <AppText variant="caption" color="#C9C2E8" style={{ fontWeight: '800' }}>Leri</AppText>
            </View>
            <View style={{
              backgroundColor: '#FFFFFF', borderRadius: 22, borderBottomLeftRadius: 6, padding: 13,
              ...theme.shadows.floating,
            }}>
              <AppText variant="bodyMedium" color="#211D4D">{turn.text.trim()}</AppText>
              <Ionicons name="volume-high" size={15} color={theme.colors.violet} style={{ marginTop: 7 }} />
            </View>
          </View>
        ))}
        {phase === 'live' && turns.length === 0 ? (
          <AppText color="#C9C2E8" style={{ textAlign: 'center' }}>
            {t('yourWordsAndLeriSRepliesWill')} </AppText>
        ) : null}
      </View>

      {phase !== 'failed' ? (
      <View style={{
        borderRadius: 28, padding: 15, gap: 6,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <AppText variant="caption" color="#C9C2E8">{t('pronunciationScore')}</AppText>
        <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>
          {t('notAssessedYet')} </AppText>
        <AppText variant="caption" color="#9890C4">
          {t('pronunciationScoringIsNotConnectedForLive')} </AppText>
      </View>
      ) : null}

      {showTranscript ? (
        <Card>
          <AppText variant="h4">{t('liveTranscript')}</AppText>
          {turns.length === 0
            ? <AppText color="secondary">{t('nothingTranscribedYet')}</AppText>
            : turns.map((turn, i) => (
              <AppText key={i} color={turn.speaker === 'learner' ? undefined : 'secondary'}>
                <AppText variant="bodyMedium">{turn.speaker === 'learner' ? t('you') : 'Leri'}: </AppText>
                {turn.text.trim()}
              </AppText>
            ))}
        </Card>
      ) : null}
      <AppText variant="caption" color="#9890C4">
        {t('bargeInJustStartTalkingToInterrupt')} </AppText>
    </Page>
  );
}

export function LiveVoiceProcessingScreen({ nav, setup, transcript, durationSeconds, sessionId }:
  ScreenProps & { setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId: string }) {
  const [cancelled, setCancelled] = useState(false);
  const [attempts, setAttempts] = useState(0);
  useEffect(() => {
    if (cancelled) return;
    let alive = true;
    let tries = 0;
    const poll = async () => {
      while (alive && tries < 20) {
        tries += 1;
        setAttempts(tries);
        try {
          const result = await getVoiceSessionResult(sessionId);
          if (!alive) return;
          if (isTerminalVoiceStatus(result.status)) break;
        } catch {
          // Transient: keep polling; the results screen retries honestly.
        }
        await new Promise((resolve) => { setTimeout(resolve, 1000); });
      }
      if (alive) {
        nav.replace({ name: 'VoiceResults', setup, transcript, durationSeconds, sessionId });
      }
    };
    void poll();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cancelled, sessionId]);
  if (cancelled) {
    return (
      <Page footer={<Button title={t('backToAITutor')} onPress={() => nav.resetToTab('tutor')} />}>
        <ScreenHeader title={t('reviewSkipped')} onBack={() => nav.resetToTab('tutor')} />
        <Banner tone="info" title={t('sessionEnded')}
          body={t('theMicrophoneIsOffAndTheServer')} />
        {transcript ? (
          <Card><AppText variant="h4">{t('transcriptFromThisDevice')}</AppText><AppText color="secondary">{transcript}</AppText></Card>
        ) : null}
      </Page>
    );
  }
  return (
    <Page footer={<Button title={t('skipReview')} variant="secondary" onPress={() => setCancelled(true)} />}>
      <Card tone="deep" style={{ alignItems: 'center', gap: 12, paddingVertical: 24, marginTop: 16 }}>
        <LeriVoiceHero size={180} active variant="celebrate" />
        <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>{t('wrappingUpYourSession')}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
          {t('theSessionHasEndedTheMicrophoneIs8E0E')} </AppText>
        <Waveform active={false} dark />
        <View style={{ alignSelf: 'stretch' }}>
          <ProgressBar value={Math.min(90, 25 + attempts * 6)} label={t('fetchingSessionResult')} onDark />
        </View>
        <Illustration variant="celebrate" width={164} height={128} radius={22} bubble={t('almostThere')} />
      </Card>
    </Page>
  );
}

export function LiveVoiceResultsScreen({ nav, setup, durationSeconds, sessionId }:
  ScreenProps & { setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId: string }) {
  const { actions } = useApp();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const result = useAsync(() => getVoiceSessionResult(sessionId), [sessionId]);
  const [showTranscript, setShowTranscript] = useState(true);
  const voiceTrackedFor = useRef<string | null>(null);
  useEffect(() => {
    // Quota changed server-side; refresh app state so usage screens agree.
    void actions.refreshBootstrap().catch(() => undefined);
    // One structured analytics event per finished voice session;
    // duration bucket only — never transcript or audio content.
    if (voiceTrackedFor.current !== sessionId) {
      voiceTrackedFor.current = sessionId;
      trackAnalyticsEvent('voice_completed', {
        durationBucket: durationBucket(durationSeconds),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
  const r = result.data;
  const usedSeconds = r ? (r.settledSeconds ?? r.activeSeconds) : 0;
  const learnerWords = (r?.transcript ?? [])
    .filter((seg) => seg.speaker === 'learner')
    .map((seg) => seg.text).join(' ').split(/\s+/).filter(Boolean).length;
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title={t('practiceAgain')} onPress={() => nav.replace({ name: 'VoiceReady', setup })} />
        <Button title={t('returnHome')} variant="secondary" onPress={() => nav.resetToTab('home')} />
      </View>
    )}>
      <ScreenHeader title={t('sessionResults')}
        subtitle={t('durationTranscriptAndMinutesFromYourSession')}
        onBack={() => nav.resetToTab('tutor')} eyebrow={t('gREATJOB')} />
      {result.loading ? <LoadingList count={2} />
        : result.error || !r ? (
          <ErrorState message={result.error ?? t('theSessionResultCouldNotBeLoaded')} onRetry={result.retry} />
        ) : (
          <>
            <Confetti />
            <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={140} bubble={t('greatJob')}
              title={formatClock(usedSeconds)}
              subtitle={t('wordsSpokenByYou', { v0: scenario.data?.title ?? t('voiceSession'), v1: learnerWords })}>
              <AppText variant="caption" color="#EDE9FF">{voiceEndReasonLabel(r.endReason)}</AppText>
              {r.quotaAvailableSeconds !== null ? (
                <Badge label={t('voiceLeft', { v0: formatMinutesSeconds(r.quotaAvailableSeconds) })} tone="white" />
              ) : null}
            </HeroCard>
            {!isTerminalVoiceStatus(r.status) ? (
              <Banner tone="warning" icon="hourglass-outline" title={t('serverIsStillClosingThisSession')}
                body={t('statusMinutesBelowMayStillChangeCheck', { v0: r.status })}
                actionLabel={t('checkAgain')} onAction={result.retry} />
            ) : null}
            <Card>
              <ListRow icon="time-outline" title={t('minutesUsed')}
                subtitle={t('countedByTheServer', { v0: formatMinutesSeconds(usedSeconds) })} />
              <ListRow icon="pie-chart-outline" title={t('reservedReturned')}
                subtitle={t('reserved', { v0: formatMinutesSeconds(r.reservedSeconds) })
                  + (r.releasedSeconds !== null ? t('returnedUnused', { v0: formatMinutesSeconds(r.releasedSeconds) }) : '')} />
              <ListRow icon="star-outline" title={t('xPEarned')}
                subtitle={r.xpEarned > 0
                  ? t('xPForThisSession', { v0: r.xpEarned })
                  : t('noXPVoiceXP10NeedsA')} />
              <ListRow icon="wallet-outline" title={t('voiceMinutesRemaining')}
                subtitle={r.quotaAvailableSeconds === null
                  ? t('notReportedByTheServer')
                  : t('thisPeriod', { v0: formatMinutesSeconds(r.quotaAvailableSeconds) })
                    + (r.quotaResetDate ? t('resets', { v0: r.quotaResetDate }) : '')} />
            </Card>
            <Banner tone="info" icon="mic-outline" title={t('pronunciationNotAssessedYet')}
              body={t('liveSessionsDoNotHavePronunciationScoring')} />
            <Button title={showTranscript ? t('hideTranscript') : t('showTranscript')} variant="secondary"
              onPress={() => setShowTranscript((v) => !v)} />
            {showTranscript ? (
              <Card>
                <AppText variant="h4">{t('transcript')}</AppText>
                {r.transcript.length === 0
                  ? <AppText color="secondary">{t('noTranscriptWasStoredForThisSession')}</AppText>
                  : r.transcript.map((seg, i) => (
                    <AppText key={i} color={seg.speaker === 'learner' ? undefined : 'secondary'}>
                      <AppText variant="bodyMedium">{seg.speaker === 'learner' ? t('you') : 'Leri'}: </AppText>
                      {seg.text}
                    </AppText>
                  ))}
              </Card>
            ) : null}
          </>
        )}
    </Page>
  );
}


/* D4–D7 entry points: real live session in API mode, labelled
   simulation in demo mode. Processing/results without a server
   session id only occur in demo/catalog flows. */
export function VoiceReadyScreen(props: ScreenProps & { setup: ConversationSetup }) {
  return DEMO_MODE ? <DemoVoiceReadyScreen {...props} /> : <LiveVoiceReadyScreen {...props} />;
}

export function VoiceActiveScreen(props: ScreenProps & { setup: ConversationSetup }) {
  return DEMO_MODE ? <DemoVoiceActiveScreen {...props} /> : <LiveVoiceActiveScreen {...props} />;
}

export function VoiceProcessingScreen(props: ScreenProps & {
  setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId?: string;
}) {
  return !DEMO_MODE && props.sessionId
    ? <LiveVoiceProcessingScreen {...props} sessionId={props.sessionId} />
    : <DemoVoiceProcessingScreen {...props} />;
}

export function VoiceResultsScreen(props: ScreenProps & {
  setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId?: string;
}) {
  return !DEMO_MODE && props.sessionId
    ? <LiveVoiceResultsScreen {...props} sessionId={props.sessionId} />
    : <DemoVoiceResultsScreen {...props} />;
}

/* ---------------- D8 Roleplay ---------------- */
export function RoleplayScreen({ nav, scenarioId }: ScreenProps & { scenarioId: string }) {
  const { state, actions } = useApp();
  const scenario = useAsync(() => repository.getScenario(scenarioId), [scenarioId]);
  const [showHints, setShowHints] = useState(false);
  const [exitConfirm, setExitConfirm] = useState(false);
  const [restartKey, setRestartKey] = useState(0);
  if (scenario.loading) return <Page><ScreenHeader title={t('roleplay')} onBack={nav.goBack} /><LoadingList /></Page>;
  if (scenario.error || !scenario.data) return <Page><ScreenHeader title={t('roleplay')} onBack={nav.goBack} /><ErrorState message={scenario.error ?? t('scenarioNotFound')} onRetry={scenario.retry} /></Page>;
  const s = scenario.data;
  const setup = {
    ...defaultSetup(s.modeId, s.id),
    difficulty: defaultTutorDifficulty(
      state.user.estimatedLevel, state.learningPrefs.difficulty,
      Boolean(state.learningPrefs.difficultyChosen),
    ) as ConversationSetup['difficulty'],
    accent: state.learningPrefs.targetAccent,
    correction: state.learningPrefs.correctionStyle,
  };
  return (
    <Page key={restartKey} footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('textRoleplay')} variant="secondary" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
        <Button title={t('voiceRoleplay')} icon="mic-outline" style={{ flex: 1.3 }}
          onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
      </View>
    )}>
      <ScreenHeader title={s.title} subtitle={t('roleplayA0B3', { v0: s.level })} onBack={() => setExitConfirm(true)} />
      <HeroCard variant="compact" illustration="cafe" minHeight={140} title={s.context}
        subtitle={t('youTutor', { v0: s.learnerRole, v1: s.tutorRole })} />
      <Card tone="soft">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile icon="flag-outline" size={46} toneKey="objective" />
          <AppText variant="h4">{t('yourObjective')}</AppText>
        </View>
        <AppText color="secondary">{s.objective}</AppText>
        <SpeechBubble text={`“${s.openingLine}”`} />
      </Card>
      <Button title={showHints ? t('hideHints') : t('showHints')} variant="secondary"
        onPress={() => setShowHints((v) => !v)} />
      {showHints ? (
        <Card>
          {s.hints.map((hint) => <AppText key={hint} color="secondary">• {hint}</AppText>)}
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('restart')} variant="secondary" icon="refresh-outline" style={{ flex: 1 }}
          onPress={() => { setRestartKey((k) => k + 1); setShowHints(false); actions.showToast(t('roleplayReset'), 'info'); }} />
        <Button title={t('exit')} variant="secondary" icon="exit-outline" style={{ flex: 1 }} onPress={() => setExitConfirm(true)} />
      </View>
      <Dialog visible={exitConfirm} title={t('exitRoleplay')}
        body={t('progressInThisScenarioPreviewWillBe')}
        confirmLabel={t('exit')} cancelLabel={t('stay')} destructive
        onConfirm={() => { setExitConfirm(false); nav.goBack(); }}
        onCancel={() => setExitConfirm(false)} />
    </Page>
  );
}

/* ---------------- D9 Pronunciation ---------------- */
/**
 * Real pronunciation practice: listen to the model phrase (TTS,
 * cached on device), record your voice (finite PCM16 16 kHz, 30 s
 * cap) and get the server's Azure score per word. Typed word-match
 * stays as a labelled fallback for no-microphone situations — it is
 * never presented as a pronunciation score. Demo mode has no server
 * audio and says so; iOS/Expo Go cannot record and say so.
 */
export function PronunciationScreen({ nav, phrase: vocabPhrase, focus: vocabFocus, level }: ScreenProps & { phrase?: string; focus?: string; level?: string }) {
  const { state, actions } = useApp();
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState('');
  const [typedResult, setTypedResult] = useState<{ score: number; note: string } | null>(null);
  const [speechResult, setSpeechResult] = useState<PronunciationResult | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [assessing, setAssessing] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const recorderRef = useRef<FiniteSpeechRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const remotePhrases = useAsync(() => repository.listPronunciationPhrases(), []);
  // M1: a bounded set at the requested level (course/estimated),
  // not the whole 100+ phrase bank.
  const setLevel = level ?? state.user.estimatedLevel;
  const sortedRemote = pronunciationSet(remotePhrases.data ?? [], setLevel, 20);
  // PF11: arriving from a vocabulary word practises THAT sentence
  // first, not an unrelated phrase.
  const phrases = vocabPhrase
    ? [{ id: 'vocab-phrase', phrase: vocabPhrase, focus: vocabFocus ?? t('sayItClearlyWordByWord'), level: undefined },
      ...sortedRemote.filter((p) => p.phrase !== vocabPhrase)]
    : sortedRemote;
  const phrase = phrases[Math.min(index, Math.max(0, phrases.length - 1))];
  const support = speechSupport();

  const stopTimer = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  };
  // Leaving the screen must never leave the microphone live.
  useEffect(() => () => {
    stopTimer();
    recorderRef.current?.cancel();
    recorderRef.current = null;
  }, []);

  const resetPhraseState = () => {
    stopTimer();
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
    setAssessing(false);
    setSpeechResult(null);
    setSpeechError(null);
    setTruncated(false);
    setTypedResult(null);
    setAttempt('');
  };

  const assessGate = useSpeechConsentGate('pronunciation', (message) => {
    setAssessing(false);
    setSpeechError(message);
  }, () => setAssessing(false));

  const assessRecording = async (recordingData: FiniteRecording) => {
    if (!phrase) return;
    setTruncated(recordingData.truncated);
    if (!recordingData.longEnough) {
      setSpeechError(t('speechTooShort'));
      return;
    }
    setAssessing(true);
    setSpeechError(null);
    // Consent retry reuses this exact recording — no re-recording.
    await assessGate.run(async () => {
      const result = await assessPronunciation({
        // Only bank phrases have a server slug; a vocabulary sentence
        // is assessed by reference text.
        phraseId: phrase.id !== 'vocab-phrase' && !DEMO_MODE ? phrase.id : undefined,
        referenceText: phrase.phrase,
        pcm: recordingData.pcm,
      });
      setSpeechResult(result);
      setAssessing(false);
      if (result.pronScore >= 60) { actions.bumpSkill('pronunciation', 1); actions.addXp(5, 1); }
    });
  };

  const startRecording = async () => {
    if (recording || assessing) return;
    setSpeechError(null);
    setSpeechResult(null);
    let recorder: FiniteSpeechRecorder;
    try {
      recorder = createSpeechRecorder();
    } catch (e) {
      setSpeechError(e instanceof Error ? e.message : t('speechGenericError'));
      return;
    }
    recorderRef.current = recorder;
    recorder.onInterrupted = () => {
      stopTimer();
      setRecording(false);
      recorderRef.current = null;
      setSpeechError(t('speechRecordingInterrupted'));
    };
    recorder.onCapReached = (recordingData) => {
      stopTimer();
      setRecording(false);
      recorderRef.current = null;
      void assessRecording(recordingData);
    };
    try {
      await recorder.start();
    } catch (e) {
      recorderRef.current = null;
      setSpeechError(e instanceof VoiceAudioError || e instanceof Error
        ? e.message : t('speechGenericError'));
      return;
    }
    setRecording(true);
    setRecordSeconds(0);
    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      setRecordSeconds(Math.min(30, Math.floor((Date.now() - startedAt) / 1000)));
    }, 250);
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    stopTimer();
    setRecording(false);
    recorderRef.current = null;
    void assessRecording(recorder.stop());
  };

  const checkTyped = () => {
    if (!attempt.trim() || !phrase) { actions.showToast(t('typeThePhraseAsYouWouldSay'), 'error'); return; }
    const score = typedPhraseScore(phrase.phrase, attempt);
    setTypedResult({ score, note: pronunciationTypedCopy(score, phrase.focus).note });
    if (score >= 60) { actions.bumpSkill('pronunciation', 1); actions.addXp(5, 1); }
  };

  if (!DEMO_MODE && remotePhrases.loading) {
    return <Page><ScreenHeader title={t('pronunciationPractice')} onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  }
  if (!phrase) {
    return (
      <Page>
        <ScreenHeader title={t('pronunciationPractice')} onBack={nav.goBack} />
        <ErrorState message={remotePhrases.error ?? t('noPronunciationPhrasesAreAvailableYet')} onRetry={remotePhrases.retry} />
      </Page>
    );
  }

  const wordErrorLabel = (errorType?: string): string | null => {
    switch ((errorType ?? '').toLowerCase()) {
      case 'omission': return t('speechErrorOmission');
      case 'insertion': return t('speechErrorInsertion');
      case 'mispronunciation': return t('speechErrorMispronunciation');
      default: return null;
    }
  };

  return (
    <Page footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('previousPhrase')} variant="secondary" disabled={index === 0 || recording || assessing} style={{ flex: 1 }}
          onPress={() => { resetPhraseState(); setIndex((i) => i - 1); }} />
        <Button title={index === phrases.length - 1 ? t('finish') : t('nextPhrase')} disabled={recording || assessing} style={{ flex: 1 }}
          onPress={() => {
            if (index === phrases.length - 1) { actions.showToast(t('typedPronunciationSetComplete')); nav.goBack(); }
            else { resetPhraseState(); setIndex((i) => i + 1); }
          }} />
      </View>
    )}>
      <ScreenHeader title={t('pronunciationPractice')}
        subtitle={t('phraseOfTypedWordMatch', { v0: index + 1, v1: phrases.length, v2: phrase.level ? ` · ${phrase.level}` : '' })}
        onBack={nav.goBack} />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 14, gap: 6 }}>
        <LeriVoiceHero size={118} active={recording || !!speechResult} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>“{phrase.phrase}”</AppText>
        <AppText color="#D8CCFF">{t('focus')} {tPhrase(phrase.focus)}</AppText>
        <Waveform active={recording} dark height={38} />
      </Card>

      {/* Audit 69 M2: the record CTA sits beside Listen in the first
          viewport — never in a card below the fold. When recording is
          unavailable it stays visible but honestly disabled, with the
          reason as the single caption line underneath. */}
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <ListenButton text={phrase.phrase} label={t('speechListenModel')} variant="secondary" size="large" />
        </View>
        <View style={{ flex: 1.15 }}>
          {recording ? (
            <Button title={t('speechRecordStop')} icon="stop-circle-outline" onPress={stopRecording} />
          ) : (
            <Button title={assessing ? t('speechAssessing') : t('speechRecordStart')}
              icon="mic" loading={assessing}
              disabled={assessing || !support.recording}
              onPress={() => void startRecording()} />
          )}
        </View>
      </View>
      {support.recording ? (
        <AppText variant="caption" color="tertiary">{t('speechRecordHint')}</AppText>
      ) : null}
      {recording ? (
        <Banner tone="warning" icon="mic" title={t('speechRecording')}
          body={t('speechRecordingSeconds', { v0: recordSeconds })} />
      ) : null}
      {truncated ? <AppText variant="caption" color="secondary">{t('speechTruncated30')}</AppText> : null}
      {speechError ? (
        <Banner tone="warning" icon="alert-circle-outline" title={speechError} />
      ) : null}

      {speechResult ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <CircularProgress value={Math.round(speechResult.pronScore)} size={96}
              label={`${Math.round(speechResult.pronScore)}`} sublabel="/ 100" />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="h4">{t('speechScoreOverall', { v0: Math.round(speechResult.pronScore) })}</AppText>
              {speechResult.recognizedText ? (
                <AppText color="secondary">{t('speechRecognized', { v0: speechResult.recognizedText })}</AppText>
              ) : null}
            </View>
            <Illustration variant="celebrate" width={84} height={64} radius={18} />
          </View>
          <SkillBar label={t('speechScoreAccuracy')} score={Math.round(speechResult.accuracyScore)} />
          <SkillBar label={t('speechScoreFluency')} score={Math.round(speechResult.fluencyScore)} />
          <SkillBar label={t('speechScoreCompleteness')} score={Math.round(speechResult.completenessScore)} />
          {typeof speechResult.prosodyScore === 'number' ? (
            <SkillBar label={t('speechScoreProsody')} score={Math.round(speechResult.prosodyScore)} />
          ) : null}
          {speechResult.words.length ? (
            <View style={{ gap: 6 }}>
              <AppText variant="h4">{t('speechWordScores')}</AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {speechResult.words.map((word, i) => {
                  const errorLabel = wordErrorLabel(word.errorType);
                  return (
                    <Chip key={`${word.word}-${i}`}
                      label={`${word.word} ${Math.round(word.accuracyScore)}${errorLabel ? ` · ${errorLabel}` : ''}`}
                      selected={!errorLabel && word.accuracyScore >= 60} />
                  );
                })}
              </View>
            </View>
          ) : null}
          <AppText variant="caption" color="tertiary">{t('noAccentIsBetterTheGoalIs')}</AppText>
        </Card>
      ) : null}

      <Banner tone="info" title={t('speechTypedFallbackTitle')}
        body={t('speechTypedFallbackBody')} />
      <Field label={t('yourAttemptTyped')} value={attempt} onChangeText={setAttempt}
        placeholder={t('typeThePhrase')} multiline />
      <Button title={t('checkWordMatch')} icon="text-outline" disabled={!attempt.trim()} onPress={checkTyped} />
      {typedResult ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <CircularProgress value={typedResult.score} size={96} label={`${typedResult.score}`} sublabel={t('wordMatch')} />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="h4">{t('wordMatch76DC')}</AppText>
              <AppText color="secondary">{pronunciationTypedCopy(typedResult.score, phrase.focus).headline}</AppText>
            </View>
            <Illustration variant="celebrate" width={84} height={64} radius={18} />
          </View>
          <AppText color="secondary">{typedResult.note}</AppText>
          <AppText variant="caption" color="tertiary">{t('noAccentIsBetterTheGoalIs')}</AppText>
        </Card>
      ) : null}
      {assessGate.dialog}
    </Page>
  );
}

/* ---------------- D10 Tutor error states ---------------- */
export function TutorErrorScreen({ nav, reason }: ScreenProps & { reason: string }) {
  const { state, actions } = useApp();
  const cases = [
    { id: 'mic-denied', icon: 'mic-off-outline' as const, title: t('microphoneDenied'), body: t('voiceNeedsMicrophonePermissionTextPracticeGives'), action: t('useTextConversation') },
    { id: 'audio-route', icon: 'headset-outline' as const, title: t('audioRouteUnavailable'), body: t('headphonesDisconnectedMidSessionReconnectOrContinue'), action: t('continueOnSpeaker') },
    { id: 'network', icon: 'cloud-offline-outline' as const, title: t('networkLost'), body: t('yourTranscriptIsKeptOnScreenReconnect'), action: t('reconnect') },
    { id: 'timeout', icon: 'hourglass-outline' as const, title: t('tutorTimedOut'), body: t('theReplyTookTooLongRetryYour'), action: t('retry') },
    { id: 'interrupted', icon: 'pause-circle-outline' as const, title: t('sessionInterrupted'), body: t('aCallOrAppSwitchPausedThe'), action: t('resumeSession') },
    { id: 'locale', icon: 'globe-outline' as const, title: t('localeNotSupportedYet'), body: t('voiceFeedbackForThisLocaleIsLimited'), action: t('useTextFeedback') },
    { id: 'quota', icon: 'pie-chart-outline' as const, title: t('usageQuotaReached'), body: t('yourVoiceOrDailyTextLimitIs'), action: t('seeUsageAndPlans') },
  ];
  const [selected, setSelected] = useState(reason === 'help' ? 'mic-denied' : reason);
  const current = cases.find((c) => c.id === selected) ?? cases[0];
  const recover = () => {
    if (current.id === 'quota') { nav.navigate({ name: 'UsageQuota' }); return; }
    if (current.id === 'network') {
      if (DEMO_MODE) {
        actions.setOffline(false);
        actions.showToast(t('reconnected'));
        nav.resetToTab('tutor');
        return;
      }
      void (async () => {
        try {
          await apiRequest('/health', { auth: false });
          await actions.refreshBootstrap();
          actions.showToast(t('reconnectedTheServerAnswered'));
          nav.resetToTab('tutor');
        } catch (e) {
          actions.showToast(t('stillCannotReachTheServer', { v0: errorMessage(e) }), 'error');
        }
      })();
      return;
    }
    nav.navigate({ name: 'ConversationSetup', modeId: 'free-talk' });
  };
  return (
    <Page footer={<Button title={current.action} onPress={recover} />}>
      <ScreenHeader title={t('voiceHelp')} subtitle={t('everyProblemHasARecoveryPath')} onBack={nav.goBack} eyebrow={t('tROUBLESHOOTING')} />
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={current.title} subtitle={current.body} />
      <Banner tone="warning" icon={current.icon} title={t('recoveryPath')} body={t('nextStepYourTranscriptAndProgressStay', { v0: current.action })} />
      <SectionHeader title={t('allErrorStates')} />
      {cases.map((c) => (
        <ChoiceRow key={c.id} title={c.title} subtitle={c.body} icon={c.icon}
          selected={selected === c.id} onPress={() => setSelected(c.id)} />
      ))}
      <AppText variant="caption" color="tertiary">
        {t('connection')} {state.offline ? t('offline') : t('online')} {t('microphoneChoice')} {state.onboarding.microphoneChoice ?? t('notChosenYet')}.
      </AppText>
    </Page>
  );
}
