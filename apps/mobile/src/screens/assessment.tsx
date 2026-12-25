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
  assessmentPauseExpired, assessmentResultView, assessmentResumeIndex, assessmentRuleLines,
  assessmentTypeLabel, levelDisplayLabel,
  mergeServerAnswers, nextLessonCourseAware, parseAssessmentDraft, restoredBannerVisible,
} from '../domain/format';
import { useTheme } from '../theme/ThemeContext';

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
    strengths: sorted.slice(0, 2).map(([skill, score]) => `${skillLabel(skill)} is a strength (${score}/100).`),
    priorities: sorted.slice(-2).map(([skill, score]) => `Prioritise ${skillLabel(skill).toLowerCase()} practice (${score}/100).`),
  };
}

/* ---------------- E1 Assessment center ---------------- */
export function AssessmentCenterScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const types = useAsync(() => repository.listAssessmentTypes(), []);
  return (
    <Page>
      <ScreenHeader title="Assessment center" subtitle="Know where you stand, kindly and clearly." onBack={nav.goBack} eyebrow="SKILL CHECK" />
      <HeroCard variant="soft" illustration="reading" minHeight={118} bubble="You can do it"
        title={`Currently estimated ${levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource)}`}
        subtitle="Results estimate your learning level to guide your path. They are not official CEFR certification." />
      {types.loading ? <LoadingList />
        : types.error ? <ErrorState message={types.error} onRetry={types.retry} />
        : (types.data ?? []).map((type, typeIdx) => (
          <Card key={type.id} tone={typeIdx % 2 === 1 ? 'peach' : 'surface'}
            onPress={() => nav.navigate({ name: 'AssessmentInstructions', typeId: type.id })}
            accessibilityLabel={type.title}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <IconTile icon={type.id === 'placement' ? 'compass' : type.id === 'skill-check' ? 'checkmark-circle' : type.id === 'lesson-quiz' ? 'book' : 'refresh-circle'} size={50} toneKey={type.title} />
              <AppText variant="h4" style={{ flex: 1 }}>{type.title}</AppText>
            </View>
            <AppText color="secondary">{assessmentDescriptionCopy(type)}</AppText>
            {type.activeAttempt ? (
              <Banner tone="warning" icon="refresh-outline" title="Assessment in progress"
                body={`${type.activeAttempt.answeredCount} of ${type.activeAttempt.questionCount} answered on the server. Tap to resume — your answers are kept.${type.activeAttempt.deadlineAt ? ` Deadline ${formatDateTime(type.activeAttempt.deadlineAt)}; pausing does not stop it.` : ''}`} />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {type.activeAttempt ? (
                <Badge label={`Resume · ${type.activeAttempt.answeredCount}/${type.activeAttempt.questionCount} answered`} tone="warning" />
              ) : null}
              <Badge label={`${type.durationMinutes} min`} tone="info" />
              <Badge label={type.timed ? 'Timed' : 'Untimed'} tone={type.timed ? 'warning' : 'success'} />
              <Badge label={type.affectsPath ? 'Updates your path' : 'Practice only'} />
              {type.availableAt && new Date(type.availableAt).getTime() > Date.now() ? (
                <Badge label={`Retake from ${formatDate(type.availableAt.slice(0, 10))}`} tone="warning" />
              ) : null}
            </View>
          </Card>
        ))}
      <SectionHeader title="Past results" />
      {state.assessmentResults.length === 0 ? (
        <EmptyState icon="clipboard-outline" title="No results yet"
          body="Finish an assessment and your score, skill breakdown, and review will appear here." />
      ) : state.assessmentResults.map((result) => (
        <Card key={result.id} onPress={() => nav.navigate({ name: 'AssessmentResult', resultId: result.id })}
          accessibilityLabel={`Result ${result.scorePercent} percent`}>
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
      setError(errorMessage(e, 'Could not start the assessment.'));
    } finally { setStarting(false); }
  };
  const cooldownUntil = type?.availableAt && new Date(type.availableAt).getTime() > Date.now()
    ? type.availableAt : null;
  return (
    <Page footer={(
      <Button title={cooldownUntil ? `Retake from ${formatDate(cooldownUntil)}` : hasResumable ? `Resume assessment (${resumableCount} answered)` : 'I understand — start'}
        loading={starting} disabled={!type || Boolean(cooldownUntil)} onPress={start} />
    )}>
      <ScreenHeader title={type?.title ?? 'Assessment'} subtitle={type?.timed ? 'Read this before the timer starts.' : 'Read this before you start — this one is untimed.'} onBack={nav.goBack} eyebrow="BEFORE YOU BEGIN" />
      {type ? (
        <HeroCard variant="soft" illustration="cloud" minHeight={112}
          title="Breathe. You’ve prepared for this."
          subtitle={type.skills.map(skillLabel).join(' · ')} />
      ) : null}
      {types.loading ? <LoadingList count={2} /> : type ? (
        <>
          <Card>
            <AppText variant="h4">Format</AppText>
            <AppText color="secondary">{assessmentDescriptionCopy(type)}</AppText>
            <AppText color="secondary">Skills: {type.skills.map(skillLabel).join(', ')}. About {type.durationMinutes} minutes.</AppText>
          </Card>
          <Card>
            <AppText variant="h4">Rules</AppText>
            <AppText color="secondary">• {DEMO_MODE ? 'Answers are kept on this device in this preview; in the real app they autosave to the server.' : 'Answers autosave to the server as you go, so you can resume on another device.'}</AppText>
            {assessmentRuleLines(type).map((line) => (
              <AppText key={line} color="secondary">• {line}</AppText>
            ))}
          </Card>
          {state.offline ? <Banner tone="warning" icon="cloud-offline-outline" title="You are offline"
            body="Questions cannot load until you reconnect. Nothing is lost." /> : null}
          {cooldownUntil ? (
            <Banner tone="warning" icon="time-outline" title="Retake cooldown"
              body={`You submitted this recently, so the retake cooldown for this assessment applies. It opens again on ${formatDateTime(cooldownUntil)} so the result stays meaningful. (Abandoning an attempt before submitting never starts this cooldown.)`} />
          ) : null}
          {hasResumable ? <Banner tone="info" icon="refresh-outline" title="Assessment in progress"
            body={`You have ${resumableCount} saved answer${resumableCount === 1 ? '' : 's'} from before${activeAttempt ? ` (${activeAttempt.answeredCount} of ${activeAttempt.questionCount} on the server)` : ''}. Resuming keeps them${activeAttempt?.deadlineAt ? ` and the original deadline (${formatDateTime(activeAttempt.deadlineAt)}), which keeps running while paused` : ' and the original deadline'}.`} /> : null}
          {error ? <Banner tone="danger" title="Could not start" body={error} /> : null}
        </>
      ) : <ErrorState message="Assessment type not found." onRetry={types.retry} />}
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
            `Your previous ${assessmentTypeLabel(typeId)} attempt ran out of time `
            + `(${Object.values(draft.answers).filter((v) => v.trim()).length} answered). `
            + 'It was closed without a score, so your level did not change, '
            + 'and no retake cooldown applies — you can start again right away '
            + 'from the assessment center.',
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
        setSaveError(`Could not restore your assessment: ${errorMessage(e)} Your saved answers are kept on this device — try again.`);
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
        <ScreenHeader title="Assessment" onBack={nav.goBack} />
        <Banner tone="info" icon="refresh-outline" title="Restoring your assessment"
          body="Bringing back your saved answers and the remaining time…" />
        <LoadingList count={2} />
      </Page>
    );
  }
  if (!s) {
    return (
      <Page footer={<Button title="Go to assessment center" onPress={() => nav.replace({ name: 'AssessmentCenter' })} />}>
        <ScreenHeader title="Assessment" onBack={nav.goBack} />
        {expiredNotice ? (
          <Banner tone="warning" icon="timer-outline" title="Attempt expired" body={expiredNotice} />
        ) : null}
        <EmptyState icon="clipboard-outline" illustration="reading"
          title={expiredNotice ? 'That attempt has ended' : 'No assessment in progress'}
          body={expiredNotice
            ? 'Start again from the assessment center whenever you are ready — an expired attempt has no cooldown.'
            : 'Start from the assessment center so instructions and timing are clear. Pick one below to begin.'} />
        <Card onPress={() => nav.replace({ name: 'AssessmentInstructions', typeId: 'placement' })}
          accessibilityLabel="Placement test, 12 minutes, timed">
          <ListRow icon="clipboard-outline" title="Placement test"
            subtitle="12 min · Timed · Updates your path" />
        </Card>
        <Card tone="soft">
          <AppText variant="h4">Before you start</AppText>
          <AppText color="secondary">Find a quiet minute, answer honestly, and remember: this estimates your level to guide practice — it is not a pass/fail exam.</AppText>
        </Card>
        <Card onPress={() => nav.replace({ name: 'AssessmentInstructions', typeId: 'skill-check' })}
          accessibilityLabel="Skill check, 6 minutes, untimed">
          <ListRow icon="checkmark-circle-outline" title="Skill check"
            subtitle="6 min · Untimed · Practice only" />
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
        .catch((e) => setSaveError(`Answer not saved yet: ${errorMessage(e)} It will be sent again when you submit.`));
    }
  };
  const submit = async () => {
    if (DEMO_MODE || !s.attemptId) {
      const result = scoreSession(s);
      actions.addAssessmentResult(result);
      actions.addHistory({
        title: `${typeId.replace('-', ' ')} assessment`, type: 'assessment',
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
          'Time ran out before this attempt could be submitted. It was closed '
          + 'without a score, so your level did not change, and no retake '
          + 'cooldown applies — you can start again right away.',
        );
        force((n) => n + 1);
      } else {
        setSaveError(`Could not submit: ${msg} Your answers are kept — try again.`);
      }
    } finally { setSubmitting(false); }
  };
  submitRef.current = submit;
  const completeness = answerCompleteness(question, answer);
  const timeLabel = s.secondsLeft === null ? 'Untimed'
    : `${Math.floor(s.secondsLeft / 60)}:${String(s.secondsLeft % 60).padStart(2, '0')} left`;
  return (
    <Page footer={(
      <View style={{ gap: 8 }}>
        {!completeness.complete && s.index !== s.questions.length - 1 ? (
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}
            accessibilityLiveRegion="polite">
            {question.kind === 'matching'
              ? `Match all ${completeness.total} pairs to continue (${completeness.matched}/${completeness.total} matched).`
              : 'Answer this question to continue.'}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Previous" variant="secondary" disabled={s.index === 0} style={{ flex: 1 }}
            onPress={() => { s.index -= 1; persistSession(DEMO_MODE ? 'demo' : state.user.id); force((n) => n + 1); }} />
          {s.index === s.questions.length - 1
            ? <Button title="Submit assessment" loading={submitting} style={{ flex: 2 }} onPress={() => setSubmitConfirm(true)} />
            : <Button title="Next question" style={{ flex: 2 }} disabled={!completeness.complete}
                onPress={() => { s.index += 1; persistSession(DEMO_MODE ? 'demo' : state.user.id); force((n) => n + 1); }} />}
        </View>
      </View>
    )}>
      <ScreenHeader title={`Question ${s.index + 1} of ${s.questions.length}`}
        subtitle={`${skillLabel(question.skill)} · ${question.kind.replace('-', ' ')} · ${timeLabel}`}
        onBack={() => nav.navigate({ name: 'AssessmentPause', typeId })}
        right={<Button title="Pause" size="small" variant="secondary"
          onPress={() => nav.navigate({ name: 'AssessmentPause', typeId })} />} />
      <ProgressBar value={(answeredCount / s.questions.length) * 100} label="Questions answered" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Illustration variant="reading" width={76} height={58} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {answeredCount === 0 ? 'First question — trust your instinct.' : `${answeredCount} answered. Steady and confident!`}
        </AppText>
        <Badge label={timeLabel} tone="coral" />
      </View>
      {restored && restoredAt && restoredBannerVisible({
        shownStep: restoredAt.step, currentStep: s.index, shownAt: restoredAt.at, now: Date.now(),
      }) ? (
        <Banner tone="info" icon="refresh-outline" title="Assessment restored"
          body={DEMO_MODE ? 'Your saved answers and remaining time were restored on this device.' : 'Your saved answers and remaining time were restored from the server.'}
          onDismiss={() => setRestored(false)} />
      ) : null}
      {saveError ? <Banner tone="warning" icon="cloud-offline-outline" title="Saving problem" body={saveError} /> : null}
      {s.secondsLeft !== null && s.secondsLeft <= 60 ? (
        <Banner tone="warning" icon="timer-outline" title="One minute left"
          body="When the timer reaches zero your answers are submitted automatically. Unanswered questions score zero." />
      ) : null}
      <Card>
        <AppText variant="h4">{question.prompt}</AppText>
        {question.passage ? (
          <View style={{ backgroundColor: theme.colors.lavenderSoft, borderRadius: 18, padding: 16 }}>
            <AppText>{question.passage}</AppText>
          </View>
        ) : null}
        {question.kind === 'listening' && question.transcript ? (
          <SamplePlayer title="Listening question" durationSeconds={20}
            transcript={question.transcript} showTranscript={state.accessibility.captions} />
        ) : null}
        {(question.kind === 'multiple-choice' || question.kind === 'listening' || question.kind === 'reading')
          ? (question.options ?? []).map((option, i) => (
            <ChoiceRow key={option} title={option} selected={answer === String(i)}
              onPress={() => setAnswer(String(i))} />
          ))
          : question.kind === 'fill-in' ? (
            <Field label="Your answer" value={answer} onChangeText={setAnswer}
              autoCapitalize="none" placeholder="Type one word" />
          ) : question.kind === 'matching' ? (
            <View style={{ gap: 12 }}>
              <AppText variant="caption" color="secondary">
                Match every word on the left with one meaning ({completeness.matched}/{completeness.total} matched).
              </AppText>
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
                <Banner tone="info" title="Spoken response (typed)"
                  body="Type what you would say. Open answers are rubric-scored (length + linking words), not AI-judged." />
              ) : null}
              <Field label={question.kind === 'spoken' ? 'Your spoken answer (typed)' : 'Your written answer'}
                value={answer} onChangeText={setAnswer} multiline
                placeholder="Write 2–3 sentences…"
                hint={`${answer.trim() ? answer.trim().split(/\s+/).length : 0} words`} />
            </>
          )}
      </Card>
      <AppText variant="caption" color="tertiary">
        {answeredCount} of {s.questions.length} answered.{DEMO_MODE ? ' Answers are kept if you pause or lose connection.' : ' Answers autosave to the server as you go.'}
      </AppText>
      <Dialog visible={submitConfirm} title="Submit assessment?"
        body={`${answeredCount} of ${s.questions.length} questions answered. You can review explanations after submitting.`}
        confirmLabel="Submit" cancelLabel="Keep answering"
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
          <Button title="Go to assessment center"
            onPress={() => {
              clearPersistedSession(DEMO_MODE ? 'demo' : state.user.id, typeId);
              session = null;
              nav.replace({ name: 'AssessmentCenter' });
            }} />
        ) : s ? (
          <>
            <Button title="Resume assessment"
              onPress={() => nav.replace({ name: 'AssessmentQuestion', typeId })} />
            <Button title="Abandon assessment" variant="secondary" onPress={() => setAbandon(true)} />
          </>
        ) : (
          <Button title="Go to assessment center"
            onPress={() => nav.replace({ name: 'AssessmentCenter' })} />
        )}
      </View>
    )}>
      <ScreenHeader title={expired ? 'Attempt expired' : 'Assessment paused'}
        subtitle={expired ? 'The deadline passed while you were away.' : 'Take a breath — your answers are saved.'}
        onBack={() => (expired
          ? nav.replace({ name: 'AssessmentCenter' })
          : nav.replace({ name: 'AssessmentQuestion', typeId }))} />
      {expired ? (
        <Banner tone="warning" icon="timer-outline" title="Attempt expired"
          body="This attempt ran out of time and was closed without a score, so your level did not change. No retake cooldown applies — you can start again right away from the assessment center." />
      ) : null}
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 16 }}>
        <Illustration variant="cloud" width={176} height={132} radius={24} bubble="Take a breath" />
        <CircularProgress value={s ? (Object.keys(s.answers).length / s.questions.length) * 100 : 0}
          label={s ? `${Object.keys(s.answers).filter((k) => s.answers[k]?.trim()).length}/${s.questions.length}` : '0'}
          sublabel="answered" />
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          {!s
            ? 'No assessment in progress.'
            : s.secondsLeft !== null
              ? `${Math.floor((s.secondsLeft ?? 0) / 60)}:${String((s.secondsLeft ?? 0) % 60).padStart(2, '0')} left — pausing does not stop the deadline.`
              : 'This assessment is untimed.'}
        </AppText>
      </Card>
      <Banner tone="info" title="Interruptions"
        body={DEMO_MODE ? ASSESSMENT_PAUSE_BODY_DEMO : ASSESSMENT_PAUSE_BODY_API} />
      <Dialog visible={abandon} title="Abandon this assessment?"
        body={ABANDON_DIALOG_BODY}
        confirmLabel="Abandon" cancelLabel="Keep my answers" destructive
        onConfirm={() => {
          const attemptId = s?.attemptId;
          clearPersistedSession(DEMO_MODE ? 'demo' : state.user.id, typeId);
          session = null; setAbandon(false);
          if (!DEMO_MODE && attemptId) {
            assessmentApi.abandonAttempt(attemptId)
              .catch((e) => actions.showToast(`Abandon not recorded: ${errorMessage(e)}`, 'error'));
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
      <Page footer={<Button title="Assessment center" onPress={() => nav.replace({ name: 'AssessmentCenter' })} />}>
        <ScreenHeader title="Result" onBack={nav.goBack} />
        {fetched.loading ? <LoadingList count={2} />
          : fetched.error ? <ErrorState message={fetched.error} onRetry={fetched.retry} />
          : (
            <EmptyState icon="clipboard-outline" title="Result not found"
              body={DEMO_MODE ? 'This result could not be loaded.' : 'This result could not be loaded from the server.'} />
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
        <Button title="Continue learning" variant="secondary" style={{ flex: 1 }}
          onPress={() => (nextLessonId
            ? nav.resetToTab('learn', { name: 'LessonOverview', lessonId: nextLessonId })
            : nav.resetToTab('learn'))} />
        <Button title="Review answers" style={{ flex: 1.2 }} onPress={() => nav.navigate({ name: 'AnswerReview', resultId })} />
      </View>
    )}>
      <ScreenHeader title="Your result" subtitle={`${assessmentTypeLabel(result.typeId)} · ${formatDate(result.completedAt)}`} onBack={nav.goBack} />
      {view.celebrate ? <Confetti /> : null}
      <HeroCard variant="compact" illustration="celebrate" gradient="sunset"
        bubble={view.celebrate ? 'Well done!' : 'Keep going'} minHeight={132}
        title={view.headline}
        subtitle={`${view.subline} (${result.answers.length} questions.)`} />
      {result.submittedLate ? (
        <Banner tone="warning" icon="timer-outline" title="Submitted after the deadline"
          body="Your answers were scored as they were when time ran out." />
      ) : null}
      <SectionHeader title="Skill breakdown" />
      <Card>
        {Object.entries(result.skillScores).map(([skill, score]) => (
          <SkillBar key={skill} label={skillLabel(skill)} score={score ?? 0} />
        ))}
      </Card>
      <Card>
        <AppText variant="h4">Strengths</AppText>
        {result.strengths.length
          ? labelize(result.strengths).map((s) => <AppText key={s} color="secondary">• {s}</AppText>)
          : <AppText color="secondary">No clear strength yet — every skill is still building.</AppText>}
        <AppText variant="h4">Improvement priorities</AppText>
        {labelize(result.priorities).map((p) => <AppText key={p} color="secondary">• {p}</AppText>)}
      </Card>
      <Card>
        <AppText variant="h4">Recommended plan</AppText>
        <AppText color="secondary">
          {state.learningPrefs.dailyGoalMinutes} minutes a day: one lesson, one short tutor conversation,
          and a weekly skill check.{result.typeId === 'placement' || result.typeId === 'periodic-review'
            ? ` Your estimated level is now ${result.estimatedLevel}.`
            : ' This practice check does not change your estimated level.'}
        </AppText>
        <AppText variant="caption" color="tertiary">
          {DEMO_MODE
            ? (questions.data ? `${questions.data.length} questions scored locally ` : '')
            : `${result.answers.length} questions scored by the server.${result.xpEarned ? ` +${result.xpEarned} XP.` : ' No XP this time — assessment XP is once per type per day, and unanswered attempts earn none.'}${view.scoringNote ? ` ${view.scoringNote}` : ''}`}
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
      <Page><ScreenHeader title="Answer review" onBack={nav.goBack} />
        <EmptyState icon="clipboard-outline" title="Result not found" body="Take an assessment to review answers here." />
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
      <Button title="Retry this assessment"
        onPress={() => nav.replace({ name: 'AssessmentInstructions', typeId: effectiveResult.typeId })} />
    )}>
      <ScreenHeader title="Answer review" subtitle={`${effectiveResult.scorePercent}/100 · ${assessmentResultView(effectiveResult).pastLabel}`} onBack={nav.goBack} eyebrow="LEARN FROM EACH ONE" />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={92} height={68} radius={20} />
        <AppText color="secondary" style={{ flex: 1 }}>
          Every mistake below comes with the why — that is where the learning happens.
        </AppText>
        <CircularProgress value={effectiveResult.scorePercent} size={76} label={`${effectiveResult.scorePercent}%`} />
      </Card>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip label="All questions" selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label="Mistakes only" selected={filter === 'mistakes'} onPress={() => setFilter('mistakes')} />
      </View>
      {(DEMO_MODE ? questions.loading : review.loading) ? <LoadingList />
        : (DEMO_MODE ? questions.error : review.error)
          ? <ErrorState message={(DEMO_MODE ? questions.error : review.error) ?? ''} onRetry={DEMO_MODE ? questions.retry : review.retry} />
        : rows.length === 0 ? (
          <EmptyState icon="checkmark-circle-outline" title="No mistakes"
            body="Every scored answer was correct. Open answers were rubric-scored." />
        ) : rows.map(({ q, answer }) => (
          <Card key={q.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <Badge label={`${skillLabel(q.skill)} · ${q.kind.replace('-', ' ')}`} tone="info" />
              <Badge
                label={answer?.correct === null ? `Rubric ${answer?.pointsEarned}/${q.points}`
                  : answer?.correct ? `Correct · ${answer.pointsEarned}/${q.points}` : `Review · ${answer?.pointsEarned ?? 0}/${q.points}`}
                tone={answer?.correct ? 'success' : answer?.correct === null ? 'info' : 'warning'} />
            </View>
            <AppText variant="bodyMedium">{q.prompt}</AppText>
            <AppText color="secondary">Your answer: {displayAnswer(q, answer?.value ?? '')}</AppText>
            <AppText color="secondary">Expected: {expected(q)}</AppText>
            {q.explanation ? <Banner tone="info" icon="bulb-outline" title="Why" body={q.explanation} /> : null}
          </Card>
        ))}
    </Page>
  );
}
