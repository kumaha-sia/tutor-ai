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
  IconTile, ListRow, LoadingList, Illustration, Page, ProgressBar, SamplePlayer,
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
import { ConversationMessage, ConversationSetup } from '../domain/types';
import { formatDate, formatDurationMinutes, ScreenProps } from './shared';
import {
  defaultTutorDifficulty, markMessageFailed, markMessageStatus, pronunciationSet,
  pronunciationTypedCopy, replaceRegeneratedReply, tutorReportTarget, typedPhraseScore,
} from '../domain/format';
import { useTheme } from '../theme/ThemeContext';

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
  return (
    <Page>
      <ScreenHeader title="AI Tutor" subtitle="Practise speaking and writing with feedback." eyebrow="SPEAK FREELY"
        right={<Badge label="● Leri is here" tone="success" />} />
      <HeroCard variant="compact" illustration="coffee" minHeight={136} bubble="Hi there!"
        title="Your friendly speaking partner"
        subtitle="Guided practice at your level, corrections explained — never judged." />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Badge label={`Text today ${usage.textMessagesUsedToday ?? usage.tutorMinutesUsed}/${usage.textMessagesLimitPerDay ?? usage.tutorMinutesLimit}`} tone="info" />
        <Badge label={`Voice ${usage.voiceMinutesUsed}/${usage.voiceMinutesLimit} min`} tone="peach" />
      </View>
      {(usage.textMessagesLimitPerDay ?? 0) > 0
        && (usage.textMessagesUsedToday ?? 0) >= (usage.textMessagesLimitPerDay ?? 0) ? (
        <Banner tone="warning" icon="time-outline" title="Daily text messages used up"
          body="Lessons and reviews stay available. Text messages reset tomorrow."
          actionLabel="See usage and plans" onAction={() => nav.navigate({ name: 'UsageQuota' })} />
      ) : null}
      <SectionHeader title="Practice modes" />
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
              accessibilityLabel={`${mode.title}${locked ? ', Pro' : ''}`}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <IconTile icon={mode.icon as never} size={54} toneKey={mode.title} />
                <View style={{ flex: 1 }}>
                  <AppText variant="h4">{mode.title}</AppText>
                  <AppText variant="caption" color="secondary">{mode.description}</AppText>
                </View>
                {locked ? <Badge label="PRO" tone="coral" /> : <Ionicons name="chevron-forward" size={18} color="#A49EC2" />}
              </View>
            </Card>
          );
        })}
      <SectionHeader title="Recent conversations" />
      {state.conversations.length === 0 ? (
        <EmptyState icon="chatbubbles-outline" title="No conversations yet"
          body="Start Free Talk and your sessions will appear here." />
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
            accessibilityLabel={`Conversation ${conv.title}`}>
            <AppText variant="bodyMedium">{conv.title}</AppText>
            <AppText variant="caption" color="secondary">
              {isText ? 'Text' : 'Voice'} · {formatDate(conv.startedAt)} · {formatDurationMinutes(conv.durationMinutes)} · {conv.messages.length} {conv.messages.length === 1 ? 'message' : 'messages'}
              {conv.status === 'active' ? ' · in progress — tap to continue' : ''}
            </AppText>
            <AppText variant="caption" color="tertiary">
              {conv.summary || (conv.status === 'ended' ? 'Ended — no summary was recorded for this session.' : 'Tap to open.')}
            </AppText>
          </Card>
        );
      })}
      <Button title="Voice practice needs help?" variant="tertiary" size="small"
        onPress={() => nav.navigate({ name: 'TutorError', reason: 'help' })} />
      <AppText variant="caption" color="tertiary">
        {DEMO_MODE
          ? 'Replies here are practice feedback; voice sessions use typed turns.'
          : 'Text replies and voice sessions run on the server. Voice needs microphone permission and recording consent; text needs AI processing consent.'}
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
  const [setup, setSetup] = useState<ConversationSetup>(() => ({
    ...defaultSetup(modeId, ''),
    difficulty: defaultTutorDifficulty(
      state.user.estimatedLevel, state.learningPrefs.difficulty,
      Boolean(state.learningPrefs.difficultyChosen),
    ) as ConversationSetup['difficulty'],
    accent: state.learningPrefs.targetAccent,
    correction: state.learningPrefs.correctionStyle,
  }));
  useEffect(() => {
    if (!setup.scenarioId && scenarios.data?.length) {
      setSetup((s) => ({ ...s, scenarioId: mode?.defaultScenarioId ?? scenarios.data![0].id }));
    }
  }, [scenarios.data, mode, setup.scenarioId]);
  const ready = !!setup.scenarioId;
  const proLocked = Boolean(mode?.proOnly) && state.subscription.planId === 'free' && !DEMO_MODE;
  return (
    <Page footer={proLocked ? (
      <Button title="See Pro plans" onPress={() => nav.navigate({ name: 'PlanOverview' })} />
    ) : (
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Text chat" variant="secondary" disabled={!ready} style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
        <Button title="Start voice" icon="mic-outline" disabled={!ready} style={{ flex: 1.3 }}
          onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
      </View>
    )}>
      <ScreenHeader title={mode?.title ?? 'Conversation setup'} subtitle="Sensible defaults — start in one tap." onBack={nav.goBack} eyebrow="SET UP YOUR SESSION" />
      <HeroCard variant="soft" illustration="cloud" minHeight={108}
        title="Ready when you are"
        subtitle={`${setup.difficulty} · ${setup.durationMinutes} min · ${setup.accent} · ${setup.style === 'guided' ? 'Guided' : 'Free-flow'} · ${setup.correction} corrections`} />
      {proLocked ? (
        <Banner tone="warning" icon="lock-closed-outline" title="Part of Pro"
          body="This tutor mode is included with Pro. Free modes stay fully available." />
      ) : null}
      <SectionHeader title="Topic or scenario" />
      {scenarios.loading ? <LoadingList count={1} />
        : scenarios.error ? <ErrorState message={scenarios.error} onRetry={scenarios.retry} />
        : (scenarios.data ?? []).map((scenario) => (
          <ChoiceRow key={scenario.id} title={scenario.title} subtitle={scenario.objective} icon="chatbubbles-outline"
            selected={setup.scenarioId === scenario.id}
            onPress={() => setSetup((s) => ({ ...s, scenarioId: scenario.id }))} />
        ))}
      <SectionHeader title="Difficulty" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((level) => (
          <Chip key={level} label={level} selected={setup.difficulty === level}
            onPress={() => { setSetup((s) => ({ ...s, difficulty: level })); }} />
        ))}
      </View>
      <SectionHeader title="Style" />
      <ChoiceRow title="Guided" icon="compass-outline" subtitle="Tutor leads with questions and hints."
        selected={setup.style === 'guided'} onPress={() => setSetup((s) => ({ ...s, style: 'guided' }))} />
      <ChoiceRow title="Free-flow" icon="paper-plane-outline" subtitle="You lead; tutor follows your topics."
        selected={setup.style === 'free-flow'} onPress={() => setSetup((s) => ({ ...s, style: 'free-flow' }))} />
      {state.onboarding.microphoneChoice === 'text-only' ? (
        <Banner tone="info" icon="mic-off-outline" title="You chose text-only learning"
          body="Voice sessions use your microphone. Keep text chat, or change your choice to allow voice."
          actionLabel="Allow voice practice"
          onAction={() => actions.setOnboarding({ microphoneChoice: 'allowed' })} />
      ) : null}
      <SectionHeader title="Tutor persona and accent" />
      <AppText variant="caption" color="secondary">
        Warm / Calm / Energetic change the tutor's persona and wording — the spoken voice itself is the same for now.
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['Warm', 'Calm', 'Energetic'].map((voice) => (
          <Chip key={voice} label={voice} selected={setup.voice === voice}
            onPress={() => setSetup((s) => ({ ...s, voice }))} />
        ))}
        {['American', 'British', 'Australian'].map((accent) => (
          <Chip key={accent} label={`${accent} accent`} selected={setup.accent === accent}
            onPress={() => setSetup((s) => ({ ...s, accent }))} />
        ))}
      </View>
      <SectionHeader title="Corrections" />
      {(['gentle', 'balanced', 'detailed'] as const).map((style) => (
        <ChoiceRow key={style} icon={style === 'gentle' ? 'heart-outline' : style === 'balanced' ? 'scale-outline' : 'list-outline'}
          title={style[0].toUpperCase() + style.slice(1)}
          subtitle={style === 'gentle' ? 'Only the most important fix.' : style === 'balanced' ? 'Fix plus short explanation.' : 'Fix, explanation, and alternatives.'}
          selected={setup.correction === style} onPress={() => setSetup((s) => ({ ...s, correction: style }))} />
      ))}
      <SectionHeader title="Voice session length" />
      <AppText variant="caption" color="secondary">Applies to voice sessions; text chat has no time limit.</AppText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[3, 5, 10].map((minutes) => (
          <Chip key={minutes} label={`${minutes} min`} selected={setup.durationMinutes === minutes}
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
          setBannerError(errorMessage(e, 'The conversation could not be started.'));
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
      actions.showToast('A message above was not sent yet — tap “Not sent — tap to retry” first.', 'error');
      return;
    }
    // Client-side length check: an over-long draft is a validation
    // problem, not a sent message, and must not disturb other bubbles.
    if (!regenerate && text.length > 2000) {
      setValidationError(`Message is too long (${text.length}/2000 characters). Shorten it and send again — nothing was sent.`);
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
        setBannerError(`Regenerate failed: ${errorMessage(e, 'The tutor could not reply.')} Your messages above are unchanged.`);
      } else if (learnerId) {
        const id = learnerId;
        if (isConsentRequired(e)) {
          setConsentNeeded(true);
          setMessages((m) => markMessageFailed(m, id, 'AI processing consent needed — agree above to send.'));
        } else {
          setMessages((m) => markMessageFailed(m, id, errorMessage(e, 'Message not sent.')));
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
        summary: 'Session saved. Review corrections in the transcript.',
      });
      actions.addHistory({ title: `Text conversation — ${scenario.data.title}`, type: 'conversation', durationMinutes: minutes, scoreLabel: 'Feedback given', xpEarned: 20 });
      actions.addXp(20, minutes);
      actions.bumpSkill('speaking', 1);
      actions.showToast('Conversation saved. +20 XP');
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
      actions.showToast(`Conversation not ended: ${errorMessage(e)}`, 'error');
    } finally {
      setEnding(false);
    }
  };

  return (
    <Page scroll={false} footer={ended || loadFailed ? (
      <Button title="Back to AI Tutor" onPress={() => nav.resetToTab('tutor')} />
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
            <Field label="Message" value={draft} onChangeText={(v) => { setDraft(v); setValidationError(null); }}
              placeholder="Type in English…"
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
          <IconButton icon="mic-outline" label="Switch to voice session"
            onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
          <Button title="Send" size="medium" loading={sending} disabled={!draft.trim()} onPress={() => void send(draft)} />
        </View>
      </View>
    )}>
      <ScreenHeader title={scenario.data?.title ?? 'Conversation'}
        subtitle={`${setup.difficulty} · ${setup.style} · ${setup.correction} corrections`}
        onBack={() => (ended || loadFailed ? nav.resetToTab('tutor') : setEndConfirm(true))}
        right={ended || loadFailed ? undefined : (
          <Button title="End" size="small" variant="secondary" loading={ending}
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
            <AppText variant="bodyMedium">{scenario.data?.objective ?? 'Chat with Leri'}</AppText>
            <AppText variant="caption" color="secondary">
              {'Corrections are gentle and explained. Tap a starter to fill the message box, then make it yours.'}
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
        <Banner tone="warning" icon="shield-checkmark-outline" title="AI processing consent needed"
          body="Your text is sent to the AI provider to generate tutor replies, and the transcript is stored with your account. Agree to continue — you can turn this off any time in Privacy and data."
          actionLabel="I agree — send my message" onAction={() => void grantConsentAndRetry()} />
      ) : null}
      {bannerError ? (
        <Banner tone="danger" icon="cloud-offline-outline" title="Something went wrong"
          body={bannerError} />
      ) : null}
      {ended ? (
        <Banner tone="success" icon="checkmark-circle-outline" title="Conversation ended"
          body={`${ended.summary || 'No summary was recorded for this session.'}${ended.xpEarned > 0 ? ` +${ended.xpEarned} XP awarded by the server.` : ''}`} />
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
                  {msg.speaker === 'learner' ? state.user.name.split(' ')[0] : 'Leri (tutor)'}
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
                      <AppText variant="bodyMedium" color="success">Try: “{msg.correction}”</AppText>
                      {msg.explanation ? <AppText variant="caption" color="secondary">{msg.explanation}</AppText> : null}
                    </View>
                  ) : null}
                </View>
                )}
                {msg.status === 'sending' ? (
                  <AppText variant="caption" color="tertiary" style={{ alignSelf: 'flex-end' }}>Sending…</AppText>
                ) : null}
                {msg.status === 'failed' ? (
                  <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', gap: 2 }}>
                    {ended ? (
                      // PF09: retry is a no-op once ended — say so
                      // instead of inviting a tap that does nothing.
                      <AppText variant="caption" color="danger" style={{ fontWeight: '800', minHeight: 44, textAlignVertical: 'center' }}>
                        Not sent — conversation ended
                      </AppText>
                    ) : (
                    <Pressable accessibilityRole="button" accessibilityLabel="Retry sending this message"
                      onPress={() => void send(msg.text, false, msg.id)}
                      hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
                      <AppText variant="caption" color="danger" style={{ fontWeight: '800' }}>
                        Not sent — tap to retry
                      </AppText>
                    </Pressable>
                    )}
                    {msg.error ? (
                      <AppText variant="caption" color="danger" style={{ textAlign: 'right' }}>{msg.error}</AppText>
                    ) : null}
                  </View>
                ) : null}
                {msg.speaker === 'tutor' && !ended ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel="Report this response"
                      onPress={() => setReportTarget(msg.id)}
                      hitSlop={6} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.colors.lavenderSoft }}>
                      <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>
                        {msg.reported ? 'Reported' : 'Report'}
                      </AppText>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="Regenerate response"
                      onPress={() => {
                        const lastLearner = [...messages].reverse().find((m) => m.speaker === 'learner' && m.status !== 'failed');
                        if (failedMessages.length) {
                          actions.showToast('A message above was not sent yet — tap “Not sent — tap to retry” first.', 'error');
                        } else if (lastLearner) void send(lastLearner.text, true);
                        else actions.showToast('Send a message first — there is nothing to regenerate yet.', 'info');
                      }}
                      hitSlop={6} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.colors.lavenderSoft }}>
                      <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>Regenerate</AppText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
            {sending ? <AppText color="secondary">Leri is replying…</AppText> : null}
          </ScrollView>
        )}
      <Dialog visible={endConfirm} title="End this conversation?"
        body={DEMO_MODE
          ? 'The transcript and feedback will be saved.'
          : 'The transcript stays on your account. The server awards conversation XP once a day when you exchanged at least 3 messages.'}
        confirmLabel="End and save" cancelLabel="Keep practising"
        onConfirm={() => { setEndConfirm(false); void endSession(); }}
        onCancel={() => setEndConfirm(false)} />
      <Dialog visible={reportTarget !== null} title="Report this response?"
        body={`Reason: ${reportReason}. The response is flagged for review; your conversation is not changed.`}
        confirmLabel="Report" cancelLabel="Cancel"
        onConfirm={() => {
          const target = reportTarget;
          setReportTarget(null);
          if (!target) return;
          if (DEMO_MODE) {
            setMessages((m) => m.map((x) => (x.id === target ? { ...x, reported: true } : x)));
            actions.showToast('Response reported for review (preview).', 'info');
            return;
          }
          if (!serverIdRef.current || target.startsWith('opening') || target.startsWith('local')) {
            actions.showToast('This opening message is not stored on the server, so it cannot be reported.', 'info');
            return;
          }
          // M16: toast only after the server confirms the report.
          void actions.reportContent(tutorReportTarget(serverIdRef.current, target), reportReason)
            .then((ok) => {
              if (!ok) return;
              setMessages((m) => m.map((x) => (x.id === target ? { ...x, reported: true } : x)));
              actions.showToast('Response reported for review.', 'info');
            });
        }}
        onCancel={() => setReportTarget(null)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          {['Inaccurate correction', 'Inappropriate', 'Off-topic', 'Other'].map((reason) => (
            <Chip key={reason} label={reason} selected={reportReason === reason}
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
        <Button title="Use text" variant="secondary" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
        <Button title="Start speaking" icon="mic" disabled={!scenario.data || quotaLeft <= 0} style={{ flex: 1.4 }}
          onPress={() => nav.navigate({ name: 'VoiceActive', setup })} />
      </View>
    )}>
      <ScreenHeader title="Voice session" subtitle="Typed turns, no microphone needed." onBack={nav.goBack} />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 20 }}>
        <Badge label="● Leri is ready" tone="white" />
        <LeriVoiceHero size={154} active={false} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>{scenario.data?.title ?? 'Loading scenario…'}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>{scenario.data?.objective}</AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Illustration variant="coffee" width={72} height={56} radius={18} />
          <SpeechBubble text="Type each spoken turn — mistakes are welcome here." />
        </View>
      </Card>
      <Card>
        <ListRow icon="mic-outline" title="Microphone" subtitle={state.onboarding.microphoneChoice === 'text-only'
          ? 'You chose text-only during onboarding — voice uses typed turns here.'
          : 'No audio capture here — you type each spoken turn.'} />
        <ListRow icon="headset-outline" title="Audio device" subtitle="Default output" />
        <ListRow icon="time-outline" title="Session length" subtitle={`${setup.durationMinutes} minutes · ${setup.accent} accent · ${setup.voice} voice`} />
        <ListRow icon="pie-chart-outline" title="Voice minutes left" subtitle={`${Math.max(0, quotaLeft)} of ${usage.voiceMinutesLimit} this period`} />
      </Card>
      {quotaLeft <= 0 ? (
        <Banner tone="warning" icon="time-outline" title="Voice quota reached"
          body="Text conversation and lessons remain available."
          actionLabel="See usage" onAction={() => nav.navigate({ name: 'UsageQuota' })} />
      ) : null}
      <Banner tone="info" icon="shield-checkmark-outline" title="Privacy"
        body={`Recording retention: ${state.privacy.recordingRetention}. Nothing is captured in the background; the indicator is visible for the whole session.`} />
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
    setTurns((t) => [...t, { speaker: 'You', text }]);
    try {
      const reply = await repository.tutorReply(text, scenario.data, setup.correction);
      setTurns((t) => [...t, { speaker: 'Leri', text: reply.correction ? `${reply.text} Try: “${reply.correction}”` : reply.text }]);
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
            <Field dark label="Your spoken turn (typed)" value={draft} onChangeText={setDraft}
              placeholder={muted ? 'Microphone muted — unmute to speak' : 'Type what you would say…'}
              editable={!muted && !paused} />
            <Button title="Send turn" loading={busy} disabled={!draft.trim() || muted || paused} onPress={sendTurn} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
          <Pressable onPress={() => setShowInput((v) => !v)} accessibilityRole="button"
            accessibilityLabel="Type your turn instead"
            style={({ pressed }) => ({
              width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
              opacity: pressed ? 0.8 : 1,
            })}>
            <Ionicons name="keypad-outline" size={23} color="#FFFFFF" />
          </Pressable>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Pressable onPress={() => setMuted((m) => !m)} accessibilityRole="button"
              accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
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
            <AppText variant="caption" color="#C9C2E8">{muted ? 'Muted — tap to speak' : 'Tap to speak'}</AppText>
          </View>
          <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
            accessibilityLabel={showTranscript ? 'Hide transcript' : 'Show transcript'}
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
        <Pressable onPress={nav.goBack} accessibilityRole="button" accessibilityLabel="Go back"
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
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>AI Voice Tutor</AppText>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connection === 'connected' ? '#3ED6A4' : '#FFC24D' }} />
          <AppText variant="caption" color="#A7F3D0" style={{ fontWeight: '800' }}>
            {paused ? 'Paused' : connection === 'connected' ? 'Live' : 'Reconnecting'}
          </AppText>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
          accessibilityLabel={showTranscript ? 'Hide transcript' : 'Show transcript'}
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
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>Leri · AI Tutor</AppText>
          <AppText variant="caption" color="#C9C2E8">{setup.difficulty} · Friendly & encouraging</AppText>
        </View>
        <Ionicons name="pulse" size={24} color="#FF7A59" />
      </View>

      <View style={{ alignItems: 'center', gap: 4 }}>
        <LeriVoiceHero size={180} active={active} />
        <Waveform active={active} dark bars={34} height={34} />
        <AppText variant="bodyMedium" color="#E9E2FF" style={{ fontWeight: '800' }}>{fmt}</AppText>
        {paused || muted ? (
          <AppText variant="caption" color="#9890C4" style={{ textAlign: 'center' }}>
            {paused ? 'Session paused. Timer stopped.' : 'You are muted. The tutor cannot hear you.'}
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
        {busy ? <AppText color="#C9C2E8">Leri is preparing a reply…</AppText> : null}
      </View>

      <View style={{
        borderRadius: 28, padding: 15, gap: 9,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color="#C9C2E8">Pronunciation practice score</AppText>
            <AppText variant="metric" color="#FFFFFF">92<AppText variant="h4" color="#C9C2E8"> /100</AppText></AppText>
          </View>
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(62,214,164,0.18)',
            borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
          }}>
            <AppText variant="caption" color="#6EE7B7" style={{ fontWeight: '800' }}>Excellent</AppText>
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
        <Chip label={paused ? 'Resume session' : 'Pause session'} selected={paused}
          onPress={() => setPaused((p) => !p)} />
        <Chip label="End & get feedback" onPress={end} />
      </View>
      {showTranscript ? (
        <Card>
          <AppText variant="h4">Live transcript</AppText>
          {turns.map((turn, i) => (
            <AppText key={i} color={turn.speaker === 'You' ? undefined : 'secondary'}>
              <AppText variant="bodyMedium">{turn.speaker}: </AppText>{turn.text}
            </AppText>
          ))}
        </Card>
      ) : null}
      <AppText variant="caption" color="#AEA6D8">
        Typed turns — no microphone in this session. Send a new turn any time to interrupt.
      </AppText>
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
      <Page footer={<Button title="Back to AI Tutor" onPress={() => nav.resetToTab('tutor')} />}>
        <ScreenHeader title="Review cancelled" onBack={() => nav.resetToTab('tutor')} />
        <Banner tone="info" title="Session ended without feedback"
          body="Your transcript was not saved. The tutor is no longer listening." />
        <Card><AppText variant="h4">Transcript</AppText><AppText color="secondary">{transcript}</AppText></Card>
      </Page>
    );
  }
  return (
    <Page footer={<Button title="Cancel review" variant="secondary" onPress={() => setCancelled(true)} />}>
      <Card tone="deep" style={{ alignItems: 'center', gap: 12, paddingVertical: 24, marginTop: 16 }}>
        <LeriVoiceHero size={180} active variant="celebrate" />
        <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>Reviewing your conversation…</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
          The session has ended — the microphone is off. We are preparing pronunciation, fluency, and grammar feedback.
        </AppText>
        <Waveform active={false} dark />
        <View style={{ alignSelf: 'stretch' }}>
          <ProgressBar value={65} label="Review progress" onDark />
        </View>
        <Illustration variant="celebrate" width={164} height={128} radius={22} bubble="Almost there" />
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
      summary: `Fluency ${fluency}/100 · Grammar ${grammar}/100 (practice estimate)`,
    });
    actions.addHistory({ title: `Voice session — ${scenario.data.title}`, type: 'voice', durationMinutes: minutes, scoreLabel: `${fluency}/100 fluency`, xpEarned: 30 });
    actions.addXp(30, minutes);
    actions.useTutorMinutes(minutes, true);
    actions.bumpSkill('speaking', 2);
    actions.bumpSkill('pronunciation', 1);
    setSaved(true);
    actions.showToast(DEMO_MODE ? 'Session saved. +30 XP' : 'Session kept on this screen. Voice results are not saved to the server yet.');
  };
  useEffect(() => { save(); }, [scenario.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Return Home" variant="secondary" onPress={() => nav.resetToTab('home')} style={{ flex: 1 }} />
        <Button title="Practice again" onPress={() => nav.replace({ name: 'VoiceReady', setup })} style={{ flex: 1.3 }} />
      </View>
    )}>
      <ScreenHeader title="Session results" subtitle="Practice feedback — not a formal certification." onBack={() => nav.resetToTab('tutor')} />
      <Confetti />
      <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={140} bubble="Great job!"
        title={`${pronunciation} / 100 pronunciation`}
        subtitle={`${scenario.data?.title ?? 'Voice session'} · ${Math.floor(durationSeconds / 60)}m ${durationSeconds % 60}s${learnerWords > 0 ? ` · ${learnerWords} words in your turns` : ''}`}>
        <AppText variant="caption" color="#EDE9FF">Objective: {scenario.data?.objective}</AppText>
        <Badge label="Excellent ✨" tone="white" />
      </HeroCard>
      <Card>
        {[
          ['Pronunciation clarity', pronunciation, 'Clear stressed words. Keep final consonants audible.'],
          ['Fluency', fluency, learnerWords > 25 ? 'Good turn length. Fewer pauses before connectors.' : 'Extend turns with “because” and “then”.'],
          ['Grammar', grammar, grammar < 75 ? 'One correction was flagged in the transcript — review it below.' : 'Past and present forms were used accurately.'],
        ].map(([label, score, note]) => (
          <View key={label as string} style={{ gap: 5 }}>
            <SkillBar label={label as string} score={score as number} />
            <AppText variant="caption" color="secondary">{note}</AppText>
          </View>
        ))}
      </Card>
      <Card>
        <AppText variant="h4">Useful vocabulary</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label="confident" onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: 'v-confident' })} />
          <Chip label="although" onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: 'v-although' })} />
          <Chip label="schedule" onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: 'v-schedule' })} />
        </View>
        <AppText variant="h4">Next improvements</AppText>
        <AppText color="secondary">1. Add a reason to each answer with “because”.</AppText>
        <AppText color="secondary">2. Practise polite-request intonation in Pronunciation.</AppText>
      </Card>
      <Button title={showTranscript ? 'Hide transcript' : 'Show transcript and replay'} variant="secondary"
        onPress={() => setShowTranscript((v) => !v)} />
      {showTranscript ? (
        <>
          <SamplePlayer title="Session replay" durationSeconds={Math.max(20, durationSeconds)}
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
  const startLabel = gate.loading ? 'Checking consent and minutes…'
    : !support.supported ? 'Voice unavailable here'
    : !providerReady && gate.data ? 'Voice tutor unavailable'
    : !consentGranted && gate.data ? 'Agree below to start'
    : !quotaEnough && gate.data ? 'Not enough voice minutes'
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
        <Button title="Use text instead" variant="secondary"
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
      </View>
    )}>
      <ScreenHeader title="Voice session" subtitle="Ready when you are." onBack={nav.goBack} eyebrow="AI VOICE TUTOR · LIVE" />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Badge label={!support.supported ? '● Voice unavailable here'
          : gate.loading ? '● Checking…'
          : providerReady ? '● Leri is ready' : '● Voice tutor unavailable'} tone="white" />
        <LeriVoiceHero size={154} active={false} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>{scenario.data?.title ?? 'Loading scenario…'}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>{scenario.data?.objective}</AppText>
        <Waveform active={false} dark />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Illustration variant="coffee" width={72} height={56} radius={18} />
          <SpeechBubble text={providerReady || gate.loading
            ? 'Tap start and just talk — mistakes are welcome here.'
            : 'Voice is unavailable right now — text practice is open.'} />
        </View>
      </Card>

      {!support.supported ? (
        <Banner tone="warning" icon="phone-portrait-outline" title="Live voice not supported on this device yet"
          body={support.reason ?? undefined}
          actionLabel="Use text conversation"
          onAction={() => nav.navigate({ name: 'TextConversation', setup })} />
      ) : null}
      {gate.error ? (
        <ErrorState message={gate.error} onRetry={gate.retry} />
      ) : null}
      {support.supported && gate.data && !providerReady ? (
        <Banner tone="warning" icon="cloud-offline-outline" title="Voice tutor unavailable right now"
          body={gate.data.availability?.reason === 'budget_exhausted'
            ? 'Voice practice is paused for today (daily provider budget reached). Text conversation stays available, and no minutes are used.'
            : 'The voice tutor is not configured or is switched off on the server yet, so a live session cannot start. Text conversation stays available, and no minutes are used.'}
          actionLabel="Use text conversation"
          onAction={() => nav.navigate({ name: 'TextConversation', setup })} />
      ) : null}
      {support.supported && gate.data && !consentGranted ? (
        <Card>
          <AppText variant="h4">Before your first voice session</AppText>
          <AppText color="secondary">{gate.data.consent.policyText}</AppText>
          <AppText variant="caption" color="tertiary">
            Policy {gate.data.consent.policyVersion}. Nothing is captured until you tap Start speaking,
            and the live indicator stays visible for the whole session.
          </AppText>
          {grantError ? <Banner tone="danger" title="Consent was not saved" body={grantError} /> : null}
          <Button title="I agree — enable voice" icon="shield-checkmark-outline" loading={granting} onPress={agree} />
        </Card>
      ) : null}
      {quotaSeconds !== null && !quotaEnough ? (
        <Banner tone="warning" icon="time-outline" title="Not enough voice minutes"
          body={`You have ${formatMinutesSeconds(quotaSeconds)} left this period; a live session needs at least ${formatMinutesSeconds(VOICE_MIN_SESSION_SECONDS)}. Text conversation and lessons remain available.`}
          actionLabel="See usage" onAction={() => nav.navigate({ name: 'UsageQuota' })} />
      ) : null}
      {capped && quotaEnough ? (
        <Banner tone="info" icon="time-outline" title="Session capped by remaining minutes"
          body={`You asked for ${setup.durationMinutes} minutes but have ${formatMinutesSeconds(quotaSeconds ?? 0)} left, so the server will reserve only what remains and end the session when it runs out.`} />
      ) : null}

      <Card>
        <ListRow icon="mic-outline" title="Microphone"
          subtitle={support.supported
            ? Platform.OS === 'web'
              ? 'Your browser will ask for microphone permission when the session starts. If you deny it, no session is created and no minutes are used.'
              : 'Your phone will ask for microphone permission when the session starts. If you deny it, no session is created and no minutes are used.'
            : 'Voice cannot capture audio in this build on this device yet.'} />
        <ListRow icon="headset-outline" title="Audio device" subtitle="Default output — headphones recommended so Leri does not hear herself." />
        <ListRow icon="time-outline" title="Session length"
          subtitle={`${setup.durationMinutes} minutes · ${setup.difficulty} · ${setup.correction} corrections`} />
        <ListRow icon="pie-chart-outline" title="Voice minutes left (server)"
          subtitle={gate.loading ? 'Checking with the server…'
            : quotaSeconds === null ? 'The server did not report remaining minutes.'
            : `${formatMinutesSeconds(quotaSeconds)} this period`} />
      </Card>
      <Banner tone="info" icon="shield-checkmark-outline" title="Privacy"
        body="Audio is streamed to the tutor provider to be processed and is not stored. The transcript is saved to your account as the session result. Minutes are counted by the server, and unused reserved minutes are returned." />
    </Page>
  );
}

interface LiveTurn { speaker: 'learner' | 'tutor'; text: string; final: boolean }

export function LiveVoiceActiveScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const { state } = useApp();
  const { theme } = useTheme();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const [phase, setPhase] = useState<'starting' | 'live' | 'ending' | 'failed'>('starting');
  const [statusLine, setStatusLine] = useState('Asking for your microphone…');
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
    setStatusLine('Asking for your microphone…');

    const client = new VoiceLiveClient({
      onEvent: (event) => {
        if (cancelled) return;
        switch (event.type) {
          case 'session_active':
            startedAtRef.current = Date.now();
            if (event.reservedSeconds > 0) setReservedSeconds(event.reservedSeconds);
            setPhase('live');
            setStatusLine('Live — Leri can hear you. Say hello!');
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
            setStatusLine('Leri is speaking — talk any time to interrupt.');
            break;
          case 'interrupted':
            setTutorSpeaking(false);
            setStatusLine('You interrupted — Leri stopped to listen.');
            break;
          case 'turn_complete':
            setTutorSpeaking(false);
            setTurns((prev) => prev.map((t) => ({ ...t, final: true })));
            if (phaseRef.current === 'live') setStatusLine('Your turn — Leri is listening.');
            break;
          case 'wrap_up':
            setWrapUpLeft(event.secondsLeft);
            break;
          case 'idle_warning':
            setIdleWarned(true);
            break;
          case 'error':
            setError('The voice tutor hit a problem. The server is closing the session; unused minutes are returned.');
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
          setStatusLine('Interrupted by a call or another app — ending the session; unused minutes are returned.');
        } else if (reason === 'noisy') {
          setStatusLine('Headphones disconnected — audio moved to the speaker.');
        } else {
          setStatusLine('Audio device changed — session continues.');
        }
      },
      onClose: ({ ended }) => {
        if (cancelled || ended || endedRef.current) return;
        if (sessionIdRef.current && startedAtRef.current) {
          // Connection dropped mid-session: the server settles what was
          // used; fetch the authoritative result instead of guessing.
          setError('The connection dropped. Fetching the session result from the server…');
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
        setStatusLine('Starting your session…');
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
        setStatusLine('Connecting to Leri…');
        await client.connect(created);
        if (cancelled) { client.dispose(); return; }
      } catch (e) {
        if (cancelled) { client.dispose(); return; }
        // A replayed session that already ran has no fresh token; the
        // next manual retry must be a genuinely new session.
        if (e instanceof RepositoryError && e.code === 'SESSION_ALREADY_ACTIVE') {
          idempotencyKeyRef.current = newIdempotencyKey();
        }
        setError(voiceErrorMessage(e));
        setPhase('failed');
        setStatusLine('Session did not start — no minutes were used.');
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
    setStatusLine(next ? 'You are muted. Leri cannot hear you; the session clock keeps running.' : 'Unmuted — Leri can hear you again.');
  };

  const end = () => {
    if (phase === 'ending') return;
    if (phase === 'failed' || phase === 'starting') {
      nav.goBack();
      return;
    }
    setPhase('ending');
    setStatusLine('Ending the session…');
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
            <Button title="Try again" icon="refresh-outline" onPress={() => setAttempt((a) => a + 1)} />
            <Button title="Use text instead" variant="secondary"
              onPress={() => nav.replace({ name: 'TextConversation', setup })} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
            <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
              accessibilityLabel={showTranscript ? 'Hide transcript' : 'Show transcript'}
              style={({ pressed }) => ({
                width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
                backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
                opacity: pressed ? 0.8 : 1,
              })}>
              <Ionicons name="chatbubbles-outline" size={23} color="#FFFFFF" />
            </Pressable>
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Pressable onPress={toggleMute} accessibilityRole="button" disabled={phase !== 'live'}
                accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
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
                {phase === 'starting' ? 'Connecting…' : muted ? 'Muted — tap to unmute' : 'Listening — tap to mute'}
              </AppText>
            </View>
            <Pressable onPress={end} accessibilityRole="button" accessibilityLabel="End session"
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
        <Pressable onPress={end} accessibilityRole="button" accessibilityLabel="End session and go back"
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
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>AI Voice Tutor</AppText>
          <View style={{
            width: 8, height: 8, borderRadius: 4,
            backgroundColor: phase === 'live' ? '#3ED6A4' : phase === 'failed' ? '#FF7A59' : '#FFC24D',
          }} />
          <AppText variant="caption" color="#A7F3D0" style={{ fontWeight: '800' }}>
            {phase === 'live' ? 'Live' : phase === 'starting' ? 'Connecting' : phase === 'ending' ? 'Ending' : 'Not started'}
          </AppText>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => setShowTranscript((v) => !v)} accessibilityRole="button"
          accessibilityLabel={showTranscript ? 'Hide transcript' : 'Show transcript'}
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
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>Leri · AI Tutor</AppText>
          <AppText variant="caption" color="#C9C2E8">
            {scenario.data?.title ?? 'Voice session'} · {setup.difficulty} · Friendly & encouraging
          </AppText>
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
            accessibilityLabel="Voice level"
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
            {formatMinutesSeconds(remaining)} of reserved time left — the server ends the session at zero.
          </AppText>
        ) : null}
      </View>

      {wrapUpLeft !== null && phase === 'live' ? (
        <Banner tone="warning" icon="time-outline" title="Almost out of reserved minutes"
          body={`About ${formatMinutesSeconds(wrapUpLeft)} left. Wrap up your last thought — the server will end the session when the reserved time runs out.`} />
      ) : null}
      {idleWarned && phase === 'live' ? (
        <Banner tone="warning" icon="mic-off-outline" title="Still there?"
          body="No speech was heard for a while. Say something (check you are not muted) or the server will end the session to save your minutes." />
      ) : null}
      {error ? (
        <Banner tone="danger" icon="cloud-offline-outline"
          title={phase === 'failed' ? 'Voice session did not start' : 'Voice problem'}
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
            Your words and Leri's replies will appear here as you talk.
          </AppText>
        ) : null}
      </View>

      {phase !== 'failed' ? (
      <View style={{
        borderRadius: 28, padding: 15, gap: 6,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <AppText variant="caption" color="#C9C2E8">Pronunciation Score</AppText>
        <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>
          Not assessed yet
        </AppText>
        <AppText variant="caption" color="#9890C4">
          Pronunciation scoring is not connected for live sessions, so no score is shown.
          Your transcript and minutes below come from the server.
        </AppText>
      </View>
      ) : null}

      {showTranscript ? (
        <Card>
          <AppText variant="h4">Live transcript</AppText>
          {turns.length === 0
            ? <AppText color="secondary">Nothing transcribed yet.</AppText>
            : turns.map((turn, i) => (
              <AppText key={i} color={turn.speaker === 'learner' ? undefined : 'secondary'}>
                <AppText variant="bodyMedium">{turn.speaker === 'learner' ? 'You' : 'Leri'}: </AppText>
                {turn.text.trim()}
              </AppText>
            ))}
        </Card>
      ) : null}
      <AppText variant="caption" color="#9890C4">
        Barge-in: just start talking to interrupt Leri. Ending keeps your transcript for the results screen.
      </AppText>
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
      <Page footer={<Button title="Back to AI Tutor" onPress={() => nav.resetToTab('tutor')} />}>
        <ScreenHeader title="Review skipped" onBack={() => nav.resetToTab('tutor')} />
        <Banner tone="info" title="Session ended"
          body="The microphone is off and the server has settled your minutes. The stored transcript stays on your account." />
        {transcript ? (
          <Card><AppText variant="h4">Transcript from this device</AppText><AppText color="secondary">{transcript}</AppText></Card>
        ) : null}
      </Page>
    );
  }
  return (
    <Page footer={<Button title="Skip review" variant="secondary" onPress={() => setCancelled(true)} />}>
      <Card tone="deep" style={{ alignItems: 'center', gap: 12, paddingVertical: 24, marginTop: 16 }}>
        <LeriVoiceHero size={180} active variant="celebrate" />
        <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>Wrapping up your session…</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
          The session has ended — the microphone is off. We are fetching the final
          duration, transcript, and remaining minutes from the server.
        </AppText>
        <Waveform active={false} dark />
        <View style={{ alignSelf: 'stretch' }}>
          <ProgressBar value={Math.min(90, 25 + attempts * 6)} label="Fetching session result" onDark />
        </View>
        <Illustration variant="celebrate" width={164} height={128} radius={22} bubble="Almost there" />
      </Card>
    </Page>
  );
}

export function LiveVoiceResultsScreen({ nav, setup, sessionId }:
  ScreenProps & { setup: ConversationSetup; transcript: string; durationSeconds: number; sessionId: string }) {
  const { actions } = useApp();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const result = useAsync(() => getVoiceSessionResult(sessionId), [sessionId]);
  const [showTranscript, setShowTranscript] = useState(true);
  useEffect(() => {
    // Quota changed server-side; refresh app state so usage screens agree.
    void actions.refreshBootstrap().catch(() => undefined);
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
        <Button title="Practice again" onPress={() => nav.replace({ name: 'VoiceReady', setup })} />
        <Button title="Return Home" variant="secondary" onPress={() => nav.resetToTab('home')} />
      </View>
    )}>
      <ScreenHeader title="Session results"
        subtitle="Duration, transcript, and minutes from your session."
        onBack={() => nav.resetToTab('tutor')} eyebrow="GREAT JOB" />
      {result.loading ? <LoadingList count={2} />
        : result.error || !r ? (
          <ErrorState message={result.error ?? 'The session result could not be loaded.'} onRetry={result.retry} />
        ) : (
          <>
            <Confetti />
            <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={140} bubble="Great job!"
              title={formatClock(usedSeconds)}
              subtitle={`${scenario.data?.title ?? 'Voice session'} · ${learnerWords} words spoken by you`}>
              <AppText variant="caption" color="#EDE9FF">{voiceEndReasonLabel(r.endReason)}</AppText>
              {r.quotaAvailableSeconds !== null ? (
                <Badge label={`${formatMinutesSeconds(r.quotaAvailableSeconds)} voice left`} tone="white" />
              ) : null}
            </HeroCard>
            {!isTerminalVoiceStatus(r.status) ? (
              <Banner tone="warning" icon="hourglass-outline" title="Server is still closing this session"
                body={`Status: ${r.status}. Minutes below may still change — check again in a few seconds.`}
                actionLabel="Check again" onAction={result.retry} />
            ) : null}
            <Card>
              <ListRow icon="time-outline" title="Minutes used"
                subtitle={`${formatMinutesSeconds(usedSeconds)} counted by the server`} />
              <ListRow icon="pie-chart-outline" title="Reserved / returned"
                subtitle={`${formatMinutesSeconds(r.reservedSeconds)} reserved`
                  + (r.releasedSeconds !== null ? ` · ${formatMinutesSeconds(r.releasedSeconds)} returned unused` : '')} />
              <ListRow icon="star-outline" title="XP earned"
                subtitle={r.xpEarned > 0
                  ? `+${r.xpEarned} XP for this session`
                  : 'No XP — voice XP (+10) needs a session of at least 1 minute'} />
              <ListRow icon="wallet-outline" title="Voice minutes remaining"
                subtitle={r.quotaAvailableSeconds === null
                  ? 'Not reported by the server.'
                  : `${formatMinutesSeconds(r.quotaAvailableSeconds)} this period`
                    + (r.quotaResetDate ? ` · resets ${r.quotaResetDate}` : '')} />
            </Card>
            <Banner tone="info" icon="mic-outline" title="Pronunciation not assessed yet"
              body="Live sessions do not have pronunciation scoring connected, so no score is shown here. Use the transcript below to review what you said." />
            <Button title={showTranscript ? 'Hide transcript' : 'Show transcript'} variant="secondary"
              onPress={() => setShowTranscript((v) => !v)} />
            {showTranscript ? (
              <Card>
                <AppText variant="h4">Transcript</AppText>
                {r.transcript.length === 0
                  ? <AppText color="secondary">No transcript was stored for this session.</AppText>
                  : r.transcript.map((seg, i) => (
                    <AppText key={i} color={seg.speaker === 'learner' ? undefined : 'secondary'}>
                      <AppText variant="bodyMedium">{seg.speaker === 'learner' ? 'You' : 'Leri'}: </AppText>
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
  if (scenario.loading) return <Page><ScreenHeader title="Roleplay" onBack={nav.goBack} /><LoadingList /></Page>;
  if (scenario.error || !scenario.data) return <Page><ScreenHeader title="Roleplay" onBack={nav.goBack} /><ErrorState message={scenario.error ?? 'Scenario not found.'} onRetry={scenario.retry} /></Page>;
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
        <Button title="Text roleplay" variant="secondary" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
        <Button title="Voice roleplay" icon="mic-outline" style={{ flex: 1.3 }}
          onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
      </View>
    )}>
      <ScreenHeader title={s.title} subtitle={`${s.level} roleplay`} onBack={() => setExitConfirm(true)} />
      <HeroCard variant="compact" illustration="cafe" minHeight={140} title={s.context}
        subtitle={`You: ${s.learnerRole} · Tutor: ${s.tutorRole}`} />
      <Card tone="soft">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile icon="flag-outline" size={46} toneKey="objective" />
          <AppText variant="h4">Your objective</AppText>
        </View>
        <AppText color="secondary">{s.objective}</AppText>
        <SpeechBubble text={`“${s.openingLine}”`} />
      </Card>
      <Button title={showHints ? 'Hide hints' : 'Show hints'} variant="secondary"
        onPress={() => setShowHints((v) => !v)} />
      {showHints ? (
        <Card>
          {s.hints.map((hint) => <AppText key={hint} color="secondary">• {hint}</AppText>)}
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Restart" variant="secondary" icon="refresh-outline" style={{ flex: 1 }}
          onPress={() => { setRestartKey((k) => k + 1); setShowHints(false); actions.showToast('Roleplay reset.', 'info'); }} />
        <Button title="Exit" variant="secondary" icon="exit-outline" style={{ flex: 1 }} onPress={() => setExitConfirm(true)} />
      </View>
      <Dialog visible={exitConfirm} title="Exit roleplay?"
        body="Progress in this scenario preview will be lost. Saved conversations stay in history."
        confirmLabel="Exit" cancelLabel="Stay" destructive
        onConfirm={() => { setExitConfirm(false); nav.goBack(); }}
        onCancel={() => setExitConfirm(false)} />
    </Page>
  );
}

/* ---------------- D9 Pronunciation ---------------- */
export function PronunciationScreen({ nav, phrase: vocabPhrase, focus: vocabFocus, level }: ScreenProps & { phrase?: string; focus?: string; level?: string }) {
  const { state, actions } = useApp();
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState('');
  const [result, setResult] = useState<{ score: number; note: string } | null>(null);
  const remotePhrases = useAsync(() => repository.listPronunciationPhrases(), []);
  // M1: a bounded set at the requested level (course/estimated),
  // not the whole 100+ phrase bank.
  const setLevel = level ?? state.user.estimatedLevel;
  const sortedRemote = pronunciationSet(remotePhrases.data ?? [], setLevel, 20);
  // PF11: arriving from a vocabulary word practises THAT sentence
  // first, not an unrelated phrase.
  const phrases = vocabPhrase
    ? [{ id: 'vocab-phrase', phrase: vocabPhrase, focus: vocabFocus ?? 'Say it clearly, word by word.', level: undefined },
      ...sortedRemote.filter((p) => p.phrase !== vocabPhrase)]
    : sortedRemote;
  const phrase = phrases[Math.min(index, Math.max(0, phrases.length - 1))];
  const check = () => {
    if (!attempt.trim()) { actions.showToast('Type the phrase as you would say it first.', 'error'); return; }
    const score = typedPhraseScore(phrase.phrase, attempt);
    setResult({ score, note: pronunciationTypedCopy(score, phrase.focus).note });
    if (score >= 60) { actions.bumpSkill('pronunciation', 1); actions.addXp(5, 1); }
  };
  if (!DEMO_MODE && remotePhrases.loading) {
    return <Page><ScreenHeader title="Pronunciation practice" onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  }
  if (!phrase) {
    return (
      <Page>
        <ScreenHeader title="Pronunciation practice" onBack={nav.goBack} />
        <ErrorState message={remotePhrases.error ?? 'No pronunciation phrases are available yet.'} onRetry={remotePhrases.retry} />
      </Page>
    );
  }
  return (
    <Page footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Previous phrase" variant="secondary" disabled={index === 0} style={{ flex: 1 }}
          onPress={() => { setIndex((i) => i - 1); setResult(null); setAttempt(''); }} />
        <Button title={index === phrases.length - 1 ? 'Finish' : 'Next phrase'} style={{ flex: 1 }}
          onPress={() => {
            if (index === phrases.length - 1) { actions.showToast('Typed pronunciation set complete.'); nav.goBack(); }
            else { setIndex((i) => i + 1); setResult(null); setAttempt(''); }
          }} />
      </View>
    )}>
      <ScreenHeader title="Pronunciation practice"
        subtitle={`Phrase ${index + 1} of ${phrases.length}${phrase.level ? ` · ${phrase.level}` : ''} · typed word match`}
        onBack={nav.goBack} />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 18 }}>
        <LeriVoiceHero size={160} active={!!result} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>“{phrase.phrase}”</AppText>
        <AppText color="#D8CCFF">Focus: {phrase.focus}</AppText>
        <Waveform active={!!result} dark />
      </Card>
      <SamplePlayer title="Model phrase" durationSeconds={5} transcript={phrase.phrase}
        showTranscript={state.accessibility.captions} />
      <Banner tone="info" title="Typed practice"
        body="Microphone scoring is not connected yet, so type the phrase exactly as you would say it. This check matches words — it is not a pronunciation score." />
      <Field label="Your attempt (typed)" value={attempt} onChangeText={setAttempt}
        placeholder="Type the phrase…" multiline />
      <Button title="Check word match" icon="text-outline" disabled={!attempt.trim()} onPress={check} />
      {result ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <CircularProgress value={result.score} size={96} label={`${result.score}`} sublabel="word match" />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="h4">Word match</AppText>
              <AppText color="secondary">{pronunciationTypedCopy(result.score, phrase.focus).headline}</AppText>
            </View>
            <Illustration variant="celebrate" width={84} height={64} radius={18} />
          </View>
          <AppText color="secondary">{result.note}</AppText>
          <AppText variant="caption" color="tertiary">No accent is “better” — the goal is being understood comfortably.</AppText>
        </Card>
      ) : null}
    </Page>
  );
}

/* ---------------- D10 Tutor error states ---------------- */
export function TutorErrorScreen({ nav, reason }: ScreenProps & { reason: string }) {
  const { state, actions } = useApp();
  const cases = [
    { id: 'mic-denied', icon: 'mic-off-outline' as const, title: 'Microphone denied', body: 'Voice needs microphone permission. Text practice gives the same feedback flow.', action: 'Use text conversation' },
    { id: 'audio-route', icon: 'headset-outline' as const, title: 'Audio route unavailable', body: 'Headphones disconnected mid-session. Reconnect or continue on speaker.', action: 'Continue on speaker' },
    { id: 'network', icon: 'cloud-offline-outline' as const, title: 'Network lost', body: 'Your transcript is kept on screen. Reconnect to resume without losing turns.', action: 'Reconnect' },
    { id: 'timeout', icon: 'hourglass-outline' as const, title: 'Tutor timed out', body: 'The reply took too long. Retry — your message is preserved.', action: 'Retry' },
    { id: 'interrupted', icon: 'pause-circle-outline' as const, title: 'Session interrupted', body: 'A call or app switch paused the session. Resume when ready.', action: 'Resume session' },
    { id: 'locale', icon: 'globe-outline' as const, title: 'Locale not supported yet', body: 'Voice feedback for this locale is limited. Text feedback remains available.', action: 'Use text feedback' },
    { id: 'quota', icon: 'pie-chart-outline' as const, title: 'Usage quota reached', body: 'Your voice or daily text limit is used up. Lessons and reviews stay open.', action: 'See usage and plans' },
  ];
  const [selected, setSelected] = useState(reason === 'help' ? 'mic-denied' : reason);
  const current = cases.find((c) => c.id === selected) ?? cases[0];
  const recover = () => {
    if (current.id === 'quota') { nav.navigate({ name: 'UsageQuota' }); return; }
    if (current.id === 'network') {
      if (DEMO_MODE) {
        actions.setOffline(false);
        actions.showToast('Reconnected.');
        nav.resetToTab('tutor');
        return;
      }
      void (async () => {
        try {
          await apiRequest('/health', { auth: false });
          await actions.refreshBootstrap();
          actions.showToast('Reconnected — the server answered.');
          nav.resetToTab('tutor');
        } catch (e) {
          actions.showToast(`Still cannot reach the server: ${errorMessage(e)}`, 'error');
        }
      })();
      return;
    }
    nav.navigate({ name: 'ConversationSetup', modeId: 'free-talk' });
  };
  return (
    <Page footer={<Button title={current.action} onPress={recover} />}>
      <ScreenHeader title="Voice help" subtitle="Every problem has a recovery path." onBack={nav.goBack} eyebrow="TROUBLESHOOTING" />
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={current.title} subtitle={current.body} />
      <Banner tone="warning" icon={current.icon} title="Recovery path" body={`Next step: ${current.action}. Your transcript and progress stay safe.`} />
      <SectionHeader title="All error states" />
      {cases.map((c) => (
        <ChoiceRow key={c.id} title={c.title} subtitle={c.body} icon={c.icon}
          selected={selected === c.id} onPress={() => setSelected(c.id)} />
      ))}
      <AppText variant="caption" color="tertiary">
        Connection: {state.offline ? 'offline' : 'online'} · microphone choice: {state.onboarding.microphoneChoice ?? 'not chosen yet'}.
      </AppText>
    </Page>
  );
}
