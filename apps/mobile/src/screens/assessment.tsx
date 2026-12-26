// E1–E6 Assessment (design system §8E). API mode: questions come from a
// server attempt without answer keys, answers autosave to the server,
// and scoring happens server-side on submit (contract 04 §7). Demo mode
// keeps local scoring. Either way the level is an estimate, not
// certification. Session state survives the pause screen via a module
// store.
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  AppText, Badge, Banner, Button, Card, Chip, ChoiceRow, CircularProgress, Confetti,
  Dialog, EmptyState, ErrorState, Field, HeroCard, IconTile, ListRow, LoadingList,
  Illustration, Page, ProgressBar, SamplePlayer, ScreenHeader, SectionHeader,
  SkillBar,
} from '../components/ui';
import { uid, useApp, useAsync } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { AssessmentReviewItem, assessmentApi, errorMessage } from '../data/api';
import {
  AssessmentAnswer, AssessmentQuestion, AssessmentResult, AssessmentTypeId,
  CefrLevel, SkillKey,
} from '../domain/types';
import { formatDate, formatDateTime, ScreenProps, skillLabel } from './shared';
import { assessmentDraftKey, clearDraft, readDraft, writeDraft } from '../data/localDrafts';
import {
  ABANDON_DIALOG_BODY, ASSESSMENT_PAUSE_BODY_API, ASSESSMENT_PAUSE_BODY_DEMO,
  answerCompleteness, assessmentDescriptionCopy, assessmentExpired,
  assessmentPauseExpired, assessmentResultView, assessmentResumeIndex, assessmentRuleLines, assessmentTitleLabel,
  assessmentTypeLabel, levelDisplayLabel,
  mergeServerAnswers, nextLessonCourseAware, parseAssessmentDraft, restoredBannerVisible,
} from '../domain/format';
import { useTheme } from '../theme/ThemeContext';
import { t, tPhrase } from '../i18n/strings';

interface Session {
  /** Server attempt id (API mode); undefined in demo mode. */
  attemptId?: string;
  typeId: AssessmentTypeId;
  questions: AssessmentQuestion[];
  index: number;
  answers: Record<string, string>;
  secondsLeft: number | null;
  /** Server deadline (epoch ms); the pause screen cannot stop it. */
  deadlineAtMs?: number | null;
  startedAt: number;
}

const secondsLeftOf = (s: Session): number | null => (s.deadlineAtMs
  ? Math.max(0, Math.round((s.deadlineAtMs - Date.now()) / 1000))
  : s.secondsLeft);
let session: Session | null = null;

/** Persist the in-progress attempt so a refresh restores it (audit T1).
 *  Keyed by user id: another account never sees these answers. */
function persistSession(userId: string) {
  if (!session || !userId) return;
  writeDraft(assessmentDraftKey(userId, session.typeId), JSON.stringify({
    attemptId: session.attemptId, typeId: session.typeId, userId,
    questions: session.questions, index: session.index, answers: session.answers,
    deadlineAtMs: session.deadlineAtMs ?? null, startedAt: session.startedAt,
    savedAt: Date.now(),
  }));
}

function clearPersistedSession(userId: string, typeId: AssessmentTypeId) {
  if (userId) clearDraft(assessmentDraftKey(userId, typeId));
}

/** Restore after refresh/restart. Uses persisted questions when present;
 *  otherwise re-fetches the same server attempt (start returns the active
 *  attempt) and merges the locally saved answers/index. Returns null
 *  when there is no resumable attempt for this user+type. */
async function restoreSession(userId: string, typeId: AssessmentTypeId): Promise<Session | null> {
  if (session && session.typeId === typeId) return session;
  if (!userId) return null;
  const draft = parseAssessmentDraft(await readDraft(assessmentDraftKey(userId, typeId)), userId, typeId);
  if (!draft) {
    // Q34-S1 cross-context: no local draft (new browser/device) but
    // the server may hold a running attempt. Only fetch it when the
    // types list says one is active — never create an attempt (and
    // start its deadline) from a deep link.
    if (DEMO_MODE) return null;
    const types = await repository.listAssessmentTypes().catch(() => []);
    const active = types.find((t) => t.id === typeId)?.activeAttempt;
    if (!active) return null;
    const attempt = await assessmentApi.startAttempt(typeId);
    if (attempt.attemptId !== active.attemptId) return null;
    const answers = mergeServerAnswers(
      attempt.answers, {}, attempt.questions.map((q) => q.id),
    );
    session = {
      attemptId: attempt.attemptId, typeId, questions: attempt.questions,
      index: assessmentResumeIndex(attempt.questions, answers),
      answers,
      secondsLeft: attempt.timeLimitSeconds ?? null,
      deadlineAtMs: attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null,
      startedAt: Date.now(),
    };
    persistSession(userId);
    return session;
  }
  if (draft.questions.length > 0) {
    session = {
      attemptId: draft.attemptId, typeId,
      questions: draft.questions as AssessmentQuestion[],
      index: Math.min(draft.index, draft.questions.length - 1),
      answers: draft.answers, secondsLeft: null,
      deadlineAtMs: draft.deadlineAtMs, startedAt: draft.startedAt,
    };
    session.secondsLeft = secondsLeftOf(session);
    return session;
  }
  if (DEMO_MODE || !draft.attemptId) return null;
  const attempt = await assessmentApi.startAttempt(typeId);
  if (attempt.attemptId !== draft.attemptId) {
    // The saved attempt is closed; do not resurrect its answers into a
    // different attempt.
    clearPersistedSession(userId, typeId);
    return null;
  }
  const answers = mergeServerAnswers(
    attempt.answers, draft.answers, attempt.questions.map((q) => q.id),
  );
  session = {
    attemptId: attempt.attemptId, typeId, questions: attempt.questions,
    index: assessmentResumeIndex(attempt.questions, answers, draft.index),
    answers,
    secondsLeft: attempt.timeLimitSeconds ?? null,
    deadlineAtMs: attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : draft.deadlineAtMs,
    startedAt: draft.startedAt,
  };
  return session;
}

const levelFor = (pct: number): CefrLevel =>
  pct >= 90 ? 'C1' : pct >= 78 ? 'B2' : pct >= 62 ? 'B1' : pct >= 45 ? 'A2' : pct >= 28 ? 'A1' : 'Pre-A1';

export function scoreSession(s: Session): AssessmentResult {
  const answers: AssessmentAnswer[] = s.questions.map((q) => {
    const value = s.answers[q.id] ?? '';
    if (q.kind === 'multiple-choice' || q.kind === 'listening' || q.kind === 'reading') {
      const correct = Number(value) === q.correctIndex;
      return { questionId: q.id, value, correct, pointsEarned: correct ? q.points : 0 };
    }
    if (q.kind === 'fill-in') {
      const correct = (q.acceptedAnswers ?? []).includes(value.trim().toLowerCase());
      return { questionId: q.id, value, correct, pointsEarned: correct ? q.points : 0 };
    }
    if (q.kind === 'matching') {
      const chosen = value.split('|');
      const correctCount = (q.pairs ?? []).filter((p, i) => chosen[i] === p.right).length;
      const correct = correctCount === (q.pairs ?? []).length;
      return { questionId: q.id, value, correct, pointsEarned: Math.round((correctCount / Math.max(1, (q.pairs ?? []).length)) * q.points) };
    }
    // Open answers: rubric by length + linking words (demo rules).
    const words = value.trim().split(/\s+/).filter(Boolean).length;
    const ratio = words >= 25 ? 1 : words >= 15 ? 0.8 : words >= 8 ? 0.55 : words >= 3 ? 0.3 : 0;
    return { questionId: q.id, value, correct: null, pointsEarned: Math.round(ratio * q.points) };
  });
  const total = s.questions.reduce((sum, q) => sum + q.points, 0);
  const earned = answers.reduce((sum, a) => sum + a.pointsEarned, 0);
  const pct = Math.round((earned / Math.max(1, total)) * 100);
  const skillScores: Partial<Record<SkillKey, number>> = {};
  for (const skill of [...new Set(s.questions.map((q) => q.skill))]) {
    const qs = s.questions.filter((q) => q.skill === skill);
    const max = qs.reduce((sum, q) => sum + q.points, 0);
    const got = answers.filter((a) => qs.some((q) => q.id === a.questionId))
      .reduce((sum, a) => sum + a.pointsEarned, 0);
    skillScores[skill] = Math.round((got / Math.max(1, max)) * 100);
  }
  const sorted = Object.entries(skillScores).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  return {
    id: uid('result'), typeId: s.typeId, completedAt: new Date().toISOString().slice(0, 10),
    scorePercent: pct, estimatedLevel: levelFor(pct), skillScores, answers,
    strengths: sorted.slice(0, 2).map(([skill, score]) => t('strengthIs', { v0: skillLabel(skill), v1: score })),
    priorities: sorted.slice(-2).map(([skill, score]) => t('prioritisePractice', { v0: skillLabel(skill).toLowerCase(), v1: score })),
  };
}

/* ---------------- E1 Assessment center ---------------- */
export function AssessmentCenterScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const types = useAsync(() => repository.listAssessmentTypes(), []);
  return (
    <Page>
      <ScreenHeader title={t('assessmentCenter')} subtitle={t('knowWhereYouStandKindlyAndClearly')} onBack={nav.goBack} eyebrow={t('sKILLCHECK')} />
      <HeroCard variant="soft" illustration="reading" minHeight={118} bubble={t('youCanDoIt')}
        title={t('currentlyEstimated', { v0: levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource) })}
        subtitle={t('resultsEstimateYourLearningLevelToGuide')} />
      {types.loading ? <LoadingList />
        : types.error ? <ErrorState message={types.error} onRetry={types.retry} />
        : (types.data ?? []).map((type, typeIdx) => (
          <Card key={type.id} tone={typeIdx % 2 === 1 ? 'peach' : 'surface'}
            onPress={() => nav.navigate({ name: 'AssessmentInstructions', typeId: type.id })}
            accessibilityLabel={assessmentTitleLabel(type)}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <IconTile icon={type.id === 'placement' ? 'compass' : type.id === 'skill-check' ? 'checkmark-circle' : type.id === 'lesson-quiz' ? 'book' : 'refresh-circle'} size={50} toneKey={type.title} />
              <AppText variant="h4" style={{ flex: 1 }}>{assessmentTitleLabel(type)}</AppText>
            </View>
            <AppText color="secondary">{assessmentDescriptionCopy(type)}</AppText>
            {type.activeAttempt ? (
              <Banner tone="warning" icon="refresh-outline" title={t('assessmentInProgress')}
                body={t('ofAnsweredOnTheServerTapTo', { v0: type.activeAttempt.answeredCount, v1: type.activeAttempt.questionCount, v2: type.activeAttempt.deadlineAt ? t('deadlinePausingDoesNotStopIt', { v0: formatDateTime(type.activeAttempt.deadlineAt) }) : '' })} />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {type.activeAttempt ? (
                <Badge label={t('resumeAnswered', { v0: type.activeAttempt.answeredCount, v1: type.activeAttempt.questionCount })} tone="warning" />
              ) : null}
              <Badge label={t('durationMin', { v0: type.durationMinutes })} tone="info" />
              <Badge label={type.timed ? t('timed') : t('untimed')} tone={type.timed ? 'warning' : 'success'} />
              <Badge label={type.affectsPath ? t('updatesYourPath') : t('practiceOnly')} />
              {type.availableAt && new Date(type.availableAt).getTime() > Date.now() ? (
                <Badge label={t('retakeFrom', { v0: formatDate(type.availableAt.slice(0, 10)) })} tone="warning" />
              ) : null}
            </View>
          </Card>
        ))}
      <SectionHeader title={t('pastResults')} />
      {state.assessmentResults.length === 0 ? (
        <EmptyState icon="clipboard-outline" title={t('noResultsYet')}
          body={t('finishAnAssessmentAndYourScoreSkill')} />
      ) : state.assessmentResults.map((result) => (
        <Card key={result.id} onPress={() => nav.navigate({ name: 'AssessmentResult', resultId: result.id })}
          accessibilityLabel={t('resultPercent', { v0: result.scorePercent })}>
          <AppText variant="bodyMedium">{assessmentTypeLabel(result.typeId)} · {result.scorePercent}/100</AppText>
          <AppText variant="caption" color="secondary">{formatDate(result.completedAt)} · {assessmentResultView(result).pastLabel}</AppText>
        </Card>
      ))}
    </Page>
  );
}

/* ---------------- E2 Instructions ---------------- */
export function AssessmentInstructionsScreen({ nav, typeId }: ScreenProps & { typeId: AssessmentTypeId }) {
  const { state } = useApp();
  const types = useAsync(() => repository.listAssessmentTypes(), []);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumable, setResumable] = useState(0);
  const type = (types.data ?? []).find((t) => t.id === typeId);
  useEffect(() => {
    let alive = true;
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    if (!userId) return undefined;
    void readDraft(assessmentDraftKey(userId, typeId)).then((raw) => {
      const draft = parseAssessmentDraft(raw, userId, typeId);
      if (alive && draft && !assessmentExpired(draft.deadlineAtMs)) {
        setResumable(Object.values(draft.answers).filter((v) => v.trim()).length);
      }
    });
    return () => { alive = false; };
  }, [state.user.id, typeId]);
  // Q34-S1: the server attempt counts too — a fresh context has no
  // local draft but the attempt (and its deadline) is still running.
  const activeAttempt = type?.activeAttempt ?? null;
  const resumableCount = Math.max(resumable, activeAttempt?.answeredCount ?? 0);
  const hasResumable = resumableCount > 0 || Boolean(activeAttempt);
  const start = async () => {
    if (!type) return;
    setStarting(true); setError(null);
    try {
      if (DEMO_MODE) {
        // Q34-R1/S1: demo runs on the same deadline as the real app
        // (pausing does not stop it) and resuming a demo draft keeps
        // its answers, position, and original deadline.
        const draft = parseAssessmentDraft(
          await readDraft(assessmentDraftKey('demo', typeId)), 'demo', typeId,
        );
        const liveDraft = draft && !assessmentExpired(draft.deadlineAtMs) ? draft : null;
        const questions = liveDraft && liveDraft.questions.length > 0
          ? liveDraft.questions as AssessmentQuestion[]
          : await repository.getAssessmentQuestions(typeId);
        const answers = mergeServerAnswers(
          undefined, liveDraft?.answers ?? {}, questions.map((q) => q.id),
        );
        const deadlineAtMs = type.timed
          ? (liveDraft?.deadlineAtMs ?? Date.now() + type.durationMinutes * 60_000)
          : null;
        session = {
          typeId, questions,
          index: assessmentResumeIndex(questions, answers, liveDraft?.index),
          answers,
          secondsLeft: deadlineAtMs
            ? Math.max(0, Math.round((deadlineAtMs - Date.now()) / 1000)) : null,
          deadlineAtMs,
          startedAt: liveDraft?.startedAt ?? Date.now(),
        };
      } else {
        const attempt = await assessmentApi.startAttempt(typeId);
        // Start returns the existing active attempt: merge any locally
        // saved answers/index for that same attempt (refresh resume),
        // never carry answers into a different attempt.
        const userId = state.user.id;
        const draft = parseAssessmentDraft(
          await readDraft(assessmentDraftKey(userId, typeId)), userId, typeId,
        );
        const sameAttempt = draft?.attemptId === attempt.attemptId;
        // Q34-S1: server answers are restored even with no local
        // draft (fresh context); a same-attempt local draft overlays
        // them, a different attempt's draft never leaks in.
        const answers = mergeServerAnswers(
          attempt.answers,
          sameAttempt ? draft.answers : {},
          attempt.questions.map((q) => q.id),
        );
        session = {
          attemptId: attempt.attemptId,
          typeId, questions: attempt.questions,
          index: assessmentResumeIndex(
            attempt.questions, answers, sameAttempt ? draft.index : undefined,
          ),
          answers,
          secondsLeft: attempt.timeLimitSeconds ?? null,
          deadlineAtMs: attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null,
          startedAt: sameAttempt ? draft.startedAt : Date.now(),
        };
        if (draft && !sameAttempt) clearPersistedSession(userId, typeId);
      }
      persistSession(DEMO_MODE ? 'demo' : state.user.id);
      nav.replace({ name: 'AssessmentQuestion', typeId });
    } catch (e) {
      setError(errorMessage(e, t('couldNotStartTheAssessment')));
    } finally { setStarting(false); }
  };
  const cooldownUntil = type?.availableAt && new Date(type.availableAt).getTime() > Date.now()
    ? type.availableAt : null;
  return (
    <Page footer={(
      <Button title={cooldownUntil ? t('retakeFrom', { v0: formatDate(cooldownUntil) }) : hasResumable ? t('resumeAssessmentAnswered', { v0: resumableCount }) : t('iUnderstandStart')}
        loading={starting} disabled={!type || Boolean(cooldownUntil)} onPress={start} />
    )}>
      <ScreenHeader title={type ? assessmentTitleLabel(type) : t('assessment')} subtitle={type?.timed ? t('readThisBeforeTheTimerStarts') : t('readThisBeforeYouStartThisOne')} onBack={nav.goBack} eyebrow={t('bEFOREYOUBEGIN')} />
      {type ? (
        <HeroCard variant="soft" illustration="cloud" minHeight={112}
          title={t('breatheYouVePreparedForThis')}
          subtitle={type.skills.map(skillLabel).join(' · ')} />
      ) : null}
      {types.loading ? <LoadingList count={2} /> : type ? (
        <>
          <Card>
            <AppText variant="h4">{t('format')}</AppText>
            <AppText color="secondary">{assessmentDescriptionCopy(type)}</AppText>
            <AppText color="secondary">{t('skills54F1')} {type.skills.map(skillLabel).join(', ')}{t('about')} {type.durationMinutes} {t('minutes0C7B')}</AppText>
          </Card>
          <Card>
            <AppText variant="h4">{t('rules')}</AppText>
            <AppText color="secondary">• {DEMO_MODE ? t('answersAreKeptOnThisDeviceIn') : t('answersAutosaveToTheServerAsYouF776')}</AppText>
            {assessmentRuleLines(type).map((line) => (
              <AppText key={line} color="secondary">• {line}</AppText>
            ))}
          </Card>
          {state.offline ? <Banner tone="warning" icon="cloud-offline-outline" title={t('youAreOffline')}
            body={t('questionsCannotLoadUntilYouReconnectNothing')} /> : null}
          {cooldownUntil ? (
            <Banner tone="warning" icon="time-outline" title={t('retakeCooldown')}
              body={t('youSubmittedThisRecentlySoTheRetake', { v0: formatDateTime(cooldownUntil) })} />
          ) : null}
          {hasResumable ? <Banner tone="info" icon="refresh-outline" title={t('assessmentInProgress')}
            body={t('youHaveSavedAnswerFromBeforeResuming', { v0: resumableCount, v1: resumableCount === 1 ? '' : 's', v2: activeAttempt ? t('ofOnTheServer', { v0: activeAttempt.answeredCount, v1: activeAttempt.questionCount }) : '', v3: activeAttempt?.deadlineAt ? t('andTheOriginalDeadlineWhichKeepsRunning', { v0: formatDateTime(activeAttempt.deadlineAt) }) : t('andTheOriginalDeadline') })} /> : null}
          {error ? <Banner tone="danger" title={t('couldNotStart')} body={error} /> : null}
        </>
      ) : <ErrorState message={t('assessmentTypeNotFound')} onRetry={types.retry} />}
    </Page>
  );
}

/* ---------------- E3 Question screens ---------------- */
export function AssessmentQuestionScreen({ nav, typeId }: ScreenProps & { typeId: AssessmentTypeId }) {
  const { state, actions } = useApp();
  const { theme } = useTheme();
  const [, force] = useState(0);
  const [submitConfirm, setSubmitConfirm] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const autoSubmittedRef = React.useRef(false);
  const submitRef = React.useRef<() => Promise<void>>(async () => undefined);
  const [restoring, setRestoring] = useState(!(session && session.typeId === typeId));
  const [restored, setRestored] = useState(false);
  const [restoredAt, setRestoredAt] = useState<{ step: number; at: number } | null>(null);
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const s = session && session.typeId === typeId ? session : null;
  // Refresh mid-assessment: restore attempt + answers + index (T1)
  // instead of "No assessment in progress" while the deadline runs.
  useEffect(() => {
    if (session && session.typeId === typeId) { setRestoring(false); return undefined; }
    let alive = true;
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    if (!userId) {
      // Bootstrap still loading after refresh: keep the restoring state
      // until we know whose attempt to restore.
      if (state.bootStatus !== 'loading') setRestoring(false);
      return undefined;
    }
    void (async () => {
      // QA29 T3: an attempt whose deadline passed while away must
      // say so — never vanish into a generic empty state.
      const draft = parseAssessmentDraft(
        await readDraft(assessmentDraftKey(userId, typeId)), userId, typeId,
      );
      if (draft && assessmentExpired(draft.deadlineAtMs)) {
        clearPersistedSession(userId, typeId);
        if (session?.typeId === typeId) session = null;
        if (alive) {
          setExpiredNotice(
            t('yourPreviousAttemptRanOutOfTime', { v0: assessmentTypeLabel(typeId) })
            + t('expiredAttemptAnswered', { v0: Object.values(draft.answers).filter((v) => v.trim()).length })
            + t('expiredAttemptBody'),
          );
          setRestoring(false);
        }
        return;
      }
      const restoredSession = await restoreSession(userId, typeId);
      return restoredSession;
    })()
      .then((restoredSession) => {
        if (!alive || expiredNotice) return;
        if (restoredSession) {
          setRestored(true);
          setRestoredAt({ step: restoredSession.index, at: Date.now() });
        }
        setRestoring(false);
        force((n) => n + 1);
      })
      .catch((e) => {
        if (!alive) return;
        setSaveError(t('couldNotRestoreYourAssessmentYourSaved', { v0: errorMessage(e) }));
        setRestoring(false);
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeId, state.user.id, state.bootStatus]);
  useEffect(() => {
    if (!s || (s.secondsLeft === null && !s.deadlineAtMs)) return;
    const id = setInterval(() => {
      if (!session) return;
      if (session.deadlineAtMs) {
        session.secondsLeft = secondsLeftOf(session);
      } else if (session.secondsLeft !== null) {
        session.secondsLeft = Math.max(0, session.secondsLeft - 1);
      }
      force((n) => n + 1);
      if (session.secondsLeft === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitRef.current();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [s?.typeId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s && restoring) {
    return (
      <Page>
        <ScreenHeader title={t('assessment')} onBack={nav.goBack} />
        <Banner tone="info" icon="refresh-outline" title={t('restoringYourAssessment')}
          body={t('bringingBackYourSavedAnswersAndThe')} />
        <LoadingList count={2} />
      </Page>
    );
  }
  if (!s) {
    return (
      <Page footer={<Button title={t('goToAssessmentCenter')} onPress={() => nav.replace({ name: 'AssessmentCenter' })} />}>
        <ScreenHeader title={t('assessment')} onBack={nav.goBack} />
        {expiredNotice ? (
          <Banner tone="warning" icon="timer-outline" title={t('attemptExpired')} body={expiredNotice} />
        ) : null}
        <EmptyState icon="clipboard-outline" illustration="reading"
          title={expiredNotice ? t('thatAttemptHasEnded') : t('noAssessmentInProgress')}
          body={expiredNotice
            ? t('startAgainFromTheAssessmentCenterWhenever')
            : t('startFromTheAssessmentCenterSoInstructions')} />
        <Card onPress={() => nav.replace({ name: 'AssessmentInstructions', typeId: 'placement' })}
          accessibilityLabel={t('placementTest12MinutesTimed')}>
          <ListRow icon="clipboard-outline" title={t('placementTest')}
            subtitle={t('copy12MinTimedUpdatesYourPath')} />
        </Card>
        <Card tone="soft">
          <AppText variant="h4">{t('beforeYouStart')}</AppText>
          <AppText color="secondary">{t('findAQuietMinuteAnswerHonestlyAnd')}</AppText>
        </Card>
        <Card onPress={() => nav.replace({ name: 'AssessmentInstructions', typeId: 'skill-check' })}
          accessibilityLabel={t('skillCheck6MinutesUntimed')}>
          <ListRow icon="checkmark-circle-outline" title={t('skillCheck')}
            subtitle={t('copy6MinUntimedPracticeOnly')} />
        </Card>
      </Page>
    );
  }
  const question = s.questions[s.index];
  const answer = s.answers[question.id] ?? '';
  const answeredCount = Object.keys(s.answers).filter((k) => s.answers[k]?.trim()).length;
  const setAnswer = (value: string) => {
    s.answers[question.id] = value;
    persistSession(DEMO_MODE ? 'demo' : state.user.id);
    force((n) => n + 1);
    if (!DEMO_MODE && s.attemptId) {
      assessmentApi.saveAnswer(s.attemptId, question.id, value)
        .then(() => setSaveError(null))
        .catch((e) => setSaveError(t('answerNotSavedYetItWillBe', { v0: errorMessage(e) })));
    }
  };
  const submit = async () => {
    if (DEMO_MODE || !s.attemptId) {
      const result = scoreSession(s);
      actions.addAssessmentResult(result);
      actions.addHistory({
        title: t('assessmentB6FA', { v0: typeId.replace('-', ' ') }), type: 'assessment',
        durationMinutes: Math.max(1, Math.round((Date.now() - s.startedAt) / 60000)),
        scoreLabel: `${result.scorePercent}/100`, xpEarned: 30,
      });
      actions.addXp(30, 5);
      clearPersistedSession('demo', typeId);
      session = null;
      nav.replace({ name: 'AssessmentResult', resultId: result.id });
      return;
    }
    setSubmitting(true);
    try {
      // Re-send every answer so nothing is lost to an earlier autosave
      // failure, then let the server score the attempt.
      for (const q of s.questions) {
        const value = s.answers[q.id];
        if (value !== undefined) await assessmentApi.saveAnswer(s.attemptId, q.id, value);
      }
      const result = await assessmentApi.submitAttempt(s.attemptId);
      actions.addAssessmentResult(result);
      clearPersistedSession(state.user.id, typeId);
      session = null;
      void actions.refreshBootstrap().catch(() => undefined);
      nav.replace({ name: 'AssessmentResult', resultId: result.id });
    } catch (e) {
      const msg = errorMessage(e);
      if (/deadline|expired/i.test(msg)) {
        clearPersistedSession(state.user.id, typeId);
        session = null;
        setExpiredNotice(
          t('timeRanOutBody'),
        );
        force((n) => n + 1);
      } else {
        setSaveError(t('couldNotSubmitYourAnswersAreKept', { v0: msg }));
      }
    } finally { setSubmitting(false); }
  };
  submitRef.current = submit;
  const completeness = answerCompleteness(question, answer);
  const timeLabel = s.secondsLeft === null ? t('untimed')
    : t('left', { v0: Math.floor(s.secondsLeft / 60), v1: String(s.secondsLeft % 60).padStart(2, '0') });
  return (
    <Page footer={(
      <View style={{ gap: 8 }}>
        {!completeness.complete && s.index !== s.questions.length - 1 ? (
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}
            accessibilityLiveRegion="polite">
            {question.kind === 'matching'
              ? t('matchAllPairsToContinueMatched', { v0: completeness.total, v1: completeness.matched, v2: completeness.total })
              : t('answerThisQuestionToContinue')}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title={t('previous')} variant="secondary" disabled={s.index === 0} style={{ flex: 1 }}
            onPress={() => { s.index -= 1; persistSession(DEMO_MODE ? 'demo' : state.user.id); force((n) => n + 1); }} />
          {s.index === s.questions.length - 1
            ? <Button title={t('submitAssessment8094')} loading={submitting} style={{ flex: 2 }} onPress={() => setSubmitConfirm(true)} />
            : <Button title={t('nextQuestion')} style={{ flex: 2 }} disabled={!completeness.complete}
                onPress={() => { s.index += 1; persistSession(DEMO_MODE ? 'demo' : state.user.id); force((n) => n + 1); }} />}
        </View>
      </View>
    )}>
      <ScreenHeader title={t('questionOf', { v0: s.index + 1, v1: s.questions.length })}
        subtitle={`${skillLabel(question.skill)} · ${skillLabel(question.kind.replace('-', ' '))} · ${timeLabel}`}
        onBack={() => nav.navigate({ name: 'AssessmentPause', typeId })}
        right={<Button title={t('pause')} size="small" variant="secondary"
          onPress={() => nav.navigate({ name: 'AssessmentPause', typeId })} />} />
      <ProgressBar value={(answeredCount / s.questions.length) * 100} label={t('questionsAnswered')} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Illustration variant="reading" width={76} height={58} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {answeredCount === 0 ? t('firstQuestionTrustYourInstinct') : t('answeredSteadyAndConfident', { v0: answeredCount })}
        </AppText>
        <Badge label={timeLabel} tone="coral" />
      </View>
      {restored && restoredAt && restoredBannerVisible({
        shownStep: restoredAt.step, currentStep: s.index, shownAt: restoredAt.at, now: Date.now(),
      }) ? (
        <Banner tone="info" icon="refresh-outline" title={t('assessmentRestored')}
          body={DEMO_MODE ? t('yourSavedAnswersAndRemainingTimeWere') : t('yourSavedAnswersAndRemainingTimeWere788C')}
          onDismiss={() => setRestored(false)} />
      ) : null}
      {saveError ? <Banner tone="warning" icon="cloud-offline-outline" title={t('savingProblem')} body={saveError} /> : null}
      {s.secondsLeft !== null && s.secondsLeft <= 60 ? (
        <Banner tone="warning" icon="timer-outline" title={t('oneMinuteLeft')}
          body={t('whenTheTimerReachesZeroYourAnswers')} />
      ) : null}
      <Card>
        <AppText variant="h4">{question.prompt}</AppText>
        {question.passage ? (
          <View style={{ backgroundColor: theme.colors.lavenderSoft, borderRadius: 18, padding: 16 }}>
            <AppText>{question.passage}</AppText>
          </View>
        ) : null}
        {question.kind === 'listening' && question.transcript ? (
          <SamplePlayer title={t('listeningQuestion')} durationSeconds={20}
            transcript={question.transcript} showTranscript={state.accessibility.captions} />
        ) : null}
        {(question.kind === 'multiple-choice' || question.kind === 'listening' || question.kind === 'reading')
          ? (question.options ?? []).map((option, i) => (
            <ChoiceRow key={option} title={option} selected={answer === String(i)}
              onPress={() => setAnswer(String(i))} />
          ))
          : question.kind === 'fill-in' ? (
            <Field label={t('yourAnswer')} value={answer} onChangeText={setAnswer}
              autoCapitalize="none" placeholder={t('typeOneWord')} />
          ) : question.kind === 'matching' ? (
            <View style={{ gap: 12 }}>
              <AppText variant="caption" color="secondary">
                {t('matchEveryWordOnTheLeftWith')}{completeness.matched}/{completeness.total} {t('matched')} </AppText>
              {(question.matchingLeft ?? (question.pairs ?? []).map((pair) => pair.left)).map((left, i) => {
                const chosen = answer.split('|');
                const rights = question.matchingRight ?? (question.pairs ?? []).map((pair) => pair.right);
                return (
                  <View key={left} style={{ gap: 6 }}>
                    <AppText variant="bodyMedium">{left}</AppText>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {rights.map((right, ri) => (
                        <Chip key={`${right}-${ri}`} label={right} selected={chosen[i] === right}
                          onPress={() => {
                            // PF07-R: one meaning, one word — picking a
                            // meaning already used elsewhere moves it
                            // instead of duplicating it across rows.
                            const next = [...chosen];
                            for (let j = 0; j < next.length; j += 1) {
                              if (j !== i && next[j] === right) next[j] = '';
                            }
                            next[i] = right;
                            setAnswer(next.join('|'));
                          }} />
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <>
              {question.kind === 'spoken' ? (
                <Banner tone="info" title={t('spokenResponseTyped')}
                  body={t('typeWhatYouWouldSayOpenAnswers')} />
              ) : null}
              <Field label={question.kind === 'spoken' ? t('yourSpokenAnswerTyped') : t('yourWrittenAnswer')}
                value={answer} onChangeText={setAnswer} multiline
                placeholder={t('write23Sentences')}
                hint={t('words', { v0: answer.trim() ? answer.trim().split(/\s+/).length : 0 })} />
            </>
          )}
      </Card>
      <AppText variant="caption" color="tertiary">
        {answeredCount} of {s.questions.length} {t('answered')}{DEMO_MODE ? t('answersAreKeptIfYouPauseOr') : t('answersAutosaveToTheServerAsYou')}
      </AppText>
      <Dialog visible={submitConfirm} title={t('submitAssessment')}
        body={t('ofQuestionsAnsweredYouCanReviewExplanations', { v0: answeredCount, v1: s.questions.length })}
        confirmLabel={t('submit')} cancelLabel={t('keepAnswering')}
        onConfirm={() => { setSubmitConfirm(false); void submit(); }}
        onCancel={() => setSubmitConfirm(false)} />
    </Page>
  );
}

/* ---------------- E4 Pause ---------------- */
export function AssessmentPauseScreen({ nav, typeId }: ScreenProps & { typeId: AssessmentTypeId }) {
  const { state, actions } = useApp();
  const [abandon, setAbandon] = useState(false);
  const [, force] = useState(0);
  const s = session && session.typeId === typeId ? session : null;
  // QA32 S2: an attempt that expired while paused is dead — say so
  // here too, never offer Resume into a closed attempt.
  const expired = Boolean(s && assessmentPauseExpired(s.deadlineAtMs));
  useEffect(() => {
    if (session && session.typeId === typeId) return;
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    if (userId) void restoreSession(userId, typeId).then(() => force((n) => n + 1)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeId, state.user.id]);
  useEffect(() => {
    if (!s?.deadlineAtMs) return;
    const id = setInterval(() => {
      if (session) session.secondsLeft = secondsLeftOf(session);
      force((n) => n + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [s?.deadlineAtMs]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page footer={(
      <View style={{ gap: 10 }}>
        {s && expired ? (
          <Button title={t('goToAssessmentCenter')}
            onPress={() => {
              clearPersistedSession(DEMO_MODE ? 'demo' : state.user.id, typeId);
              session = null;
              nav.replace({ name: 'AssessmentCenter' });
            }} />
        ) : s ? (
          <>
            <Button title={t('resumeAssessment')}
              onPress={() => nav.replace({ name: 'AssessmentQuestion', typeId })} />
            <Button title={t('abandonAssessment')} variant="secondary" onPress={() => setAbandon(true)} />
          </>
        ) : (
          <Button title={t('goToAssessmentCenter')}
            onPress={() => nav.replace({ name: 'AssessmentCenter' })} />
        )}
      </View>
    )}>
      <ScreenHeader title={expired ? t('attemptExpired') : t('assessmentPaused')}
        subtitle={expired ? t('theDeadlinePassedWhileYouWereAway') : t('takeABreathYourAnswersAreSaved')}
        onBack={() => (expired
          ? nav.replace({ name: 'AssessmentCenter' })
          : nav.replace({ name: 'AssessmentQuestion', typeId }))} />
      {expired ? (
        <Banner tone="warning" icon="timer-outline" title={t('attemptExpired')}
          body={t('thisAttemptRanOutOfTimeAnd')} />
      ) : null}
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 16 }}>
        <Illustration variant="cloud" width={176} height={132} radius={24} bubble={t('takeABreath')} />
        <CircularProgress value={s ? (Object.keys(s.answers).length / s.questions.length) * 100 : 0}
          label={s ? `${Object.keys(s.answers).filter((k) => s.answers[k]?.trim()).length}/${s.questions.length}` : '0'}
          sublabel={t('answeredBEF4')} />
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          {!s
            ? t('noAssessmentInProgress924D')
            : s.secondsLeft !== null
              ? t('leftPausingDoesNotStopTheDeadline', { v0: Math.floor((s.secondsLeft ?? 0) / 60), v1: String((s.secondsLeft ?? 0) % 60).padStart(2, '0') })
              : t('thisAssessmentIsUntimed')}
        </AppText>
      </Card>
      <Banner tone="info" title={t('interruptions')}
        body={tPhrase(DEMO_MODE ? ASSESSMENT_PAUSE_BODY_DEMO : ASSESSMENT_PAUSE_BODY_API)} />
      <Dialog visible={abandon} title={t('abandonThisAssessment')}
        body={tPhrase(ABANDON_DIALOG_BODY)}
        confirmLabel={t('abandon')} cancelLabel={t('keepMyAnswers')} destructive
        onConfirm={() => {
          const attemptId = s?.attemptId;
          clearPersistedSession(DEMO_MODE ? 'demo' : state.user.id, typeId);
          session = null; setAbandon(false);
          if (!DEMO_MODE && attemptId) {
            assessmentApi.abandonAttempt(attemptId)
              .catch((e) => actions.showToast(t('abandonNotRecorded', { v0: errorMessage(e) }), 'error'));
          }
          nav.replace({ name: 'AssessmentCenter' });
        }}
        onCancel={() => setAbandon(false)} />
    </Page>
  );
}

/* ---------------- E5 Result ---------------- */
export function AssessmentResultScreen({ nav, resultId }: ScreenProps & { resultId: string }) {
  const { state } = useApp();
  const inState = state.assessmentResults.find((r) => r.id === resultId);
  const fetched = useAsync<AssessmentResult | null>(
    () => (DEMO_MODE || inState ? Promise.resolve(null) : assessmentApi.result(resultId)),
    [resultId, Boolean(inState)],
  );
  const result = inState ?? fetched.data ?? undefined;
  const questions = useAsync(
    () => (DEMO_MODE ? repository.getAssessmentQuestions(result?.typeId ?? 'placement') : Promise.resolve([])),
    [result?.typeId],
  );
  const lessons = useAsync(() => repository.listLessons(), []);
  const courses = useAsync(() => repository.listCourses(), []);
  if (!result) {
    return (
      <Page footer={<Button title={t('assessmentCenter')} onPress={() => nav.replace({ name: 'AssessmentCenter' })} />}>
        <ScreenHeader title={t('result')} onBack={nav.goBack} />
        {fetched.loading ? <LoadingList count={2} />
          : fetched.error ? <ErrorState message={fetched.error} onRetry={fetched.retry} />
          : (
            <EmptyState icon="clipboard-outline" title={t('resultNotFound')}
              body={DEMO_MODE ? t('thisResultCouldNotBeLoaded') : t('thisResultCouldNotBeLoadedFrom')} />
          )}
      </Page>
    );
  }
  const labelize = (items: string[]) => items.map((item) => (
    /^[a-z-]+$/.test(item) ? skillLabel(item) : item
  ));
  const view = assessmentResultView(result);
  const nextLesson = nextLessonCourseAware(lessons.data ?? [], courses.data ?? [],
    state.progress.completedLessonIds,
    { inProgressLessonId: state.progress.inProgressLessonId, estimatedLevel: state.user.estimatedLevel });
  const nextLessonId = nextLesson?.id ?? (DEMO_MODE ? 'l-grammar-1' : null);
  return (
    <Page footer={(
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('continueLearning')} variant="secondary" style={{ flex: 1 }}
          onPress={() => (nextLessonId
            ? nav.resetToTab('learn', { name: 'LessonOverview', lessonId: nextLessonId })
            : nav.resetToTab('learn'))} />
        <Button title={t('reviewAnswers')} style={{ flex: 1.2 }} onPress={() => nav.navigate({ name: 'AnswerReview', resultId })} />
      </View>
    )}>
      <ScreenHeader title={t('yourResult')} subtitle={`${assessmentTypeLabel(result.typeId)} · ${formatDate(result.completedAt)}`} onBack={nav.goBack} />
      {view.celebrate ? <Confetti /> : null}
      <HeroCard variant="compact" illustration="celebrate" gradient="sunset"
        bubble={view.celebrate ? t('wellDone') : t('keepGoing')} minHeight={132}
        title={view.headline}
        subtitle={t('questions', { v0: view.subline, v1: result.answers.length })} />
      {result.submittedLate ? (
        <Banner tone="warning" icon="timer-outline" title={t('submittedAfterTheDeadline')}
          body={t('yourAnswersWereScoredAsTheyWere')} />
      ) : null}
      <SectionHeader title={t('skillBreakdown')} />
      <Card>
        {Object.entries(result.skillScores).map(([skill, score]) => (
          <SkillBar key={skill} label={skillLabel(skill)} score={score ?? 0} />
        ))}
      </Card>
      <Card>
        <AppText variant="h4">{t('strengths')}</AppText>
        {result.strengths.length
          ? labelize(result.strengths).map((s) => <AppText key={s} color="secondary">• {s}</AppText>)
          : <AppText color="secondary">{t('noClearStrengthYetEverySkillIs')}</AppText>}
        <AppText variant="h4">{t('improvementPriorities')}</AppText>
        {labelize(result.priorities).map((p) => <AppText key={p} color="secondary">• {p}</AppText>)}
      </Card>
      <Card>
        <AppText variant="h4">{t('recommendedPlan')}</AppText>
        <AppText color="secondary">
          {state.learningPrefs.dailyGoalMinutes} {t('minutesADayOneLessonOneShort')}{result.typeId === 'placement' || result.typeId === 'periodic-review'
            ? t('yourEstimatedLevelIsNow', { v0: result.estimatedLevel })
            : t('thisPracticeCheckDoesNotChangeYour')}
        </AppText>
        <AppText variant="caption" color="tertiary">
          {DEMO_MODE
            ? (questions.data ? t('questionsScoredLocally', { v0: questions.data.length }) : '')
            : t('questionsScoredByTheServer', { v0: result.answers.length, v1: result.xpEarned ? t('xP', { v0: result.xpEarned }) : t('noXPThisTimeAssessmentXPIs'), v2: view.scoringNote ? ` ${view.scoringNote}` : '' })}
        </AppText>
      </Card>
    </Page>
  );
}

/* ---------------- E6 Answer review ---------------- */
export function AnswerReviewScreen({ nav, resultId }: ScreenProps & { resultId: string }) {
  const { state } = useApp();
  const result = state.assessmentResults.find((r) => r.id === resultId);
  const questions = useAsync(
    () => (DEMO_MODE ? repository.getAssessmentQuestions(result?.typeId ?? 'placement') : Promise.resolve([])),
    [result?.typeId],
  );
  const review = useAsync<AssessmentReviewItem[]>(
    () => (DEMO_MODE ? Promise.resolve([]) : assessmentApi.review(resultId)),
    [resultId],
  );
  const [filter, setFilter] = useState<'all' | 'mistakes'>('all');
  const fetched = useAsync<AssessmentResult | null>(
    () => (DEMO_MODE || result ? Promise.resolve(null) : assessmentApi.result(resultId)),
    [resultId, Boolean(result)],
  );
  const effectiveResult = result ?? fetched.data ?? undefined;
  if (!effectiveResult) {
    return (
      <Page><ScreenHeader title={t('answerReview')} onBack={nav.goBack} />
        <EmptyState icon="clipboard-outline" title={t('resultNotFound')} body={t('takeAnAssessmentToReviewAnswersHere')} />
      </Page>
    );
  }
  const demoRows = (questions.data ?? []).map((q) => ({
    q, answer: effectiveResult.answers.find((a) => a.questionId === q.id),
  }));
  const serverRows = (review.data ?? []).map((item) => ({
    q: {
      ...item.question,
      correctIndex: item.correctIndex,
      acceptedAnswers: item.acceptedAnswers,
      pairs: item.pairs,
      explanation: item.explanation,
    },
    answer: {
      questionId: item.question.id, value: item.yourAnswer,
      correct: item.correct, pointsEarned: item.pointsEarned,
    },
  }));
  const rows = (DEMO_MODE ? demoRows : serverRows)
    .filter(({ answer }) => filter === 'all' || answer?.correct === false);
  const displayAnswer = (q: AssessmentQuestion, value: string) => {
    if (!value) return '(no answer)';
    if (q.options && /^\d+$/.test(value)) return q.options[Number(value)] ?? value;
    return value.replace(/\|/g, ' · ');
  };
  const expected = (q: AssessmentQuestion) => {
    if (q.options && q.correctIndex !== undefined) return q.options[q.correctIndex];
    if (q.acceptedAnswers) return q.acceptedAnswers[0];
    if (q.pairs) return q.pairs.map((p) => `${p.left} → ${p.right}`).join(' · ');
    return 'Rubric: clear structure, accurate forms, enough detail.';
  };
  return (
    <Page footer={(
      <Button title={t('retryThisAssessment')}
        onPress={() => nav.replace({ name: 'AssessmentInstructions', typeId: effectiveResult.typeId })} />
    )}>
      <ScreenHeader title={t('answerReview')} subtitle={`${effectiveResult.scorePercent}/100 · ${assessmentResultView(effectiveResult).pastLabel}`} onBack={nav.goBack} eyebrow={t('lEARNFROMEACHONE')} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={92} height={68} radius={20} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {t('everyMistakeBelowComesWithTheWhy')} </AppText>
        <CircularProgress value={effectiveResult.scorePercent} size={76} label={`${effectiveResult.scorePercent}%`} />
      </Card>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label={t('allQuestions')} selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label={t('mistakesOnly')} selected={filter === 'mistakes'} onPress={() => setFilter('mistakes')} />
      </View>
      {(DEMO_MODE ? questions.loading : review.loading) ? <LoadingList />
        : (DEMO_MODE ? questions.error : review.error)
          ? <ErrorState message={(DEMO_MODE ? questions.error : review.error) ?? ''} onRetry={DEMO_MODE ? questions.retry : review.retry} />
        : rows.length === 0 ? (
          <EmptyState icon="checkmark-circle-outline" title={t('noMistakes')}
            body={t('everyScoredAnswerWasCorrectOpenAnswers')} />
        ) : rows.map(({ q, answer }) => (
          <Card key={q.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <Badge label={`${skillLabel(q.skill)} · ${skillLabel(q.kind.replace('-', ' '))}`} tone="info" />
              <Badge
                label={answer?.correct === null ? t('rubric', { v0: answer?.pointsEarned, v1: q.points })
                  : answer?.correct ? t('correct', { v0: answer.pointsEarned, v1: q.points }) : t('review', { v0: answer?.pointsEarned ?? 0, v1: q.points })}
                tone={answer?.correct ? 'success' : answer?.correct === null ? 'info' : 'warning'} />
            </View>
            <AppText variant="bodyMedium">{q.prompt}</AppText>
            <AppText color="secondary">{t('yourAnswer6339')} {displayAnswer(q, answer?.value ?? '')}</AppText>
            <AppText color="secondary">{t('expected')} {expected(q)}</AppText>
            {q.explanation ? <Banner tone="info" icon="bulb-outline" title={t('why')} body={q.explanation} /> : null}
          </Card>
        ))}
    </Page>
  );
}
