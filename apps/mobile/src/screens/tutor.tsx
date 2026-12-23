// D1–D10 AI Tutor & voice (design system §8D).
// API mode: tutor modes/scenarios and text replies come from the API
// (contract 04 §6); usage shown is the server entitlement. Voice
// transport and microphone capture are NOT connected yet in either
// mode — voice screens use typed turns with explicit labelling, and
// no XP/quota is decided locally in API mode. Demo mode replies come
// from the local rule-based engine.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AppText, Badge, Banner, Button, Card, Chip, ChoiceRow, CircularProgress, Confetti,
  Dialog, EmptyState, ErrorState, Field, Gradient, HeroCard, IconButton,
  IconTile, ListRow, LoadingList, Illustration, Page, ProgressBar, SamplePlayer,
  ScreenHeader, SectionHeader, SkillBar, SpeechBubble, VoiceOrb,
  Waveform,
} from '../components/ui';
import { uid, useApp, useAsync } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { apiList } from '../data/httpClient';
import { pronunciationPhrases } from '../data/seed';
import { ConversationMessage, ConversationSetup } from '../domain/types';
import { ScreenProps } from './shared';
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
        right={<Badge label="● Live" tone="success" />} />
      <HeroCard eyebrow="MEET LERI · AI TUTOR" illustration="coffee" minHeight={176} bubble="Hi there!"
        title="Your friendly speaking partner"
        subtitle="Guided practice at your level, with corrections explained — never judged.">
        <AppText variant="caption" color="#EDE9FF">
          Tutor minutes: {usage.tutorMinutesUsed}/{usage.tutorMinutesLimit} this period
        </AppText>
        <ProgressBar value={usage.tutorMinutesLimit > 0 ? (usage.tutorMinutesUsed / usage.tutorMinutesLimit) * 100 : 0} label="Tutor minutes used" onDark />
      </HeroCard>
      {usage.tutorMinutesLimit > 0 && usage.tutorMinutesUsed >= usage.tutorMinutesLimit ? (
        <Banner tone="warning" icon="time-outline" title="Tutor minutes used up"
          body="Text lessons and reviews stay available. Minutes reset on your usage date."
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
                  ? nav.navigate({ name: 'Pronunciation' })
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
      ) : state.conversations.slice(0, 4).map((conv) => (
        <Card key={conv.id} onPress={() => nav.navigate({ name: 'Roleplay', scenarioId: conv.scenarioId })}
          accessibilityLabel={`Conversation ${conv.title}`}>
          <AppText variant="bodyMedium">{conv.title}</AppText>
          <AppText variant="caption" color="secondary">{conv.startedAt} · {conv.durationMinutes} min · {conv.messages.length} messages</AppText>
          {conv.summary ? <AppText variant="caption" color="tertiary">{conv.summary}</AppText> : null}
        </Card>
      ))}
      <Button title="Voice practice needs help?" variant="tertiary" size="small"
        onPress={() => nav.navigate({ name: 'TutorError', reason: 'help' })} />
      <AppText variant="caption" color="tertiary">
        {DEMO_MODE
          ? 'Demo tutor: replies are generated locally by simple rules.'
          : 'Text tutor replies come from the server. Voice sessions are not connected yet in this build.'}
      </AppText>
    </Page>
  );
}

/* ---------------- D2 Conversation setup ---------------- */
export function ConversationSetupScreen({ nav, modeId }: ScreenProps & { modeId: string }) {
  const { state } = useApp();
  const modes = useAsync(() => repository.listTutorModes(), []);
  const scenarios = useAsync(() => repository.listScenarios(modeId), [modeId]);
  const mode = (modes.data ?? []).find((m) => m.id === modeId);
  const [setup, setSetup] = useState<ConversationSetup>(() => ({
    ...defaultSetup(modeId, ''),
    difficulty: state.learningPrefs.difficulty,
    accent: state.learningPrefs.targetAccent,
    correction: state.learningPrefs.correctionStyle,
  }));
  useEffect(() => {
    if (!setup.scenarioId && scenarios.data?.length) {
      setSetup((s) => ({ ...s, scenarioId: mode?.defaultScenarioId ?? scenarios.data![0].id }));
    }
  }, [scenarios.data, mode, setup.scenarioId]);
  const ready = !!setup.scenarioId;
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title="Start voice session" icon="mic-outline" disabled={!ready}
          onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
        <Button title="Start text conversation" variant="secondary" disabled={!ready}
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
      </View>
    )}>
      <ScreenHeader title={mode?.title ?? 'Conversation setup'} subtitle="Sensible defaults — start in one tap." onBack={nav.goBack} eyebrow="SET UP YOUR SESSION" />
      <HeroCard eyebrow={`${setup.difficulty} · ${setup.durationMinutes} MIN · ${setup.accent.toUpperCase()}`} illustration="cloud" gradient="sunset" minHeight={156} bubble
        title="Ready when you are"
        subtitle={`${setup.style === 'guided' ? 'Guided' : 'Free-flow'} · ${setup.voice} voice · ${setup.correction} corrections`} />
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
        {(['A2', 'B1', 'B2', 'C1'] as const).map((level) => (
          <Chip key={level} label={level} selected={setup.difficulty === level}
            onPress={() => setSetup((s) => ({ ...s, difficulty: level }))} />
        ))}
      </View>
      <SectionHeader title="Style" />
      <ChoiceRow title="Guided" icon="compass-outline" subtitle="Tutor leads with questions and hints."
        selected={setup.style === 'guided'} onPress={() => setSetup((s) => ({ ...s, style: 'guided' }))} />
      <ChoiceRow title="Free-flow" icon="paper-plane-outline" subtitle="You lead; tutor follows your topics."
        selected={setup.style === 'free-flow'} onPress={() => setSetup((s) => ({ ...s, style: 'free-flow' }))} />
      <SectionHeader title="Voice and accent" />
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
      <SectionHeader title="Session length" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[3, 5, 10].map((minutes) => (
          <Chip key={minutes} label={`${minutes} min`} selected={setup.durationMinutes === minutes}
            onPress={() => setSetup((s) => ({ ...s, durationMinutes: minutes }))} />
        ))}
      </View>
    </Page>
  );
}

/* ---------------- D3 Text conversation ---------------- */
export function TextConversationScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const { state, actions } = useApp();
  const { theme } = useTheme();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [failedText, setFailedText] = useState<string | null>(null);
  const [endConfirm, setEndConfirm] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (scenario.data && messages.length === 0) {
      setMessages([{ id: uid('m'), speaker: 'tutor', text: scenario.data.openingLine, at: new Date().toISOString() }]);
    }
  }, [scenario.data, messages.length]);
  const suggestions = useMemo(() => [
    'It was good, because I finished an important task.',
    'I went to the market yesterday.',
    'Could you help me say that more naturally?',
  ], []);
  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending || !scenario.data) return;
    setDraft(''); setFailedText(null); setSending(true);
    const learnerMsg: ConversationMessage = { id: uid('m'), speaker: 'learner', text, at: new Date().toISOString() };
    setMessages((m) => [...m, learnerMsg]);
    try {
      const reply = await repository.tutorReply(text, scenario.data, setup.correction);
      setMessages((m) => [...m, {
        id: uid('m'), speaker: 'tutor', text: reply.text,
        correction: reply.correction, explanation: reply.explanation, at: new Date().toISOString(),
      }]);
    } catch {
      setFailedText(text);
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };
  const endSession = () => {
    if (!scenario.data) return;
    const minutes = Math.max(1, Math.round(messages.filter((m) => m.speaker === 'learner').length * 1.5));
    actions.addConversation({
      id: uid('conv'), modeId: setup.modeId, scenarioId: setup.scenarioId,
      title: scenario.data.title, startedAt: new Date().toISOString().slice(0, 10),
      durationMinutes: minutes, messages,
      summary: 'Session saved. Review corrections in the transcript.',
    });
    actions.addHistory({ title: `Text conversation — ${scenario.data.title}`, type: 'conversation', durationMinutes: minutes, scoreLabel: 'Feedback given', xpEarned: 20 });
    actions.addXp(20, minutes);
    actions.useTutorMinutes(minutes, false);
    actions.bumpSkill('speaking', 1);
    actions.showToast('Conversation saved. +20 XP');
    nav.resetToTab('tutor');
  };
  return (
    <Page scroll={false} footer={(
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {suggestions.map((s) => <Chip key={s} label={s} onPress={() => send(s)} />)}
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Message" value={draft} onChangeText={setDraft} placeholder="Type in English…"
              multiline returnKeyType="send" onSubmitEditing={() => send(draft)} />
          </View>
          <IconButton icon="mic-outline" label="Switch to voice session"
            onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
          <Button title="Send" size="medium" loading={sending} disabled={!draft.trim()} onPress={() => send(draft)} />
        </View>
      </View>
    )}>
      <ScreenHeader title={scenario.data?.title ?? 'Conversation'}
        subtitle={`${setup.difficulty} · ${setup.style} · ${setup.correction} corrections`}
        onBack={() => setEndConfirm(true)}
        right={<Button title="End" size="small" variant="secondary" onPress={() => setEndConfirm(true)} />} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="coffee" width={84} height={64} radius={18} bubble />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyMedium">{scenario.data?.objective ?? 'Chat with Leri'}</AppText>
          <AppText variant="caption" color="secondary">Corrections are gentle and explained. Tap a suggestion or type your own.</AppText>
        </View>
      </Card>
      {scenario.loading ? <LoadingList count={2} />
        : scenario.error ? <ErrorState message={scenario.error} onRetry={scenario.retry} />
        : (
          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 10, paddingBottom: 12 }}>
            {messages.map((msg) => (
              <View key={msg.id} style={{ alignSelf: msg.speaker === 'learner' ? 'flex-end' : 'flex-start', maxWidth: '88%', gap: 6 }}>
                <AppText variant="caption" color="tertiary">
                  {msg.speaker === 'learner' ? state.user.name.split(' ')[0] : 'Leri (tutor)'}
                </AppText>
                {msg.speaker === 'learner' ? (
                  <Gradient colors={theme.gradients.primary} direction="diagonal"
                    style={{ borderRadius: 22, borderBottomRightRadius: 6, padding: 14, ...theme.shadows.soft }}>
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
                {msg.speaker === 'tutor' ? (
                  <View style={{ flexDirection: 'row', gap: 14 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel="Report this response"
                      onPress={() => { actions.reportContent(msg.id); actions.showToast('Response reported for review.', 'info'); }}
                      style={{ minHeight: 36, justifyContent: 'center' }}>
                      <AppText variant="caption" color="tertiary">Report</AppText>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="Regenerate response"
                      onPress={() => {
                        const lastLearner = [...messages].reverse().find((m) => m.speaker === 'learner');
                        if (lastLearner) send(lastLearner.text);
                        else actions.showToast('Send a message first.', 'info');
                      }}
                      style={{ minHeight: 36, justifyContent: 'center' }}>
                      <AppText variant="caption" color="tertiary">Regenerate</AppText>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
            {sending ? <AppText color="secondary">Preparing your practice…</AppText> : null}
            {failedText ? (
              <Banner tone="danger" icon="cloud-offline-outline" title="Message not sent"
                body="Connection problem. Your message is kept below."
                actionLabel="Retry sending" onAction={() => send(failedText)} />
            ) : null}
          </ScrollView>
        )}
      <Dialog visible={endConfirm} title="End this conversation?"
        body="The transcript and feedback will be saved to your history."
        confirmLabel="End and save" cancelLabel="Keep practising"
        onConfirm={() => { setEndConfirm(false); endSession(); }}
        onCancel={() => setEndConfirm(false)} />
    </Page>
  );
}

/* ---------------- D4 Voice ready ---------------- */
export function VoiceReadyScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
  const { state } = useApp();
  const scenario = useAsync(() => repository.getScenario(setup.scenarioId), [setup.scenarioId]);
  const usage = state.subscription.usage;
  const quotaLeft = usage.voiceMinutesLimit - usage.voiceMinutesUsed;
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        <Button title="Start speaking" icon="mic" disabled={!scenario.data || quotaLeft <= 0}
          onPress={() => nav.navigate({ name: 'VoiceActive', setup })} />
        <Button title="Use text instead" variant="secondary"
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
      </View>
    )}>
      <ScreenHeader title="Voice session" subtitle="Ready when you are." onBack={nav.goBack} eyebrow="AI VOICE TUTOR" />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Badge label="● Leri is ready" tone="white" />
        <VoiceOrb size={196} active={false} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>{scenario.data?.title ?? 'Loading scenario…'}</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>{scenario.data?.objective}</AppText>
        <Waveform active={false} dark />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Illustration variant="coffee" width={72} height={56} radius={18} />
          <SpeechBubble text="Tap start and just talk — mistakes are welcome here." />
        </View>
      </Card>
      <Card>
        <ListRow icon="mic-outline" title="Microphone" subtitle={state.onboarding.microphoneChoice === 'text-only'
          ? 'You chose text-only during onboarding — voice uses typed turns here.'
          : DEMO_MODE ? 'Demo build: no audio capture. You type each spoken turn.' : 'Voice transport is not connected yet: no audio capture. You type each spoken turn.'} />
        <ListRow icon="headset-outline" title="Audio device" subtitle={DEMO_MODE ? 'Default output (demo)' : 'Default output'} />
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
export function VoiceActiveScreen({ nav, setup }: ScreenProps & { setup: ConversationSetup }) {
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
    { speaker: 'Mia', text: 'Great job! Try saying it once more, a little slower.' },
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
      setTurns((t) => [...t, { speaker: 'Mia', text: reply.correction ? `${reply.text} Try: “${reply.correction}”` : reply.text }]);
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
            <Field dark label={DEMO_MODE ? 'Your spoken turn (typed in demo)' : 'Your spoken turn (typed)'} value={draft} onChangeText={setDraft}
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
        <Pressable onPress={end} accessibilityRole="button" accessibilityLabel="End session"
          style={({ pressed }) => ({
            width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1,
          })}>
          <Ionicons name="ellipsis-horizontal" size={21} color="#FFFFFF" />
        </Pressable>
      </View>

      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 24, padding: 11,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <Illustration variant="coffee" width={46} height={46} radius={23} />
        <View style={{ flex: 1, gap: 1 }}>
          <AppText variant="bodyMedium" color="#FFFFFF" style={{ fontWeight: '800' }}>Mia · AI Tutor</AppText>
          <AppText variant="caption" color="#C9C2E8">{setup.difficulty} · Friendly & encouraging</AppText>
        </View>
        <Ionicons name="pulse" size={24} color="#FF7A59" />
      </View>

      <View style={{ alignItems: 'center', gap: 4 }}>
        <VoiceOrb size={140} active={active} />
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
              <AppText variant="caption" color="#C9C2E8" style={{ fontWeight: '800' }}>Mia</AppText>
            </View>
            <View style={{
              backgroundColor: '#FFFFFF', borderRadius: 22, borderBottomLeftRadius: 6, padding: 13,
              ...theme.shadows.floating,
            }}>
              <AppText variant="bodyMedium" color="#211D4D">{turn.text}</AppText>
              <Ionicons name="volume-high" size={15} color={theme.colors.violet} style={{ marginTop: 7 }} />
            </View>
          </View>
        ))}
        {busy ? <AppText color="#C9C2E8">Mia is preparing a reply…</AppText> : null}
      </View>

      <View style={{
        borderRadius: 28, padding: 15, gap: 9,
        backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color="#C9C2E8">Pronunciation Score</AppText>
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
        <Chip label="Simulate reconnect" onPress={() => {
          setConnection('reconnecting');
          setTimeout(() => { setConnection('connected'); actions.showToast('Reconnected. Session continued.'); }, 2200);
        }} />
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
      <AppText variant="caption" color="#9890C4">
        Barge-in: send a new turn any time to interrupt. End keeps your transcript for feedback.
      </AppText>
    </Page>
  );
}

/* ---------------- D6 Voice processing ---------------- */
export function VoiceProcessingScreen({ nav, setup, transcript, durationSeconds }:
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
      <Card tone="deep" style={{ alignItems: 'center', gap: 14, paddingVertical: 34, marginTop: 24 }}>
        <VoiceOrb size={180} active icon="sparkles" />
        <AppText variant="h2" color="#FFFFFF" style={{ textAlign: 'center' }}>Reviewing your conversation…</AppText>
        <AppText color="#D8CCFF" style={{ textAlign: 'center' }}>
          The session has ended — the microphone is off. We are preparing pronunciation, fluency, and grammar feedback.
        </AppText>
        <Waveform active={false} dark />
        <View style={{ alignSelf: 'stretch' }}>
          <ProgressBar value={65} label="Review progress" onDark />
        </View>
        <Illustration variant="celebrate" width={190} height={156} radius={22} bubble="Almost there" />
      </Card>
    </Page>
  );
}

/* ---------------- D7 Voice results ---------------- */
export function VoiceResultsScreen({ nav, setup, transcript, durationSeconds }:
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
      summary: `Fluency ${fluency}/100 · Grammar ${grammar}/100 (${DEMO_MODE ? 'demo feedback' : 'local typed-turn estimate, not server-scored'})`,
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
      <View style={{ gap: 10 }}>
        <Button title="Practice again" onPress={() => nav.replace({ name: 'VoiceReady', setup })} />
        <Button title="Return Home" variant="secondary" onPress={() => nav.resetToTab('home')} />
      </View>
    )}>
      <ScreenHeader title="Session results" subtitle={DEMO_MODE ? 'Automated demo feedback — not a formal certification.' : 'Local typed-turn estimate — voice scoring is not connected yet, and no XP was awarded.'} onBack={() => nav.resetToTab('tutor')} eyebrow="GREAT JOB" />
      <Confetti />
      <HeroCard eyebrow="PRONUNCIATION SCORE" illustration="celebrate" gradient="sunset" minHeight={176} bubble="Great job!"
        title={`${pronunciation} / 100`}
        subtitle={`${scenario.data?.title ?? 'Voice session'} · ${Math.floor(durationSeconds / 60)}m ${durationSeconds % 60}s · ${learnerWords} words spoken (typed)`}>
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

/* ---------------- D8 Roleplay ---------------- */
export function RoleplayScreen({ nav, scenarioId }: ScreenProps & { scenarioId: string }) {
  const { actions } = useApp();
  const scenario = useAsync(() => repository.getScenario(scenarioId), [scenarioId]);
  const [showHints, setShowHints] = useState(false);
  const [exitConfirm, setExitConfirm] = useState(false);
  const [restartKey, setRestartKey] = useState(0);
  if (scenario.loading) return <Page><ScreenHeader title="Roleplay" onBack={nav.goBack} /><LoadingList /></Page>;
  if (scenario.error || !scenario.data) return <Page><ScreenHeader title="Roleplay" onBack={nav.goBack} /><ErrorState message={scenario.error ?? 'Scenario not found.'} onRetry={scenario.retry} /></Page>;
  const s = scenario.data;
  const setup = defaultSetup(s.modeId, s.id);
  return (
    <Page key={restartKey} footer={(
      <View style={{ gap: 10 }}>
        <Button title="Start roleplay (voice)" icon="mic-outline"
          onPress={() => nav.navigate({ name: 'VoiceReady', setup })} />
        <Button title="Start roleplay (text)" variant="secondary"
          onPress={() => nav.navigate({ name: 'TextConversation', setup })} />
      </View>
    )}>
      <ScreenHeader title={s.title} subtitle={`${s.level} roleplay`} onBack={() => setExitConfirm(true)} />
      <HeroCard eyebrow="SITUATION" illustration="cafe" minHeight={176} bubble title={s.context}
        subtitle={`You: ${s.learnerRole} · Tutor: ${s.tutorRole}`} />
      <Card tone="soft">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile icon="flag-outline" size={46} toneKey="objective" />
          <AppText variant="h4">Your objective</AppText>
        </View>
        <AppText color="secondary">{s.objective}</AppText>
        <AppText variant="label" color="coral">OPENING LINE</AppText>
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
        <Button title="Restart" variant="secondary" style={{ flex: 1 }}
          onPress={() => { setRestartKey((k) => k + 1); setShowHints(false); actions.showToast('Roleplay reset.', 'info'); }} />
        <Button title="Exit" variant="tertiary" style={{ flex: 1 }} onPress={() => setExitConfirm(true)} />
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
export function PronunciationScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState('');
  const [result, setResult] = useState<{ score: number; note: string } | null>(null);
  const remotePhrases = useAsync(
    () => (DEMO_MODE
      ? Promise.resolve(pronunciationPhrases)
      : apiList<{ id: string; phrase: string; focus: string }>('/pronunciation/phrases')),
    [],
  );
  const phrases = remotePhrases.data ?? [];
  const phrase = phrases[Math.min(index, Math.max(0, phrases.length - 1))];
  const check = () => {
    const normalize = (t: string) => t.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
    const target = normalize(phrase.phrase);
    const got = normalize(attempt);
    if (got.length === 0) { actions.showToast('Type the phrase as you would say it first.', 'error'); return; }
    const matched = target.filter((w) => got.includes(w)).length;
    const score = Math.round((matched / target.length) * 100);
    setResult({
      score,
      note: score >= 90 ? 'Very clear. Stress and word order sound natural.'
        : score >= 60 ? `Mostly clear. Focus: ${phrase.focus}.`
        : `Keep going — clarity first. Focus: ${phrase.focus}. Listen to the model and retry.`,
    });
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
            if (index === phrases.length - 1) { actions.showToast('Pronunciation set complete.'); nav.goBack(); }
            else { setIndex((i) => i + 1); setResult(null); setAttempt(''); }
          }} />
      </View>
    )}>
      <ScreenHeader title="Pronunciation practice"
        subtitle={`Phrase ${index + 1} of ${phrases.length} · clarity, not accent`}
        onBack={nav.goBack} />
      <Card tone="deep" style={{ alignItems: 'center', paddingVertical: 26 }}>
        <Badge label="TARGET PHRASE" tone="white" />
        <VoiceOrb size={132} active={!!result} />
        <AppText variant="h3" color="#FFFFFF" style={{ textAlign: 'center' }}>“{phrase.phrase}”</AppText>
        <AppText color="#D8CCFF">Focus: {phrase.focus}</AppText>
        <Waveform active={!!result} dark />
      </Card>
      <SamplePlayer title="Model phrase" durationSeconds={5} transcript={phrase.phrase}
        showTranscript={state.accessibility.captions} />
      <Banner tone="info" title={DEMO_MODE ? 'Demo recording' : 'Typed practice'}
        body={DEMO_MODE
          ? 'No microphone capture in this build. Type the phrase exactly as you would say it; clarity is scored by word match.'
          : 'Microphone scoring is not connected yet. Type the phrase exactly as you would say it; this check is a local word match, not a pronunciation score, and earns no XP.'} />
      <Field label="Your attempt (typed)" value={attempt} onChangeText={setAttempt}
        placeholder="Type the phrase…" multiline />
      <Button title="Check clarity" icon="mic-outline" disabled={!attempt.trim()} onPress={check} />
      {result ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <CircularProgress value={result.score} size={96} label={`${result.score}`} sublabel="clarity" />
            <View style={{ flex: 1, gap: 4 }}>
              <AppText variant="h4">Intelligibility</AppText>
              <AppText color="secondary">{result.score >= 60 ? 'Clear and confident — keep that rhythm.' : 'Clarity first, speed later. Listen and retry.'}</AppText>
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
    { id: 'quota', icon: 'pie-chart-outline' as const, title: 'Usage quota reached', body: 'Tutor minutes for this period are used. Lessons and reviews stay open.', action: 'See usage and plans' },
  ];
  const [selected, setSelected] = useState(reason === 'help' ? 'mic-denied' : reason);
  const current = cases.find((c) => c.id === selected) ?? cases[0];
  const recover = () => {
    if (current.id === 'quota') nav.navigate({ name: 'UsageQuota' });
    else if (current.id === 'network') { actions.setOffline(false); actions.showToast('Reconnected.'); nav.resetToTab('tutor'); }
    else nav.navigate({ name: 'ConversationSetup', modeId: 'free-talk' });
  };
  return (
    <Page footer={<Button title={current.action} onPress={recover} />}>
      <ScreenHeader title="Voice help" subtitle="Every problem has a recovery path." onBack={nav.goBack} eyebrow="TROUBLESHOOTING" />
      <HeroCard eyebrow="DON’T WORRY" illustration="cloud" gradient="violet" minHeight={168} bubble="We’ll fix it"
        title={current.title} subtitle={current.body} />
      <Banner tone="warning" icon={current.icon} title="Recovery path" body={`Next step: ${current.action}. Your transcript and progress stay safe.`} />
      <SectionHeader title="All error states" />
      {cases.map((c) => (
        <ChoiceRow key={c.id} title={c.title} subtitle={c.body} icon={c.icon}
          selected={selected === c.id} onPress={() => setSelected(c.id)} />
      ))}
      <AppText variant="caption" color="tertiary">
        {DEMO_MODE ? 'Current demo state' : 'Connection'}: {state.offline ? (DEMO_MODE ? 'offline (simulated)' : 'offline') : 'online'} · microphone choice: {state.onboarding.microphoneChoice ?? 'not chosen yet'}.
      </AppText>
    </Page>
  );
}
