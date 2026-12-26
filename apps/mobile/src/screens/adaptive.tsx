// Adaptive UI (doc 54): mastery, due reviews and the SRS review
// session, rendered only from server data (GET /v1/me/adaptive).
// Demo/offline states say so honestly — no invented mastery or deck.
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Pressable } from '../components/pressable';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AppText, Badge, Banner, Button, Card, Chip, EmptyState, ErrorState,
  Gradient, Illustration, ListenButton, LoadingList, Page, ProgressBar, ScreenHeader,
  SectionHeader, SkillBar, SpeechBubble,
} from '../components/ui';
import { useApp, useStrings } from '../state/AppContext';
import { DEMO_MODE } from '../data/index';
import { errorMessage } from '../data/api';
import {
  AdaptiveState, DueReview, REVIEW_GRADES, ReviewGrade,
  masteryStatusKey, reviewIntervalLabel,
} from '../domain/adaptive';
import { ScreenProps, formatDateTime, skillLabel } from './shared';
import { useTheme } from '../theme/ThemeContext';

/** Per-skill mastery rows. Null mastery renders "no evidence yet",
 *  never a 0/100 bar. */
export function MasteryList({ adaptive, onSkill }: {
  adaptive: AdaptiveState;
  onSkill?: (skill: string) => void;
}) {
  const t = useStrings();
  return (
    <View style={{ gap: 12 }}>
      {adaptive.focusSkill ? (
        <Badge label={t('adaptiveFocusSkill', { v0: skillLabel(adaptive.focusSkill) })} tone="info" />
      ) : null}
      {adaptive.mastery.map((m) => {
        const row = m.mastery === null ? (
          <View style={{ gap: 3 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <AppText variant="bodyMedium">{skillLabel(m.skill)}</AppText>
              <Badge label={t('adaptiveNoEvidence')} tone="soft" />
            </View>
            <AppText variant="caption" color="tertiary">{t('adaptiveNoEvidenceBody')}</AppText>
          </View>
        ) : (
          <View style={{ gap: 3 }}>
            <SkillBar label={skillLabel(m.skill)} score={m.mastery} />
            <AppText variant="caption" color="secondary">
              {t(masteryStatusKey(m.status))} · {m.evidenceCount === 1
                ? t('adaptiveEvidenceOne')
                : t('adaptiveEvidenceCount', { v0: m.evidenceCount })}
            </AppText>
          </View>
        );
        return onSkill ? (
          <Pressable key={m.skill} accessibilityRole="button"
            accessibilityLabel={m.mastery === null
              ? `${skillLabel(m.skill)} ${t('adaptiveNoEvidence')}`
              : t('detailOf100', { v0: skillLabel(m.skill), v1: m.mastery })}
            onPress={() => onSkill(m.skill)}
            style={{ minHeight: 48, justifyContent: 'center' }}>
            {row}
          </Pressable>
        ) : <View key={m.skill}>{row}</View>;
      })}
    </View>
  );
}

/** Due-review entry card (Home). Counts are the server's. */
export function DueReviewsCard({ nav }: ScreenProps) {
  const { state } = useApp();
  const t = useStrings();
  const adaptive = state.adaptive;
  if (DEMO_MODE) return null;
  if (!adaptive) {
    return (
      <Card>
        <AppText variant="h4">{t('adaptiveDueReviews')}</AppText>
        <AppText color="secondary">{state.adaptiveError ?? t('adaptiveLoadFailed')}</AppText>
      </Card>
    );
  }
  const due = adaptive.dueReviewCount;
  return (
    <Card onPress={() => nav.navigate({ name: 'VocabularyReview' })}
      accessibilityLabel={t('adaptiveDueReviews')}>
      <Badge label={t('adaptiveDueReviews')} tone={due > 0 ? 'coral' : 'success'} />
      <AppText variant="h4">
        {due === 0 ? t('adaptiveNoDue') : due === 1 ? t('adaptiveDueOne') : t('adaptiveDueCount', { v0: due })}
      </AppText>
      <AppText color="secondary">
        {t('adaptiveDeckStats', {
          v0: adaptive.reviewDeck.total, v1: adaptive.reviewDeck.new,
          v2: adaptive.reviewDeck.learning, v3: adaptive.reviewDeck.mastered,
        })}
        {due === 0 && adaptive.nextReviewDueAt
          ? ` · ${t('adaptiveNextDue', { v0: formatDateTime(adaptive.nextReviewDueAt) })}` : ''}
      </AppText>
    </Card>
  );
}

/* ---------------- Vocabulary review session ---------------- */
export function VocabularyReviewScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  const { theme } = useTheme();
  const adaptive = state.adaptive;
  // Session queue is a snapshot of the server's due list at entry;
  // grading posts to the server and the schedule it returns is shown.
  const [queue, setQueue] = useState<DueReview[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (DEMO_MODE) return;
    if (!adaptive && !startedRef.current) {
      startedRef.current = true;
      void actions.refreshAdaptive();
    }
    if (adaptive && queue === null) setQueue(adaptive.dueReviews);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adaptive]);

  if (DEMO_MODE) {
    return (
      <Page>
        <ScreenHeader title={t('adaptiveReviewTitle')} onBack={nav.goBack} />
        <EmptyState icon="bookmark-outline" title={t('adaptiveDueReviews')}
          body={t('adaptiveUnavailableDemo')} />
        {state.savedVocabularyIds.length ? (
          <Card>
            <AppText variant="h4">{t('yourSavedWords')}{state.savedVocabularyIds.length})</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {state.savedVocabularyIds.map((id) => (
                <Chip key={id} label={id.replace(/^v-/, '')}
                  onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: id })} />
              ))}
            </View>
          </Card>
        ) : null}
      </Page>
    );
  }

  if (!adaptive || queue === null) {
    return (
      <Page>
        <ScreenHeader title={t('adaptiveReviewTitle')} onBack={nav.goBack} />
        {state.adaptiveError
          ? <ErrorState message={state.adaptiveError} onRetry={() => void actions.refreshAdaptive()} />
          : <LoadingList count={2} />}
      </Page>
    );
  }

  const current = queue[index];
  const grade = async (g: ReviewGrade) => {
    if (!current || busy) return;
    setBusy(true); setError(null);
    try {
      const result = await actions.reviewVocabulary(current.id, g);
      const label = reviewIntervalLabel(result);
      setLastMessage(`${current.word} · ${t(label.key, label.vars)}`);
      setRevealed(false);
      setIndex((i) => i + 1);
    } catch (e) {
      // Same intent key is reused on retry (AppContext), so tapping
      // the grade again cannot double-shift the schedule.
      setError(`${t('adaptiveReviewFailed')} ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page gap={14}>
      <ScreenHeader title={t('adaptiveReviewTitle')}
        subtitle={t('adaptiveDeckStats', {
          v0: adaptive.reviewDeck.total, v1: adaptive.reviewDeck.new,
          v2: adaptive.reviewDeck.learning, v3: adaptive.reviewDeck.mastered,
        })}
        onBack={nav.goBack} />
      {lastMessage ? <Banner tone="success" icon="checkmark-circle-outline" title={lastMessage} /> : null}
      {error ? <Banner tone="warning" icon="alert-circle-outline" title={error} /> : null}

      {!current ? (
        <>
          <EmptyState icon="checkmark-done-outline"
            title={queue.length ? t('adaptiveReviewDone') : t('adaptiveNoDue')}
            body={queue.length ? t('adaptiveReviewDoneBody')
              : adaptive.reviewDeck.total === 0 ? t('adaptiveSaveWordsFirst')
              : adaptive.nextReviewDueAt
                ? t('adaptiveNextDue', { v0: formatDateTime(adaptive.nextReviewDueAt) })
                : t('adaptiveNoDue')} />
          <Button title={t('learningPath')} variant="secondary"
            onPress={() => nav.navigate({ name: 'LearningPath' })} />
        </>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <AppText variant="caption" color="secondary">
              {t('adaptiveReviewProgress', { v0: index + 1, v1: queue.length })}
              {adaptive.dueReviewCount > queue.length
                ? ` · ${t('adaptiveDueCount', { v0: adaptive.dueReviewCount })}` : ''}
            </AppText>
            <ProgressBar value={(index / queue.length) * 100} label={t('adaptiveReviewTitle')} />
          </View>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <Gradient colors={theme.mode === 'dark' ? ['#352B78', '#4E2A63'] : ['#EDE9FE', '#FFE9DE']}
              direction="diagonal" style={{ height: 96, justifyContent: 'flex-end', padding: 14 }}>
              <Illustration variant="reading" width={140} height={96}
                style={{ position: 'absolute', right: 2, bottom: 0 }} />
              <Badge label={current.level} tone="coral" />
            </Gradient>
            <View style={{ padding: 18, gap: 6 }}>
              <AppText variant="display">{current.word}</AppText>
              <AppText color="secondary">
                {current.partOfSpeech ? `${current.phonetic} · ${current.partOfSpeech}` : current.phonetic}
              </AppText>
              <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
                style={{ borderRadius: 18, padding: 14, marginTop: 4 }}>
                <AppText variant="bodyMedium">{current.example}</AppText>
              </Gradient>
              <ListenButton text={current.word} label={t('speechListenWord')} />
              <ListenButton text={current.example} label={t('speechListenExample')} />
              {revealed ? (
                <View style={{ gap: 4, marginTop: 6 }}>
                  <AppText variant="bodyLarge">{current.definition}</AppText>
                  {current.translationId
                    ? <AppText variant="bodyLarge" color="primary">{current.word} = {current.translationId}</AppText>
                    : null}
                </View>
              ) : (
                <View style={{ gap: 8, marginTop: 6 }}>
                  <AppText color="secondary">{t('adaptiveRecallPrompt')}</AppText>
                  <Button title={t('adaptiveReveal')} variant="secondary" size="medium"
                    onPress={() => setRevealed(true)} />
                </View>
              )}
            </View>
          </Card>

          {revealed ? (
            <View style={{ gap: 8 }}>
              <AppText variant="h4">{t('adaptiveHowWell')}</AppText>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {REVIEW_GRADES.map(({ grade: g, labelKey, hintKey }) => (
                  <Pressable key={g} disabled={busy} onPress={() => void grade(g)}
                    accessibilityRole="button" accessibilityLabel={t(labelKey)}
                    style={({ pressed }) => ({
                      flex: 1, opacity: busy ? 0.5 : pressed ? 0.85 : 1,
                      borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6,
                      alignItems: 'center', gap: 2,
                      backgroundColor: theme.colors.surface,
                      borderWidth: 1.5,
                      borderColor: g === 0 ? theme.colors.coral : g === 3 ? theme.colors.mint : theme.colors.border,
                    })}>
                    <Ionicons name={g === 0 ? 'refresh' : g === 1 ? 'fitness-outline' : g === 2 ? 'checkmark' : 'flash'}
                      size={20} color={g === 0 ? theme.colors.coral : theme.colors.violet} />
                    <AppText variant="bodyMedium" style={{ fontWeight: '800' }}>{t(labelKey)}</AppText>
                    <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>{t(hintKey)}</AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Illustration variant="cloud" width={84} height={64} radius={20} />
            <SpeechBubble text={t('sayOutLoudOnceLeriBelievesIn', { v0: current.word })} />
          </View>

          {queue.length - index > 1 ? (
            <>
              <SectionHeader title={t('adaptiveDueList')} />
              <Card>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {queue.slice(index).map((w) => <Chip key={w.id} label={w.word} selected={w.id === current.id} />)}
                </View>
              </Card>
            </>
          ) : null}
        </>
      )}
    </Page>
  );
}
