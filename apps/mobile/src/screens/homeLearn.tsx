// C1–C12 Home & learning (design system §8C)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, View } from 'react-native';
import { Pressable } from '../components/pressable';
import Svg, { Ellipse, Path as SvgPath } from 'react-native-svg';
import { formatNumber, t, tPhrase } from '../i18n/strings';

const AnimatedSvgPath = Animated.createAnimatedComponent(SvgPath);
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AchievementBadge, AppText, Avatar, Badge, Banner, BarChart, Button, Card,
  Chip, CircularProgress, EmptyState, ErrorState, Field, HeroCard, IconButton,
  Confetti, Floaty, Gradient, IconTile, ListRow, LoadingList, Illustration, Page, PathConnector, PathNode, PulseHalo, RiseIn, Twinkle,
  ListenButton, ProgressBar, SamplePlayer, ScreenHeader, SearchField, SectionHeader,
  SegmentedControl, SkillBar, SpeechBubble, USE_NATIVE_DRIVER,
} from '../components/ui';
import { useApp, useAsync, useStrings } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { errorMessage, isConsentRequired, lessonApi } from '../data/api';
import { Course, Lesson, LessonBlock, PathNodeState, SkillKey } from '../domain/types';
import { formatDurationMinutes, lessonRoute, ScreenProps, skillLabel } from './shared';
import {
  achievementsView, catalogFilterVisibility, clampedStep, courseIconForLevel, courseLevelRangeLabel,
  dayShortLabel, greetingKeyForHour, homeDailyGoalButtonLabel, homeLevelCardLabel,
  homeOfflineView, homeWeekBadge, isFirstDayHome, isWritingLesson, lastDays, lessonActiveSeconds, lessonHistoryXp,
  lessonAnswersFromServer, lessonKindHonesty, lessonListenText, lessonLockView, lessonModeMismatch, lessonModuleGroups,
  mergeLessonAnswers, nextLevelLabel, normalizeCatalogQuery,
  levelDisplayLabel, nextLessonCourseAware, pickActiveCourse, recommendedCourseRank, restoredBannerVisible,
  trustedLessonCompletion, unlockLevelLabel, vocabularyDetailView,
  nextSavedWordId, trialBannerView, weeklyGoalLabel, wordOfDayFor, writingDraftHint, writingFeedbackGate, writingPromptView,
  writingSubmitGate, writingWordCount,
} from '../domain/format';
import { clearDraft, lessonDraftKey, readDraft, readDraftSync, writeDraft } from '../data/localDrafts';
import { parseLessonAnswers } from '../domain/format';
import { useTheme } from '../theme/ThemeContext';
import { DueReviewsCard, MasteryList } from './adaptive';
import { weakestMastery } from '../domain/adaptive';

/* ---------------- C1 Home ---------------- */
export function HomeScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const t = useStrings();
  const { theme } = useTheme();
  const lessons = useAsync(() => repository.listLessons(), []);
  const courses = useAsync(() => repository.listCourses(), []);
  const vocab = useAsync(() => repository.listVocabulary(), []);
  const milestones = useAsync(() => repository.listMyMilestones(), []);
  const unread = state.notifications.filter((n) => !n.read).length;
  const goal = state.learningPrefs.dailyGoalMinutes;
  const goalPct = Math.min(100, (state.progress.minutesToday / goal) * 100);
  const nextLesson = nextLessonCourseAware(lessons.data ?? [], courses.data ?? [],
    state.progress.completedLessonIds,
    { inProgressLessonId: state.progress.inProgressLessonId, estimatedLevel: state.user.estimatedLevel });
  const skills = [...state.progress.skills].sort((a, b) => a.score - b.score).slice(0, 3);
  // Doc 54: the server's adaptive recommendation (with its localized
  // reason) drives Today's mission when loaded; the local course-aware
  // pick is only the fallback while adaptive has not loaded.
  const adaptive = DEMO_MODE ? null : state.adaptive;
  const recommended = adaptive?.recommendedLesson ?? null;
  const xpPct = state.progress.xpGoal > 0 ? Math.round((state.progress.xp / state.progress.xpGoal) * 100) : 0;
  const wordOfDay = wordOfDayFor(vocab.data ?? [], state.user.estimatedLevel, state.savedVocabularyIds);
  const offlineView = homeOfflineView({
    offline: state.offline, lessonsError: lessons.error,
    hasNextLesson: Boolean(nextLesson), hasWord: Boolean(wordOfDay),
  });
  const week = lastDays(state.progress.weeklyMinutes, 7); // full week, includes today (QA29 R5)
  // PF04-S1: when connectivity returns (banner Retry succeeds),
  // Home's own lists must refetch too — otherwise the offline card
  // stays up even though the banner cleared.
  const wasOffline = useRef(state.offline);
  useEffect(() => {
    if (wasOffline.current && !state.offline) {
      lessons.retry(); vocab.retry(); milestones.retry();
    }
    wasOffline.current = state.offline;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.offline]);
  const levelCard = homeLevelCardLabel(state.user.estimatedLevel, state.user.levelSource);
  // Doc 75 (72 P1-5): a brand-new learner sees one main call to
  // action, not a report of zeroes. Metrics, daily goal, competing
  // recommendations and empty skills appear after real activity.
  const firstDay = isFirstDayHome(state.progress);
  // Activation: trial banner (first-day variant on a brand-new
  // Home), tap opens SubscriptionManage.
  const trialBanner = trialBannerView(state.subscription, { firstDay });
  const weekBadge = homeWeekBadge(state.progress.minutesToday, goal);
  return (
    <Page gap={14}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar initials={state.user.avatarInitials} size={52} />
        <View style={{ flex: 1 }}>
          <AppText color="secondary">{t(greetingKeyForHour(new Date().getHours()))},</AppText>
          <AppText variant="h2" numberOfLines={1}>{state.user.name.split(' ')[0]}</AppText>
        </View>
        <IconButton icon="notifications-outline" label={t('notificationsUnread', { v0: unread })} badge={unread || undefined}
          onPress={() => nav.navigate({ name: 'Notifications' })} />
        {state.progress.streakDays > 0 ? (
        <Pressable onPress={() => nav.navigate({ name: 'Milestones' })}
          accessibilityRole="button"
          accessibilityLabel={t('streakChipLabel', { v0: state.progress.streakDays })}
          hitSlop={6}
          style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
          <Gradient colors={['#FFF1E6', theme.colors.peachSoft]} direction="diagonal"
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 5,
              borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9, ...theme.shadows.soft,
            }}>
            <Ionicons name="flame" size={18} color={theme.colors.coral} />
            <AppText variant="bodyMedium" color="coral" style={{ fontWeight: '800' }}>{state.progress.streakDays}</AppText>
          </Gradient>
        </Pressable>
        ) : null}
      </View>

      {trialBanner ? (
        <Card tone="peach" onPress={() => nav.navigate({ name: 'SubscriptionManage' })}
          accessibilityLabel={`${trialBanner.title}. ${trialBanner.body}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 }}>
          <IconTile icon="ribbon" size={44} toneKey="trial" />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyMedium" style={{ fontWeight: '800' }}>{trialBanner.title}</AppText>
            <AppText variant="caption" color="secondary">{trialBanner.body}</AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.coral} />
        </Card>
      ) : null}

      {firstDay ? (
        <Card tone="soft" style={{ gap: 4, paddingVertical: 14 }}>
          <AppText variant="h4">{t('firstDayTitle')}</AppText>
          <AppText color="secondary">{t('firstDayBody')}</AppText>
          <AppText variant="caption" color="primary" style={{ fontWeight: '700' }}>
            {t('firstDayBadgeHint')}
          </AppText>
        </Card>
      ) : (
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 12, gap: 4 }}>
          <AppText variant="label" color="primary" style={{ textAlign: 'center' }}>{levelCard.eyebrow}</AppText>
          <CircularProgress value={xpPct} size={76}
            label={`${xpPct}%`}
            sublabel={`${formatNumber(state.progress.xp)} XP`} />
          {levelCard.sub ? (
            <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>{levelCard.sub}</AppText>
          ) : null}
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
            {DEMO_MODE
              ? t('xPToB2', { v0: Math.max(0, state.progress.xpGoal - state.progress.xp) })
              : state.progress.xpGoal > 0
                ? t('xPToYourNextGoal', { v0: Math.max(0, state.progress.xpGoal - state.progress.xp) })
                : t('xPGoalSetByYourPlan')}
          </AppText>
        </Card>
        <Card style={{ flex: 1, paddingVertical: 12, gap: 4 }}>
          <AppText variant="label" color="coral">{t('thisWeek')}</AppText>
          <BarChart height={80} showValues={false}
            data={week.map((d) => ({ label: dayShortLabel(d.day, true), value: d.minutes }))} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppText variant="caption" color="secondary" style={{ flex: 1 }}>
              {weeklyGoalLabel(week.filter((d) => d.minutes >= goal).length, week.length)}
            </AppText>
            <View style={{ width: 20, height: 20, borderRadius: 7, backgroundColor: weekBadge === 'met' ? theme.colors.mintSoft : theme.colors.lavenderSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={weekBadge === 'met' ? 'checkmark' : 'time-outline'} size={13} color={weekBadge === 'met' ? theme.colors.mint : theme.colors.violet} />
            </View>
          </View>
        </Card>
      </View>
      )}

      {offlineView.showSingleOfflineCard ? (
        <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
          <Illustration variant="cloud" width={190} height={140} />
          <AppText variant="h4" style={{ textAlign: 'center' }}>{t('youAreOffline')}</AppText>
          <AppText color="secondary" style={{ textAlign: 'center' }}>
            {t('lessonsCouldNotLoadSoThereIs')} </AppText>
          <Button title={t('retry')} size="medium" onPress={() => { lessons.retry(); vocab.retry(); }} />
        </Card>
      ) : null}
      {offlineView.showMission ? (
      <HeroCard eyebrow={t('todaysMission').toUpperCase()} illustration="welcome" minHeight={148}
        title={DEMO_MODE ? t('orderYourFavoriteCoffee') : (recommended?.title ?? nextLesson?.title ?? t('startLearning'))}
        subtitle={DEMO_MODE ? t('speakNaturallyFor2Minutes')
          : adaptive?.pathComplete ? t('adaptivePathComplete')
          : recommended
            ? `${recommended.level} · ${recommended.durationMinutes} ${t('minutes')} · ${recommended.reason}`
            : (nextLesson
              ? t('minutes979B', { v0: nextLesson.level, v1: nextLesson.durationMinutes, v2: nextLesson.objective, v3: !DEMO_MODE && nextLesson.level !== state.user.estimatedLevel && state.user.levelSource === 'self-estimate' ? t('foundationsFirstPlacementConfirmsYourLevel') : '' })
              : t('pickACourseToBegin'))}>
        <Button title={t('startMission')} variant="white" size="medium"
          onPress={() => recommended
            ? nav.navigate({ name: 'LessonOverview', lessonId: recommended.lessonId })
            : nextLesson
              ? nav.navigate({ name: 'LessonOverview', lessonId: nextLesson.id })
              : nav.switchTab('learn')} />
      </HeroCard>
      ) : null}

      {!firstDay ? (<>
      <SectionHeader title={t('quickPractice')} actionLabel={t('seeAll')}
        onAction={() => nav.switchTab('tutor')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {([
          { label: t('aiTutor'), sub: t('voicePractice'), icon: 'mic' as const, grad: [theme.colors.lavenderSoft, theme.colors.surface] as string[], go: () => nav.switchTab('tutor') },
          { label: t('wordOfDay'), sub: DEMO_MODE ? 'confident' : (wordOfDay?.word ?? t('browseWords')), icon: 'book' as const, grad: [theme.colors.peachSoft, theme.colors.surface] as string[], go: () => (wordOfDay ? nav.navigate({ name: 'VocabularyDetail', vocabularyId: wordOfDay.id }) : nav.switchTab('learn')) },
          { label: t('pronunciationPractice'), sub: t('pronunciationQuickSub'), icon: 'stats-chart' as const, grad: [theme.colors.pinkSoft, theme.colors.surface] as string[], go: () => nav.navigate({ name: 'Pronunciation', level: state.user.estimatedLevel }) },
        ]).map((item) => (
          <Pressable key={item.label} onPress={item.go} accessibilityRole="button" accessibilityLabel={item.label}
            style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
            <Gradient colors={item.grad} direction="diagonal"
              style={{
                borderRadius: 26, padding: 13, gap: 5, minHeight: 154, overflow: 'hidden',
                borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.card,
              }}>
              <IconTile icon={item.icon} size={42} toneKey={item.label} />
              {/* Two lines: "Latihan pelafalan" / "Pronunciation
                  practice" must never ellipsis-truncate (69 M11). */}
              <AppText variant="bodyMedium" numberOfLines={2} style={{ fontWeight: '800', fontSize: 13.5, lineHeight: 17 }}>{item.label}</AppText>
              <AppText variant="caption" color="secondary" numberOfLines={2}>{item.sub}</AppText>
            </Gradient>
          </Pressable>
        ))}
      </View>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <CircularProgress value={goalPct} label={`${state.progress.minutesToday}/${goal}`} sublabel={t('minutes')} />
          <View style={{ flex: 1, gap: 6 }}>
            <AppText variant="h4">{t('dailyGoal')}</AppText>
            <AppText color="secondary">
              {state.progress.minutesToday >= goal
                ? t('goalReachedGreatWorkExtraPracticeStill')
                : t('moreMinutesToReachTodaySGoal', { v0: goal - state.progress.minutesToday })}
            </AppText>
            <Button title={homeDailyGoalButtonLabel(nextLesson?.id, state.progress.inProgressLessonId)} size="medium"
              onPress={() => nextLesson
                ? nav.navigate({ name: 'LessonOverview', lessonId: nextLesson.id })
                : nav.switchTab('learn')} />
          </View>
        </View>
      </Card>

      <SectionHeader title={t('recommended')} actionLabel={t('learningPath')}
        onAction={() => nav.navigate({ name: 'LearningPath' })} />
      {!DEMO_MODE && adaptive && adaptive.dueReviewCount > 0 ? <DueReviewsCard nav={nav} /> : null}
      {!DEMO_MODE && adaptive && adaptive.recommendations.length > 1 ? (
        <Card>
          <AppText variant="h4">{t('adaptiveAlsoRecommended')}</AppText>
          {adaptive.recommendations.slice(1, 4).map((r) => (
            <ListRow key={r.lessonId} icon="sparkles-outline" title={r.title}
              subtitle={`${r.level} · ${r.durationMinutes} ${t('minutes')} · ${r.reason}`}
              onPress={() => nav.navigate({ name: 'LessonOverview', lessonId: r.lessonId })} />
          ))}
          <AppText variant="caption" color="tertiary">
            {t('adaptiveLessonsDone', { v0: adaptive.lessonsCompleted, v1: adaptive.lessonsTotal })}
          </AppText>
        </Card>
      ) : null}
      {/* M12: recommendation is a different activity from the mission
          lesson above — a level check or saved-word review. */}
      <Card onPress={() => nav.navigate({ name: 'AssessmentCenter' })}
        accessibilityLabel={t('recommendedCheckYourLevel')}>
        <Badge label={t('assessmentEEB1', { v0: state.user.estimatedLevel })} />
        <AppText variant="h4">{t('checkWhereYouStand')}</AppText>
        <AppText color="secondary">
          {state.savedVocabularyIds.length
            ? t('takeAShortAssessmentOrReviewYour', { v0: state.savedVocabularyIds.length })
            : t('takeAShortAssessmentSoYourPath')}
        </AppText>
      </Card>

      <SectionHeader title={t('skillsToGrow')} actionLabel={t('yourProgress')} onAction={() => nav.switchTab('progress')} />
      <Card>
        {adaptive ? (
          weakestMastery(adaptive.mastery).length
            ? <MasteryList adaptive={{ ...adaptive, mastery: weakestMastery(adaptive.mastery) }} />
            : <AppText color="secondary">{t('adaptiveNoEvidenceBody')}</AppText>
        ) : skills.every((s) => s.score === 0) ? (
          <AppText color="secondary">
            {DEMO_MODE ? t('noSkillDataYetFinishALesson') : t('adaptiveLoadFailed')} </AppText>
        ) : skills.map((s) => <SkillBar key={s.skill} label={skillLabel(s.skill)} score={s.score} />)}
      </Card>

      </>) : null}

      <SectionHeader title={t('achievements')} actionLabel={t('viewAll')}
        onAction={() => nav.navigate({ name: 'Milestones' })} />
      <Card>
        {milestones.loading ? <LoadingList count={1} />
          : milestones.error ? <ErrorState message={milestones.error} onRetry={milestones.retry} />
          : (
            (() => {
              const view = achievementsView(milestones.data ?? []);
              if (!view.earned.length) {
                return (
                  <View style={{ gap: 6 }}>
                    <AppText color="secondary">
                      {t('noBadgesEarnedYetYourFirstOne')} </AppText>
                    {view.next ? (
                      <AppText variant="caption" color="tertiary">
                        {t('next')} {tPhrase(view.next.title)} · {view.next.value ?? 0}/{view.next.target}
                      </AppText>
                    ) : null}
                  </View>
                );
              }
              return (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {view.earned.slice(0, 4).map((m) => (
                      <AchievementBadge key={m.id} icon={m.icon as never} label={tPhrase(m.title)} earned />
                    ))}
                  </View>
                  {view.next ? (
                    <AppText variant="caption" color="tertiary">
                      {t('next')} {tPhrase(view.next.title)} · {view.next.value ?? 0}/{view.next.target}
                    </AppText>
                  ) : null}
                </View>
              );
            })()
          )}
      </Card>
    </Page>
  );
}

/* ---------------- C2 Learning path ---------------- */
/** Board-faithful CEFR journey: one dotted winding SVG path joining
 *  small layered nodes with compact labels stuck beside them, Leri
 *  floating on a drawn cloud, locked B2 in a lavender pill, and the
 *  photo Up Next card closing the first viewport. */
function Sparkle({ x, y, size = 14, color = '#F5A623' }: { x: number; y: number; size?: number; color?: string }) {
  return (
    <Svg pointerEvents="none" width={size} height={size} viewBox="0 0 24 24"
      style={{ position: 'absolute', left: x, top: y }}>
      <SvgPath d="M12 1 L14.6 9.4 L23 12 L14.6 14.6 L12 23 L9.4 14.6 L1 12 L9.4 9.4 Z" fill={color} opacity={0.95} />
    </Svg>
  );
}

export function LearningPathScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(null);
  // PF05-S1: the locked banner renders at the top of a long page;
  // tapping a locked node at the bottom looked dead. Toast too, so
  // the explanation is visible wherever the tap happened.
  const showLocked = (msg: string) => { setLockedInfo(msg); actions.showToast(msg, 'info'); };
  const { theme } = useTheme();
  const courses = useAsync(() => repository.listCourses(), []);
  const lessons = useAsync(() => repository.listLessons(), []);
  const [lockedInfo, setLockedInfo] = useState<string | null>(null);
  const [canvasW, setCanvasW] = useState(350);
  const isPro = state.subscription.planId !== 'free';
  const nodeState = (lesson: Lesson, course: Course, index: number): PathNodeState => {
    if (state.progress.completedLessonIds.includes(lesson.id)) return 'completed';
    if (state.progress.inProgressLessonId === lesson.id) return 'in-progress';
    if (course.proOnly && !isPro) return 'locked';
    if (course.levelLocked) return 'locked';
    const prev = course.lessonIds[index - 1];
    if (index > 0 && prev && !state.progress.completedLessonIds.includes(prev)) return 'locked';
    return 'available';
  };
  const skillIcons: Record<string, string> = {
    speaking: 'chatbubbles', listening: 'headset', reading: 'book',
    writing: 'create', grammar: 'construct', vocabulary: 'text',
    pronunciation: 'mic',
  };
  const xpPct = state.progress.xpGoal > 0 ? Math.round((state.progress.xp / state.progress.xpGoal) * 100) : 0;
  const localCurrentLesson = nextLessonCourseAware(lessons.data ?? [], courses.data ?? [],
    state.progress.completedLessonIds,
    { inProgressLessonId: state.progress.inProgressLessonId, estimatedLevel: state.user.estimatedLevel });
  // Doc 54: server recommendation wins for "you are here" / Up Next.
  const adaptive = DEMO_MODE ? null : state.adaptive;
  const recommended = adaptive?.recommendedLesson ?? null;
  const currentLesson = recommended
    ? (lessons.data ?? []).find((l) => l.id === recommended.lessonId) ?? localCurrentLesson
    : localCurrentLesson;

  /* Journey geometry — roomy canvas, scrolls: nodes breathe instead
     of being squeezed into one viewport (Juragan's direction). The
     canvas height follows the real number of courses: with one
     course there is no long empty trail to nowhere. */
  // Geometry is computed after the journey below (node count varies).
  const smoothPath = (points: [number, number][]) => {
    let d = `M ${points[0][0]} ${points[0][1]}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6;
      const c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6;
      const c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2[0]} ${p2[1]}`;
    }
    return d;
  };
  // H1: the journey is the ACTIVE course (in-progress lesson's
  // course, else the course at the estimated level) with ALL its
  // lessons in course order — not always A1 lessons 1-8.
  const apiCourse = pickActiveCourse(courses.data ?? [], state.progress.completedLessonIds,
    state.progress.inProgressLessonId, state.user.estimatedLevel);
  const journeyLessons = apiCourse
    ? apiCourse.lessonIds
      .map((id) => (lessons.data ?? []).find((l) => l.id === id))
      .filter((l): l is Lesson => Boolean(l))
    : (lessons.data ?? []);
  const apiJourney = journeyLessons
    .map((lesson, i) => {
      const done = state.progress.completedLessonIds.includes(lesson.id);
      const lock = lessonLockView(lesson, state.progress.completedLessonIds, apiCourse?.lessonIds);
      const isCurrent = lesson.id === currentLesson?.id;
      return {
        title: lesson.title,
        subtitle: done ? t('doneTapToReview')
          : lock.levelLocked ? t('lockedAboveYourLevel')
          : lock.locked ? t('lockedFinishThePreviousLesson')
          : recommended && lesson.id === recommended.lessonId ? recommended.reason
          : t('minXP', { v0: lesson.level, v1: lesson.durationMinutes, v2: lesson.xpReward }),
        icon: (done ? 'checkmark' : lock.locked ? 'lock-closed'
          : (skillIcons[lesson.skill] ?? 'sparkles')) as never,
        colors: [['#3B3BD6', '#7C3AED', '#9333EA'], ['#FF8A5C', '#FF4D3D', '#E93D30'],
          ['#FFF3EA', '#FFE0D1'], ['#FFF7E0', '#FFEFC4']][i % 4],
        fg: i % 4 < 2 ? '#FFFFFF' : i % 4 === 2 ? '#FF4D3D' : '#E8930C',
        size: isCurrent ? 94 : 76,
        current: isCurrent,
        labelSide: (i % 2 === 0 ? 'right' : 'left') as 'right' | 'left',
        onPress: () => {
          if (lock.levelLocked) {
            showLocked(t('levelLockedPassAssessment', {
              v0: unlockLevelLabel(lock.unlockAssessmentTypeId),
              v1: lock.requiredLevel ?? lesson.level,
            }));
            return;
          }
          if (lock.locked) {
            showLocked(t('finishThePreviousLessonToUnlock', { v0: lesson.title }));
            return;
          }
          nav.navigate({ name: 'LessonOverview', lessonId: lesson.id });
        },
      };
    });
  const demoJourney = [
    {
      title: t('a2Done'), subtitle: t('foundations'), icon: 'checkmark' as const,
      colors: ['#3B3BD6', '#7C3AED', '#9333EA'], fg: '#FFFFFF', size: 76,
      labelSide: 'right' as const,
      onPress: () => nav.navigate({ name: 'CourseDetail', courseId: 'c-everyday' }),
    },
    {
      title: 'B1', subtitle: t('everydayTalk'), icon: 'chatbubble-ellipses' as const,
      colors: ['#FF8A5C', '#FF4D3D', '#E93D30'], fg: '#FFFFFF', size: 94, current: true,
      labelSide: 'left' as const,
      onPress: () => currentLesson
        ? nav.navigate({ name: 'LessonOverview', lessonId: currentLesson.id })
        : nav.navigate({ name: 'CourseDetail', courseId: 'c-everyday' }),
    },
    {
      title: t('workMeetings'), subtitle: t('politeClearProfessional'), icon: 'briefcase' as const,
      colors: ['#FFF3EA', '#FFE0D1'], fg: '#FF4D3D', size: 76,
      labelSide: 'right' as const,
      onPress: () => nav.navigate({ name: 'CourseDetail', courseId: 'c-work' }),
    },
    {
      title: t('travel'), subtitle: t('airportsHotelsCities'), icon: 'airplane' as const,
      colors: ['#FFF7E0', '#FFEFC4'], fg: '#E8930C', size: 76,
      labelSide: 'left' as const,
      onPress: () => nav.navigate({ name: 'CourseDetail', courseId: 'c-travel' }),
    },
  ];
  const journey = DEMO_MODE ? demoJourney : apiJourney;
  const pts: [number, number][] = [
    ...journey.map((_, i) => [i % 2 === 0 ? 0.24 : 0.60, 82 + i * 164] as [number, number]),
    [0.27, 82 + journey.length * 164],
  ];
  const H = pts[pts.length - 1][1] + 96;
  const px = pts.map(([fx, y]) => [fx * canvasW, y] as [number, number]);
  /* Living motion: current node bounce, flowing dotted trail. */
  const bounce = useRef(new Animated.Value(0)).current;
  const flow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (state.accessibility.reducedMotion) return;
    const bounceLoop = Animated.loop(Animated.sequence([
      Animated.timing(bounce, { toValue: 1, duration: 640, useNativeDriver: USE_NATIVE_DRIVER }),
      Animated.timing(bounce, { toValue: 0, duration: 640, useNativeDriver: USE_NATIVE_DRIVER }),
    ]));
    const flowLoop = Animated.loop(
      Animated.timing(flow, { toValue: 1, duration: 1100, useNativeDriver: false }),
    );
    bounceLoop.start();
    flowLoop.start();
    return () => { bounceLoop.stop(); flowLoop.stop(); };
  }, [bounce, flow, state.accessibility.reducedMotion]);
  const dashOffset = flow.interpolate({ inputRange: [0, 1], outputRange: [0, -30] });

  return (
    <Page gap={16}>
      <ScreenHeader title={t('yourPath')} subtitle={DEMO_MODE ? t('b1B2Intermediate') : t('estimatedLevel', { v0: apiCourse ? `${apiCourse.title} · ` : '', v1: levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource) })}
        right={(
          <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 6,
              borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, ...theme.shadows.soft,
            }}>
            <Ionicons name="trophy" size={16} color={theme.colors.violet} />
            <AppText variant="bodyMedium" color="primary" style={{ fontWeight: '800' }}>{state.progress.milestonesEarned} {t('milestones')}</AppText>
          </Gradient>
        )} />
      <RiseIn>
        <Card style={{ gap: 8, paddingVertical: 17, paddingHorizontal: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <AppText variant="h4">{DEMO_MODE ? t('almostB2') : t('keepGoing8E4F')}</AppText>
            <AppText variant="caption" color="secondary">{xpPct}{t('ofYourXPGoal')}</AppText>
          </View>
          <ProgressBar value={xpPct} label={t('xPGoalProgress')} height={12} />
        </Card>
      </RiseIn>
      {lockedInfo ? <Banner tone="warning" icon="lock-closed-outline" title={t('whyIsThisLocked')} body={lockedInfo} /> : null}

      {!DEMO_MODE && courses.loading ? <LoadingList count={2} />
        : !DEMO_MODE && courses.error ? <ErrorState message={courses.error} onRetry={courses.retry} />
        : !DEMO_MODE && journey.length === 0 ? (
          <EmptyState icon="map-outline" title={t('noCoursesYet')}
            body={t('yourLearningPathWillAppearHereWhen')} />
        ) : (
      <>
      {/* Roomy animated CEFR journey — scrolls, nodes breathe */}
      <View style={{ height: H }} onLayout={(e) => setCanvasW(e.nativeEvent.layout.width)}>
        <Svg pointerEvents="none" width={canvasW} height={H} style={{ position: 'absolute', left: 0, top: 0 }}>
          {/* soft underlay for depth */}
          <SvgPath d={smoothPath(px)} fill="none"
            stroke={theme.mode === 'dark' ? 'rgba(124,58,237,0.28)' : 'rgba(196,181,253,0.45)'}
            strokeWidth={15} strokeLinecap="round" />
          {/* one consistent trail A2 → B2, dots flowing forward */}
          <AnimatedSvgPath d={smoothPath(px)} fill="none"
            stroke={theme.mode === 'dark' ? 'rgba(167,139,250,0.75)' : 'rgba(139,124,246,0.65)'}
            strokeWidth={5.5} strokeLinecap="round" strokeDasharray="0.1 15"
            strokeDashoffset={dashOffset} />
        </Svg>

        {/* directed nature accents, gently moving */}
        <Twinkle style={{ position: 'absolute', left: canvasW * 0.93, top: 18 }}><Sparkle x={0} y={0} size={15} /></Twinkle>
        <Twinkle delay={350} style={{ position: 'absolute', left: canvasW * 0.10, top: 168 }}><Sparkle x={0} y={0} size={13} color="#EC4899" /></Twinkle>
        {H > 500 ? <Twinkle delay={650} style={{ position: 'absolute', left: canvasW * 0.88, top: 452 }}><Sparkle x={0} y={0} size={14} color="#EC4899" /></Twinkle> : null}
        {H > 580 ? <Twinkle delay={200} style={{ position: 'absolute', left: canvasW * 0.16, top: 540 }}><Sparkle x={0} y={0} size={15} /></Twinkle> : null}
        {H > 800 ? <Twinkle delay={800} style={{ position: 'absolute', left: canvasW * 0.82, top: 776 }}><Sparkle x={0} y={0} size={13} /></Twinkle> : null}

        {journey.map((node, i) => {
          const [cx, cy] = px[i];
          const r = node.size / 2;
          const sphere = (
            <Gradient colors={node.colors} direction="diagonal"
              style={{
                width: node.size, height: node.size, borderRadius: r,
                alignItems: 'center', justifyContent: 'center',
                borderWidth: 4, borderColor: '#FFFFFF',
                ...(node.current ? theme.shadows.glow : theme.shadows.button),
              }}>
              {/* 3D gloss + inner depth */}
              <View style={{
                position: 'absolute', top: node.size * 0.07, left: node.size * 0.15,
                width: node.size * 0.42, height: node.size * 0.19, borderRadius: 99,
                backgroundColor: 'rgba(255,255,255,0.6)', transform: [{ rotate: '-20deg' }],
              }} />
              <View style={{
                position: 'absolute', bottom: node.size * 0.06, right: node.size * 0.12,
                width: node.size * 0.34, height: node.size * 0.13, borderRadius: 99,
                backgroundColor: 'rgba(255,255,255,0.28)', transform: [{ rotate: '-20deg' }],
              }} />
              <Ionicons name={node.icon} size={node.size * 0.44} color={node.fg} />
            </Gradient>
          );
          return (
            <View key={node.title}>
              <RiseIn delay={i * 160} style={{ position: 'absolute', left: cx - r, top: cy - r }}>
                <Pressable onPress={node.onPress} accessibilityRole="button"
                  accessibilityLabel={`${node.title}${node.current ? t('youAreHere') : ''}`}
                  hitSlop={10}
                  style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.95 : 1 }] })}>
                  <View style={{ width: node.size, height: node.size }}>
                    {node.current ? <PulseHalo size={node.size} /> : null}
                    {node.current ? (
                      <Animated.View style={{
                        transform: [
                          { translateY: bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -9] }) },
                          { scale: bounce.interpolate({ inputRange: [0, 1], outputRange: [1, 1.045] }) },
                        ],
                      }}>{sphere}</Animated.View>
                    ) : (
                      <Floaty amount={3.5} duration={1900 + i * 260} delay={i * 320}>{sphere}</Floaty>
                    )}
                  </View>
                  {/* ground shadow, breathing with the bounce */}
                  <Animated.View style={{
                    alignSelf: 'center', marginTop: 7, width: node.size * 0.5, height: 7, borderRadius: 99,
                    backgroundColor: 'rgba(76,42,158,0.13)',
                    transform: [{ scaleX: node.current
                      ? bounce.interpolate({ inputRange: [0, 1], outputRange: [1, 0.78] }) : 1 }],
                    opacity: node.current
                      ? bounce.interpolate({ inputRange: [0, 1], outputRange: [1, 0.65] }) : 1,
                  }} />
                </Pressable>
              </RiseIn>
              <RiseIn delay={i * 160 + 90} style={node.labelSide === 'right'
                ? { position: 'absolute', left: cx + r + 16, top: cy - 26, width: Math.max(120, canvasW - (cx + r + 16) - 2) }
                : { position: 'absolute', right: canvasW - (cx - r) + 16, top: cy - 26, width: Math.max(110, cx - r - 18) }}>
                <Pressable onPress={node.onPress} accessibilityRole="button" accessibilityLabel={node.title}>
                  <AppText variant="bodyMedium" style={{
                    fontSize: node.current ? 21 : 18, fontWeight: '800',
                    textAlign: node.labelSide === 'right' ? 'left' : 'right',
                  }}>{node.title}</AppText>
                  <AppText variant="caption" color="secondary" style={{
                    fontSize: 13, textAlign: node.labelSide === 'right' ? 'left' : 'right',
                  }}>{node.subtitle}</AppText>
                </Pressable>
              </RiseIn>
            </View>
          );
        })}

        {/* Leri waves beside the node you are on */}
        <RiseIn delay={420} style={{ position: 'absolute', right: -2, top: 158, width: 126, alignItems: 'center' }}>
          <Floaty amount={8} duration={1500} sway={2.4} style={{ alignItems: 'center' }}>
            <View style={{
              alignSelf: 'flex-start', marginLeft: -6, marginBottom: -4, zIndex: 2,
              backgroundColor: theme.colors.surface, borderRadius: 16, borderBottomLeftRadius: 5,
              paddingHorizontal: 12, paddingVertical: 6,
              borderWidth: 1, borderColor: theme.colors.border, ...theme.shadows.soft,
            }}>
              <AppText variant="caption" style={{ fontWeight: '800' }}>{t('letSKeepGoing')}</AppText>
            </View>
            <Illustration variant="cloud" width={122} height={114} />
            <Svg width={150} height={40} viewBox="0 0 162 48" style={{ marginTop: -20 }}>
              <Ellipse cx={81} cy={36} rx={62} ry={10} fill="rgba(76,42,158,0.14)" />
              <Ellipse cx={40} cy={28} rx={36} ry={18} fill={theme.mode === 'dark' ? '#3B3478' : '#FFFFFF'} stroke="rgba(196,181,253,0.55)" />
              <Ellipse cx={84} cy={20} rx={42} ry={22} fill={theme.mode === 'dark' ? '#3B3478' : '#FFFFFF'} stroke="rgba(196,181,253,0.55)" />
              <Ellipse cx={122} cy={29} rx={32} ry={15} fill={theme.mode === 'dark' ? '#3B3478' : '#FFFFFF'} stroke="rgba(196,181,253,0.55)" />
              <Ellipse cx={78} cy={33} rx={56} ry={15} fill={theme.mode === 'dark' ? '#3B3478' : '#FFFFFF'} />
            </Svg>
          </Floaty>
        </RiseIn>

        {/* B2 locked, roomy lavender pill at the trail's end */}
        <RiseIn delay={700} style={{ position: 'absolute', left: 4, top: pts[pts.length - 1][1] - 32 }}>
          <Pressable
            onPress={() => showLocked(DEMO_MODE
              ? t('reachB2ByFinishingYourB1Path')
              : apiCourse && nextLevelLabel(apiCourse.levelFrom)
                ? t('finishToMoveOnTo', { v0: apiCourse.title, v1: nextLevelLabel(apiCourse.levelFrom) })
                : t('thisIsTheHighestCourseLevelFinish'))}
            accessibilityRole="button" accessibilityLabel={DEMO_MODE ? t('b2FluentConversationsLocked') : t('nextLevelAfterThisCourse')}
            style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
            <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 14, width: 252,
                borderRadius: 28, paddingVertical: 13, paddingHorizontal: 14,
                borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.soft,
              }}>
              <Floaty amount={3} duration={2000}>
                <View style={{
                  width: 54, height: 54, borderRadius: 27, backgroundColor: theme.colors.surface,
                  alignItems: 'center', justifyContent: 'center', borderWidth: 3.5, borderColor: '#FFFFFF',
                  ...theme.shadows.soft,
                }}>
                  <Ionicons name="lock-closed" size={24} color={theme.colors.violet} />
                </View>
              </Floaty>
              <View>
                <AppText variant="bodyMedium" style={{ fontSize: 18, fontWeight: '800' }}>{DEMO_MODE ? 'B2' : (apiCourse && nextLevelLabel(apiCourse.levelFrom) ? t('next7562', { v0: nextLevelLabel(apiCourse.levelFrom) }) : t('finishLine'))}</AppText>
                <AppText variant="caption" color="secondary" style={{ fontSize: 13 }}>{DEMO_MODE ? t('fluentConversations') : apiCourse ? t('completeAllLessonsIn', { v0: journeyLessons.length, v1: apiCourse.title }) : t('completeEveryLessonInThisCourse')}</AppText>
              </View>
            </Gradient>
          </Pressable>
        </RiseIn>
      </View>
      </>
        )}

      <RiseIn delay={120}>
      <View style={{ gap: 8 }}>
        <AppText variant="bodyMedium" style={{ fontSize: 15, fontWeight: '800' }}>{t('upNext')}</AppText>
        <Card onPress={() => (DEMO_MODE
            ? nav.navigate({ name: 'Roleplay', scenarioId: 's-role-cafe' })
            : currentLesson
              ? nav.navigate({ name: 'LessonOverview', lessonId: currentLesson.id })
              : nav.navigate({ name: 'CourseCatalog' }))}
          accessibilityLabel={DEMO_MODE ? t('upNextAtTheCafRoleplay') : t('upNext', { v0: currentLesson?.title ?? t('browseCourses') })} style={{ padding: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
            <Illustration variant="cafe" width={78} height={68} radius={18} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="h4">{DEMO_MODE ? t('atTheCaf') : (recommended?.title ?? currentLesson?.title ?? t('browseCourses'))}</AppText>
              <AppText variant="caption" color="secondary">{DEMO_MODE ? t('copy8MinSpeakingVocabulary') : recommended ? `${recommended.level} · ${recommended.durationMinutes} ${t('minutes')} · ${skillLabel(recommended.skill)}` : currentLesson ? t('min', { v0: currentLesson.durationMinutes, v1: skillLabel(currentLesson.skill) }) : t('pickYourNextLesson')}</AppText>
              <AppText variant="caption" color="tertiary">{DEMO_MODE ? t('orderAndPayLikeALocal') : adaptive?.pathComplete ? t('adaptivePathComplete') : (recommended?.reason ?? currentLesson?.objective ?? t('yourPathContinuesInTheCatalog'))}</AppText>
            </View>
            <Gradient colors={theme.gradients.primary} direction="diagonal"
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...theme.shadows.button }}>
              <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
            </Gradient>
          </View>
        </Card>
      </View>
      </RiseIn>

      <SectionHeader title={t('allLessons')} actionLabel={t('catalog')}
        onAction={() => nav.navigate({ name: 'CourseCatalog' })} />
      {courses.loading || lessons.loading ? <LoadingList />
        : courses.error ? <ErrorState message={courses.error} onRetry={courses.retry} />
        : lessons.error ? <ErrorState message={lessons.error} onRetry={lessons.retry} />
        : (courses.data ?? []).map((course, courseIndex) => {
          const expanded = (expandedCourseId ?? apiCourse?.id) === course.id;
          const courseLessons = course.lessonIds
            .map((id) => (lessons.data ?? []).find((l) => l.id === id))
            .filter((l): l is Lesson => Boolean(l));
          const doneCount = courseLessons.filter((l) => state.progress.completedLessonIds.includes(l.id)).length;
          return (
          <View key={course.id} style={{ gap: 2 }}>
            <SectionHeader title={`${course.title} · ${doneCount}/${courseLessons.length}`}
              actionLabel={expanded ? t('hide') : t('show')}
              onAction={() => setExpandedCourseId(expanded ? '' : course.id)} />
            {expanded ? courseLessons.map((lesson, index) => {
              const st = nodeState(lesson, course, index);
              const align = (index + courseIndex) % 2 === 0 ? 'left' : 'right';
              return (
                <View key={lesson.id}>
                  {index > 0 ? <PathConnector flip={align === 'left'} /> : null}
                  <PathNode
                    state={st} align={align} level={lesson.level}
                    icon={(skillIcons[lesson.skill] ?? 'sparkles') as never}
                    title={lesson.title}
                    subtitle={t('minXP', { v0: st === 'completed' ? t('doneTapToReview') : st === 'in-progress' ? t('resumeWhereYouLeftOff')
                      : st === 'locked' ? t('lockedTapToSeeHowToUnlock') : t('availableNow'), v1: lesson.durationMinutes, v2: lesson.xpReward })}
                    onPress={() => {
                      if (st === 'locked') {
                        showLocked(course.levelLocked
                          ? t('levelLockedPassAssessment', {
                            v0: unlockLevelLabel(course.unlockAssessmentTypeId),
                            v1: course.requiredLevel ?? course.levelFrom,
                          })
                          : course.proOnly && !isPro
                          ? (DEMO_MODE
                            ? t('isPartOfProOpenPlansTo', { v0: course.title })
                            : t('isPartOfProOpenPlansTo', { v0: course.title }))
                          : t('finishThePreviousLessonInToUnlock', { v0: course.title, v1: lesson.title }));
                        return;
                      }
                      nav.navigate({ name: 'LessonOverview', lessonId: lesson.id });
                    }} />
                </View>
              );
            }) : null}
          </View>
          );
        })}
    </Page>
  );
}

/* ---------------- C3 Catalog ---------------- */
export function CourseCatalogScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  const courses = useAsync(() => repository.listCourses(), []);
  const lessons = useAsync(() => repository.listLessons(), []);
  const [query, setQuery] = useState('');
  const [skill, setSkill] = useState<'all' | SkillKey>('all');
  const [level, setLevel] = useState<string>('all');
  const [topic, setTopic] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  // Audit 69 M1 / 71 C3: filters start collapsed behind one toggle so
  // the first viewport holds courses, not three chip groups.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { theme } = useTheme();
  const [sort, setSort] = useState<'recommended' | 'shortest' | 'title'>('recommended');
  const topics = useMemo(() => [...new Set((courses.data ?? []).flatMap((c) => c.topics))], [courses.data]);
  const levels = useMemo(
    () => [...new Set((courses.data ?? []).flatMap((c) => [c.levelFrom, c.levelTo]))].sort(),
    [courses.data],
  );
  const skillOptions = useMemo(
    () => [...new Set((courses.data ?? []).flatMap((c) => c.skills))],
    [courses.data],
  );
  const duration = (course: Course) => (lessons.data ?? []).filter((l) => course.lessonIds.includes(l.id))
    .reduce((sum, l) => sum + l.durationMinutes, 0);
  const filtered = (courses.data ?? [])
    .filter((c) => !normalizeCatalogQuery(query) || `${c.title} ${c.description} ${c.topics.join(' ')}`.toLowerCase().includes(normalizeCatalogQuery(query)))
    .filter((c) => skill === 'all' || c.skills.includes(skill))
    .filter((c) => level === 'all' || c.levelFrom === level || c.levelTo === level)
    .filter((c) => topic === 'all' || c.topics.includes(topic))
    .filter((c) => !savedOnly || c.lessonIds.some((id) => state.bookmarkedLessonIds.includes(id)))
    .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title)
      : sort === 'shortest' ? duration(a) - duration(b)
      : recommendedCourseRank(a, state.user.estimatedLevel, state.learningPrefs.topics)
        - recommendedCourseRank(b, state.user.estimatedLevel, state.learningPrefs.topics));
  const reset = () => { setQuery(''); setSkill('all'); setLevel('all'); setTopic('all'); setSavedOnly(false); };
  const filterVis = catalogFilterVisibility(courses.data ?? []);
  const isPro = state.subscription.planId !== 'free';
  const activeFilters = (skill !== 'all' ? 1 : 0) + (level !== 'all' ? 1 : 0)
    + (topic !== 'all' ? 1 : 0) + (savedOnly ? 1 : 0);
  const chipRow = (label: string, chips: React.ReactNode) => (
    <View style={{ gap: 6 }}>
      <AppText variant="caption" color="secondary" style={{ fontWeight: '800' }}>{label}</AppText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexDirection: 'row', gap: 8, paddingRight: 4 }}>
        {chips}
      </ScrollView>
    </View>
  );
  return (
    <Page gap={12}>
      <ScreenHeader title={t('tabLearn')} subtitle={t('catalogSubtitle')} eyebrow={t('eXPLORE')}
        right={<IconButton icon="map-outline" label={t('openLearningPath')} onPress={() => nav.navigate({ name: 'LearningPath' })} />} />
      {/* No hero above the catalog (69 M1/M4): search + filter toggle,
          then courses in the first viewport. */}
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <SearchField value={query} onChangeText={setQuery} placeholder={t('searchCourses')} />
        </View>
        <Pressable onPress={() => setFiltersOpen((v) => !v)}
          accessibilityRole="button" accessibilityLabel={t('phraseFilter')}
          accessibilityState={{ expanded: filtersOpen }}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56,
            paddingHorizontal: 16, borderRadius: 999,
            backgroundColor: filtersOpen || activeFilters ? theme.colors.lavenderSoft : theme.colors.surface,
            borderWidth: 1.5, borderColor: theme.colors.borderControl,
            opacity: pressed ? 0.85 : 1, ...theme.shadows.soft,
          })}>
          <Ionicons name="options-outline" size={19} color={theme.colors.violet} />
          <AppText variant="bodyMedium" color="primary">{t('phraseFilter')}</AppText>
          {activeFilters ? <Badge label={`${activeFilters}`} tone="coral" /> : null}
        </Pressable>
      </View>
      {filtersOpen ? (
        <View style={{ gap: 10 }}>
          {filterVis.showSkills ? chipRow(t('skill'), (<>
            <Chip label={t('allSkills')} selected={skill === 'all'} onPress={() => setSkill('all')} />
            {skillOptions.map((s) => (
              <Chip key={s} label={skillLabel(s)} selected={skill === s} onPress={() => setSkill(s)} />
            ))}
          </>)) : null}
          {chipRow(t('anyLevel'), (<>
            {(['all', ...levels]).map((l) => (
              <Chip key={l} label={l === 'all' ? t('anyLevel') : l} selected={level === l} onPress={() => setLevel(l)} />
            ))}
            <Chip label={t('savedLabel')} icon="bookmark-outline" selected={savedOnly} onPress={() => setSavedOnly((v) => !v)} />
          </>))}
          {filterVis.showTopics ? chipRow(t('phraseTopic'), (<>
            <Chip label={t('phraseAllTopics')} selected={topic === 'all'} onPress={() => setTopic('all')} />
            {topics.map((tp) => <Chip key={tp} label={tPhrase(tp)} selected={topic === tp} onPress={() => setTopic(topic === tp ? 'all' : tp)} />)}
          </>)) : null}
          {activeFilters ? (
            <Button title={t('resetFilters')} variant="tertiary" size="medium" onPress={reset} />
          ) : null}
        </View>
      ) : null}
      {courses.data && filtered.length === 0 ? (
        <EmptyState compact icon="search-outline" title={t('noCoursesMatch')}
          body={t('nothingMatchesTryADifferentSearchOr', { v0: query.trim() || t('theseFilters') })}
          actionLabel={t('resetFilters')} onAction={reset} />
      ) : null}
      <SegmentedControl value={sort} onChange={setSort} options={[
        { value: 'recommended', label: t('sortRecommended') }, { value: 'shortest', label: t('sortShortest') }, { value: 'title', label: 'A–Z' },
      ]} />
      {lessons.error ? (
        <Banner tone="warning" icon="cloud-offline-outline" title={t('lessonTimesUnavailable')}
          body={t('courseDurationsCouldNotLoad', { v0: lessons.error })}
          actionLabel={t('retry')} onAction={lessons.retry} />
      ) : null}
      {courses.loading ? <LoadingList />
        : courses.error ? <ErrorState message={courses.error} onRetry={courses.retry} />
        : filtered.length === 0 ? null
        : filtered.map((course, courseIdx) => {
          const done = course.lessonIds.filter((id) => state.progress.completedLessonIds.includes(id)).length;
          return (
            <Card key={course.id} tone={courseIdx % 3 === 1 ? 'peach' : courseIdx % 3 === 2 ? 'soft' : 'surface'}
              onPress={() => nav.navigate({ name: 'CourseDetail', courseId: course.id })}
              accessibilityLabel={t('course8C39', { v0: course.title })}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <IconTile icon={courseIconForLevel(course.levelFrom, course.icon) as never} size={54} toneKey={course.title} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="h4">{course.title}</AppText>
                  {course.outcome ? <AppText variant="caption" color="secondary">{course.outcome}</AppText> : null}
                </View>
                {course.proOnly && !isPro ? <Badge label={t('pRO')} tone="warning" /> : null}
              </View>
              <AppText color="secondary">{course.description}</AppText>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Badge label={courseLevelRangeLabel(course.levelFrom, course.levelTo)} />
                <Badge label={`${course.lessonIds.length} ${t('lessonsLabel')}`} tone="info" />
                {lessons.error ? null : <Badge label={t('durationMin', { v0: duration(course) })} tone="info" />}
                {done ? <Badge label={t('done01AD', { v0: done, v1: course.lessonIds.length })} tone="success" /> : null}
              </View>
              <ProgressBar value={(done / Math.max(1, course.lessonIds.length)) * 100} label={t('completion', { v0: course.title })} />
            </Card>
          );
        })}
      <Button title={state.savedVocabularyIds.length
          ? `${t('reviewSavedWords')} (${state.savedVocabularyIds.length})` : t('reviewSavedWords')}
        variant="secondary" icon="bookmark-outline"
        onPress={() => {
          // Doc 54: saved words are an SRS deck — review the due ones.
          if (state.savedVocabularyIds.length) nav.navigate({ name: 'VocabularyReview' });
          else actions.showToast(t('noSavedWordsYetSaveWordsDuring'), 'info');
        }} />
    </Page>
  );
}

/* ---------------- C4 Course detail ---------------- */
export function CourseDetailScreen({ nav, courseId }: ScreenProps & { courseId: string }) {
  const { state } = useApp();
  const [wordQuery, setWordQuery] = useState('');
  const [showAllWords, setShowAllWords] = useState(false);
  const course = useAsync(() => repository.getCourse(courseId), [courseId]);
  const lessons = useAsync(() => repository.listLessons(courseId), [courseId]);
  // Curriculum integration (docs/bmad/44): the level's vocabulary,
  // assessment bank and pronunciation set must be reachable from
  // the course itself, not only via word-of-day / assessment center.
  const vocab = useAsync(() => repository.listVocabulary(), []);
  const assessmentTypes = useAsync(() => repository.listAssessmentTypes(), []);
  const isPro = state.subscription.planId !== 'free';
  if (course.loading || lessons.loading) return <Page><ScreenHeader title={t('course')} onBack={nav.goBack} /><LoadingList /></Page>;
  if (course.error || !course.data) return <Page><ScreenHeader title={t('course')} onBack={nav.goBack} /><ErrorState message={course.error ?? t('courseNotFound')} onRetry={course.retry} /></Page>;
  const c = course.data;
  const locked = c.proOnly && !isPro;
  const levelLocked = Boolean(c.levelLocked);
  const levelWords = (vocab.data ?? []).filter((v) => v.level === c.levelFrom);
  const levelAssessment = (assessmentTypes.data ?? []).find(
    (t) => t.id === `level-${c.levelFrom.toLowerCase()}`,
  );
  const next = (lessons.data ?? []).find((l) => !state.progress.completedLessonIds.includes(l.id)) ?? lessons.data?.[0];
  return (
    <Page footer={locked ? (
      <Button title={t('seeProPlans')} onPress={() => nav.navigate({ name: 'PlanOverview' })} />
    ) : levelLocked && c.unlockAssessmentTypeId ? (
      <Button title={t('unlockWithAssessment', { v0: unlockLevelLabel(c.unlockAssessmentTypeId) })}
        onPress={() => nav.navigate({ name: 'AssessmentInstructions', typeId: c.unlockAssessmentTypeId as string })} />
    ) : next ? (
      <Button title={state.progress.completedLessonIds.includes(next.id) ? t('reviewFirstLesson') : t('startNextLesson')}
        onPress={() => nav.navigate({ name: 'LessonOverview', lessonId: next.id })} />
    ) : undefined}>
      <ScreenHeader title={c.title} subtitle={c.outcome || courseLevelRangeLabel(c.levelFrom, c.levelTo)} onBack={nav.goBack} />
      <HeroCard variant="compact" eyebrow={t('lESSONS', { v0: courseLevelRangeLabel(c.levelFrom, c.levelTo), v1: c.lessonIds.length })} minHeight={136}
        illustration={c.id === 'c-travel' ? 'travel' : 'reading'}
        title={c.title} subtitle={c.description} />
      {locked ? <Banner tone="warning" icon="lock-closed-outline" title={t('partOfPro')}
        body={t('thisCourseIsIncludedWithProFree')} /> : null}
      {levelLocked ? <Banner tone="warning" icon="lock-closed-outline" title={t('lockedAboveYourLevel')}
        body={t('levelLockedPassAssessment', {
          v0: unlockLevelLabel(c.unlockAssessmentTypeId),
          v1: c.requiredLevel ?? c.levelFrom,
        })} /> : null}
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {c.skills.map((s) => <Badge key={s} label={skillLabel(s)} />)}
          {c.topics.map((tp) => <Badge key={tp} label={tPhrase(tp)} tone="info" />)}
        </View>
        <AppText variant="caption" color="secondary">{t('beforeYouStartE481')} {c.prerequisites}</AppText>
      </View>
      {levelAssessment ? (
        <Button title={t('assessmentF84E', { v0: c.levelFrom, v1: levelAssessment.title })} variant="secondary"
          icon="clipboard-outline"
          onPress={() => nav.navigate({ name: 'AssessmentInstructions', typeId: levelAssessment.id })} />
      ) : null}
      <Button title={t('pronunciationPracticeTyped', { v0: c.levelFrom })} variant="secondary" icon="mic-outline"
        onPress={() => nav.navigate({ name: 'Pronunciation', level: c.levelFrom })} />
      <SectionHeader title={t('lessons')} />
      {lessonModuleGroups(lessons.data ?? []).map((group) => (
        <View key={group.label ?? 'all'} style={{ gap: 10 }}>
          {group.label ? <AppText variant="h4">{group.label}</AppText> : null}
          {group.lessons.map((lesson) => {
        const done = state.progress.completedLessonIds.includes(lesson.id);
        const lock = lessonLockView(lesson, state.progress.completedLessonIds, c.lessonIds);
        const prereq = lock.prerequisiteLessonId
          ? (lessons.data ?? []).find((l) => l.id === lock.prerequisiteLessonId) : undefined;
        return (
          <Card key={lesson.id}
            onPress={() => locked ? nav.navigate({ name: 'PlanOverview' }) : nav.navigate({ name: 'LessonOverview', lessonId: lesson.id })}
            accessibilityLabel={t('lesson9B1E', { v0: lesson.title, v1: lock.locked ? t('locked') : '' })}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <IconTile icon={done ? 'checkmark' : locked || lock.locked ? 'lock-closed' : 'play'} size={46} toneKey={lesson.title} />
              <View style={{ flex: 1 }}>
                <AppText variant="bodyMedium">{lesson.title}</AppText>
                <AppText variant="caption" color="secondary">{lesson.objective}</AppText>
                <AppText variant="caption" color="tertiary">
                  {lock.levelLocked
                    ? t('lockedAboveYourLevel')
                    : lock.locked
                    ? t('lockedFinishFirst', { v0: prereq?.title ?? t('thePreviousLesson') })
                    : t('minXPCFA1', { v0: lesson.durationMinutes, v1: lesson.xpReward, v2: skillLabel(lesson.skill) })}
                </AppText>
              </View>
              {lock.locked ? <Badge label={t('lockedD0F2')} tone="warning" /> : null}
            </View>
          </Card>
        );
          })}
        </View>
      ))}
      {levelWords.length ? (
        <>
          <SectionHeader title={t('wordsAtThisLevel', { v0: levelWords.length })} />
          <SearchField value={wordQuery} onChangeText={setWordQuery} placeholder={t('searchWords', { v0: c.levelFrom })} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {levelWords
              .filter((v) => !wordQuery.trim() || v.word.toLowerCase().includes(wordQuery.trim().toLowerCase()))
              .slice(0, showAllWords || wordQuery.trim() ? undefined : 24)
              .map((v) => (
              <Chip key={v.id} label={v.word}
                onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: v.id })} />
            ))}
          </View>
          {!wordQuery.trim() && levelWords.length > 24 ? (
            <Button title={showAllWords ? t('showFewerWords') : t('showAllWords', { v0: levelWords.length })}
              variant="tertiary" size="small" onPress={() => setShowAllWords((v) => !v)} />
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

/* ---------------- C5 Lesson overview ---------------- */
export function LessonOverviewScreen({ nav, lessonId }: ScreenProps & { lessonId: string }) {
  const { state, actions } = useApp();
  const lesson = useAsync(() => repository.getLesson(lessonId), [lessonId]);
  const vocab = useAsync(() => repository.listVocabulary(), []);
  const [savedAnswers, setSavedAnswers] = useState<Record<string, unknown>>({});
  useEffect(() => {
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    if (!userId) return;
    void readDraft(lessonDraftKey(userId, lessonId)).then((raw) => {
      setSavedAnswers(parseLessonAnswers(raw, userId, lessonId));
    });
  }, [lessonId, state.user.id]);
  if (lesson.loading) return <Page><ScreenHeader title={t('lesson')} onBack={nav.goBack} /><LoadingList /></Page>;
  if (lesson.error || !lesson.data) return <Page><ScreenHeader title={t('lesson')} onBack={nav.goBack} /><ErrorState message={lesson.error ?? t('lessonNotFound')} onRetry={lesson.retry} /></Page>;
  const l = lesson.data;
  const done = state.progress.completedLessonIds.includes(l.id);
  const step = state.progress.lessonStep[l.id] ?? 0;
  // Q34-S1: server draft answers count for Resume/checkmarks even
  // in a fresh context with no local draft.
  const serverSaved = lessonAnswersFromServer(l.draftAnswers, l.blocks ?? []);
  const savedCount = Object.keys({ ...serverSaved, ...savedAnswers }).length;
  const blockAnswered = (blockId: string) => Boolean(serverSaved[blockId] || savedAnswers[blockId]);
  const bookmarked = state.bookmarkedLessonIds.includes(l.id);
  const proLocked = Boolean(l.proOnly) && state.subscription.planId === 'free';
  const lock = lessonLockView(l, state.progress.completedLessonIds);
  return (
    <Page footer={proLocked ? (
      <Button title={t('seeProPlans')} onPress={() => nav.navigate({ name: 'PlanOverview' })} />
    ) : lock.levelLocked && lock.unlockAssessmentTypeId ? (
      <Button title={t('unlockWithAssessment', { v0: unlockLevelLabel(lock.unlockAssessmentTypeId) })}
        onPress={() => nav.navigate({ name: 'AssessmentInstructions', typeId: lock.unlockAssessmentTypeId as string })} />
    ) : lock.locked ? (
      <Button title={t('goToPreviousLesson')}
        onPress={() => lock.prerequisiteLessonId
          ? nav.navigate({ name: 'LessonOverview', lessonId: lock.prerequisiteLessonId })
          : nav.goBack()} />
    ) : (
      <Button title={done ? t('reviewLesson') : step > 0 || savedCount ? t('resumeLesson') : t('startLesson')}
        onPress={() => nav.navigate(lessonRoute(l))} />
    )}>
      <ScreenHeader title={l.title} subtitle={t('min2163', { v0: l.level, v1: skillLabel(l.skill), v2: l.durationMinutes })} onBack={nav.goBack}
        right={lock.locked || proLocked ? undefined : (
          <IconButton icon={bookmarked ? 'bookmark' : 'bookmark-outline'}
            label={bookmarked ? t('removeBookmark') : t('bookmarkLesson')}
            onPress={() => {
              void actions.toggleBookmark(l.id)
                .then((now) => actions.showToast(now ? t('lessonBookmarked') : t('bookmarkRemoved')))
                .catch(() => undefined);
            }} />
        )} />
      <HeroCard variant="compact" gradient="sunset" minHeight={132}
        illustration={l.skill === 'reading' || l.skill === 'writing' ? 'reading' : l.skill === 'listening' ? 'cloud' : 'welcome'}
        bubble={`${l.xpReward} XP`}
        title={l.objective}
        subtitle={t('xPOnFirstCompletionMinutes', { v0: l.xpReward, v1: l.durationMinutes })}>
        {done ? <Badge label={t('completed')} tone="success" /> : lock.locked ? <Badge label={t('lockedD0F2')} tone="warning" /> : step > 0 || savedCount ? <Badge label={t('inProgressStep', { v0: clampedStep(step, l.blocks.length) + 1, v1: savedCount ? t('answered5A1B', { v0: savedCount }) : '' })} tone="white" /> : <Badge label={t('readyWhenYouAre')} tone="white" />}
      </HeroCard>
      {(() => { const h = lessonKindHonesty(l); return h && !lock.locked ? (
        <Banner tone="info" icon="information-circle-outline" title={h.title} body={h.body} />
      ) : null; })()}
      {lock.locked && !proLocked ? (
        <Banner tone="warning" icon="lock-closed-outline" title={t('thisLessonIsLocked')}
          body={lock.levelLocked
            ? t('levelLockedPassAssessment', {
              v0: unlockLevelLabel(lock.unlockAssessmentTypeId),
              v1: lock.requiredLevel ?? l.level,
            })
            : t('finishThePreviousLessonInThisCourse08C6')} />
      ) : null}
      {proLocked ? (
        <Banner tone="warning" icon="lock-closed-outline" title={t('partOfPro')}
          body={t('thisLessonIsIncludedWithProFree')} />
      ) : null}
      {lock.locked ? null : <SectionHeader title={t('inThisLesson')} />}
      {lock.locked ? null : (
      <Card>
        {l.blocks.map((block, i) => (
          <ListRow key={block.id}
            icon={done || blockAnswered(block.id) || (i < step && block.kind !== 'question')
              ? 'checkmark-circle-outline' : 'ellipse-outline'}
            title={block.title}
            subtitle={block.kind === 'question'
              ? (done || blockAnswered(block.id) ? t('checkYourUnderstandingAnswered') : t('checkYourUnderstandingNotAnsweredYet'))
              : block.kind === 'explanation' ? t('learnTheIdea')
              : block.kind === 'dialogue' ? t('listenAndRead')
              : block.kind === 'vocabulary' ? t('newWords')
              : block.kind === 'writing' ? t('draftFeedbackReviseInTheEditor')
              : block.kind === 'speaking' ? t('sayItOutLoud')
              : skillLabel(block.kind as SkillKey)} />
        ))}
      </Card>
      )}
      {lock.locked && l.vocabularyIds.length ? (
        <AppText variant="caption" color="tertiary">
          {t('vocabularyPreviewUnlocksWithTheLesson')} </AppText>
      ) : !lock.locked && (l.vocabularyIds.length || l.kind === 'vocabulary') ? (
        <>
          <SectionHeader title={l.vocabularyIds.length ? t('vocabularyPreview') : t('wordsAt', { v0: l.level })} />
          {(l.vocabularyIds.length
            ? (vocab.data ?? []).filter((v) => l.vocabularyIds.includes(v.id))
            : (vocab.data ?? []).filter((v) => v.level === l.level).slice(0, 5)).map((v) => (
        <Card key={v.id} onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: v.id })}
          accessibilityLabel={t('word1689', { v0: v.word })}>
          <AppText variant="h4">{v.word} <AppText variant="caption" color="tertiary">{v.phonetic}</AppText></AppText>
          <AppText color="secondary">{v.definition}</AppText>
        </Card>
          ))}
        </>
      ) : null}
    </Page>
  );
}

/* ---------------- C6 Lesson content player ---------------- */
function QuestionBlock({ block, onAnswered, initialSelected }: {
  block: LessonBlock;
  onAnswered: (questionId: string, value: string, correct: boolean | null) => void;
  initialSelected?: number;
}) {
  const { theme } = useTheme();
  const [selected, setSelected] = useState<number | null>(initialSelected ?? null);
  useEffect(() => {
    if (initialSelected !== undefined) setSelected(initialSelected);
  }, [initialSelected]);
  const q = block.question;
  if (!q) return null;
  const hasKey = q.correctIndex !== undefined;
  return (
    <Card>
      <AppText variant="h4">{block.title}</AppText>
      <AppText variant="bodyLarge">{q.prompt}</AppText>
      {q.options.map((option, i) => {
        const isCorrect = hasKey && selected !== null && i === q.correctIndex;
        const isWrongPick = hasKey && selected === i && i !== q.correctIndex;
        const isPicked = !hasKey && selected === i;
        return (
          <Pressable key={option} disabled={hasKey && selected !== null}
            onPress={() => {
              setSelected(i);
              onAnswered(q.id, String(i), hasKey ? i === q.correctIndex : null);
            }}
            accessibilityRole="radio" accessibilityLabel={option} accessibilityState={{ checked: selected === i }}
            style={{
              minHeight: 56, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 18, borderWidth: 2,
              borderColor: isCorrect ? theme.colors.success : isWrongPick ? theme.colors.danger
                : isPicked ? theme.colors.primary : theme.colors.borderStrong,
              backgroundColor: isCorrect ? theme.colors.successSoft : isWrongPick ? theme.colors.dangerSoft
                : isPicked ? theme.colors.primarySoft : theme.colors.surfaceSubtle,
            }}>
            <AppText variant="bodyMedium">{option}{isCorrect ? '  ✓' : isWrongPick ? '  ✕' : ''}</AppText>
          </Pressable>
        );
      })}
      {selected !== null && hasKey ? (
        <Banner tone={selected === q.correctIndex ? 'success' : 'warning'}
          title={selected === q.correctIndex ? t('greatWork') : t('almostHereIsWhy')} body={q.explanation ?? ''} />
      ) : selected !== null ? (
        <Banner tone="info" title={t('answerRecorded')}
          body={t('feedbackForThisQuestionArrivesWhenYou')} />
      ) : null}
    </Card>
  );
}

function SpeakingBlock({ block, lesson }: { block: LessonBlock; lesson: Lesson }) {
  const { state, actions } = useApp();
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    if (text.trim().split(/\s+/).length < 4) { actions.showToast(t('writeAFullerSentenceFirst4Words'), 'error'); return; }
    setLoading(true);
    try {
      const scenario = DEMO_MODE
        ? await repository.getScenario('s-free-day')
        : await repository.listScenarios().then((list) => {
            if (!list.length) throw new Error(t('noTutorScenarioIsAvailableYet'));
            // M15: nearest level to this lesson, not list[0] blindly.
            const order = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
            const target = order.indexOf(lesson.level);
            return [...list].sort((a, b) =>
              Math.abs(order.indexOf(a.level) - target) - Math.abs(order.indexOf(b.level) - target))[0];
          });
      const reply = await repository.tutorReply(text, scenario, state.learningPrefs.correctionStyle);
      setFeedback([reply.text, reply.correction ? t('tryE5EC', { v0: reply.correction }) : '', reply.explanation ?? ''].filter(Boolean).join('\n'));
      actions.bumpSkill('speaking', 1);
    } catch (e) {
      if (isConsentRequired(e)) {
        setFeedback(t('aIProcessingConsentIsNeededFirstTurn'));
      } else {
        setFeedback(errorMessage(e, t('feedbackUnavailable')));
      }
    } finally { setLoading(false); }
  };
  return (
    <Card>
      <AppText variant="h4">{block.title}</AppText>
      <AppText color="secondary">{block.body}</AppText>
      <Banner tone="info" title={t('speakingPracticeTyped')}
        body={t('typeWhatYouWouldSayAndLeri')} />
      <Field label={t('yourSpokenResponseTyped')} value={text} onChangeText={setText} multiline
        placeholder={t('typeYourSentencesHere')} />
      <Button title={t('getFeedback')} loading={loading} disabled={!text.trim()} onPress={submit} />
      {feedback ? <Banner tone="success" icon="chatbubble-ellipses-outline" title={t('tutorFeedback')} body={feedback} /> : null}
      <AppText variant="caption" color="tertiary">{t('lesson5F41')} {lesson.title}</AppText>
    </Card>
  );
}

export function LessonPlayer({ nav, lessonId, mode }: ScreenProps & { lessonId: string; mode: 'content' | 'grammar' | 'listening' | 'reading' }) {
  const { state, actions } = useApp();
  const lesson = useAsync(() => repository.getLesson(lessonId), [lessonId]);
  const vocab = useAsync(() => repository.listVocabulary(), []);
  const [step, setStep] = useState(state.progress.lessonStep[lessonId] ?? 0);
  const [answered, setAnswered] = useState<Record<string, { questionId: string; value: string; correct: boolean | null }>>(() => {
    // Web refresh: restore synchronously before first render (S1).
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    return userId ? parseLessonAnswers(readDraftSync(lessonDraftKey(userId, lessonId)), userId, lessonId) : {};
  });
  const [answersRestored, setAnswersRestored] = useState(false);
  const [restoredAt, setRestoredAt] = useState<{ step: number; at: number } | null>(null);
  useEffect(() => {
    // Native (async store) + late user id: merge saved answers once.
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    if (!userId) return;
    let alive = true;
    void readDraft(lessonDraftKey(userId, lessonId)).then((raw) => {
      if (!alive) return;
      const saved = parseLessonAnswers(raw, userId, lessonId);
      if (Object.keys(saved).length) {
        setAnswered((cur) => ({ ...saved, ...cur }));
        setAnswersRestored(true);
        setRestoredAt({ step: state.progress.lessonStep[lessonId] ?? 0, at: Date.now() });
      }
    });
    return () => { alive = false; };
  }, [lessonId, state.user.id]);
  const persistAnswers = (next: Record<string, { questionId: string; value: string; correct: boolean | null }>) => {
    const userId = DEMO_MODE ? 'demo' : state.user.id;
    if (!userId) return;
    writeDraft(lessonDraftKey(userId, lessonId), JSON.stringify({
      userId, lessonId, answers: next, savedAt: Date.now(),
    }));
  };
  const [answerSaveError, setAnswerSaveError] = useState<string | null>(null);
  const serverMergedFor = useRef<string | null>(null);
  useEffect(() => {
    // Q34-S1: restore server draft answers once the lesson (with
    // its draftAnswers) loads — this is what a fresh browser/device
    // sees. Local answers overlay the server copy.
    const data = lesson.data;
    if (!data || DEMO_MODE || serverMergedFor.current === lessonId) return;
    serverMergedFor.current = lessonId;
    const serverAnswers = lessonAnswersFromServer(data.draftAnswers, data.blocks ?? []);
    if (Object.keys(serverAnswers).length) {
      setAnswered((cur) => mergeLessonAnswers(serverAnswers, cur));
      setAnswersRestored(true);
      setRestoredAt({ step: state.progress.lessonStep[lessonId] ?? 0, at: Date.now() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.data, lessonId]);
  const [reported, setReported] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [failedResult, setFailedResult] = useState<{
    scorePercent?: number;
    answers?: { questionId: string; correct: boolean; correctIndex?: number; explanation?: string }[];
  } | null>(null);
  const { actions: playerActions } = useApp();
  // PF06-S1: never start (and error-toast) for a locked or
  // wrong-mode deep link — only once the lesson is really openable.
  const startable = Boolean(lesson.data)
    && !lessonModeMismatch(mode, lesson.data!.kind)
    && !lessonLockView(lesson.data!, state.progress.completedLessonIds).locked
    && (lesson.data!.blocks?.length ?? 0) > 0;
  useEffect(() => {
    if (startable) playerActions.startLesson(lessonId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startable, lessonId]);
  const [textSize, setTextSize] = useState(16);
  const startedAtRef = useRef(Date.now());
  if (lesson.loading) return <Page><ScreenHeader title={t('lesson')} onBack={nav.goBack} /><LoadingList /></Page>;
  if (lesson.error || !lesson.data) return <Page><ScreenHeader title={t('lesson')} onBack={nav.goBack} /><ErrorState message={lesson.error ?? t('lessonNotFound')} onRetry={lesson.retry} /></Page>;
  const l = lesson.data;
  const blocks = l.blocks ?? [];
  // QA32 R1: kind-framed players only open their own kind, like
  // the writing guard — a grammar/listening/reading deep link to
  // an MCQ speaking lesson must not render mis-framed.
  if (lessonModeMismatch(mode, l.kind)) {
    return (
      <Page footer={(
        <Button title={t('openThisLessonInstead')}
          onPress={() => nav.replace({ name: 'LessonOverview', lessonId: l.id })} />
      )}>
        <ScreenHeader title={mode.charAt(0).toUpperCase() + mode.slice(1)} onBack={nav.goBack} />
        <EmptyState icon="book-outline" illustration="reading"
          title={t('thisLessonHasNoPlayer', { v0: mode })}
          body={t('isALessonPracticeOpensFromA', { v0: l.title, v1: skillLabel(l.skill).toLowerCase(), v2: mode.charAt(0).toUpperCase() + mode.slice(1), v3: mode })} />
      </Page>
    );
  }
  const playerLock = lessonLockView(l, state.progress.completedLessonIds);
  if (playerLock.locked || blocks.length === 0) {
    return (
      <Page footer={(
        <Button title={t('backToLessonOverview')}
          onPress={() => nav.replace({ name: 'LessonOverview', lessonId: l.id })} />
      )}>
        <ScreenHeader title={l.title} onBack={nav.goBack} />
        <Banner tone="warning" icon="lock-closed-outline" title={t('thisLessonIsLocked')}
          body={t('finishThePreviousLessonInThisCourse')} />
        <EmptyState icon="lock-closed-outline" title={t('notAvailableYet')}
          body={l.objective} />
      </Page>
    );
  }
  const safeStep = clampedStep(step, blocks.length);
  const block = blocks[safeStep];
  const isLast = safeStep >= blocks.length - 1;
  const bookmarked = state.bookmarkedLessonIds.includes(l.id);
  const questionBlocks = blocks.filter((b) => b.kind === 'question' && b.question);
  const finish = async () => {
    const unanswered = questionBlocks.find((b) => !answered[b.id]);
    if (unanswered && !DEMO_MODE) {
      actions.showToast(t('answerEveryQuestionFirstUnansweredQuestionsScore'), 'error');
      goStep(blocks.indexOf(unanswered));
      return;
    }
    setFinishing(true);
    try {
      const answers = Object.values(answered).map((a) => ({ questionId: a.questionId, value: a.value }));
      const result = await actions.completeLesson(l.id, l.xpReward, l.durationMinutes, l.title, answers,
        lessonActiveSeconds(startedAtRef.current, Date.now(), l.durationMinutes));
      actions.bumpSkill(l.skill, 2); // demo only; server owns skill scores
      if (!result.passed) {
        // Honest not-yet: no celebration screen, no completion claim.
        setFailedResult({ scorePercent: result.scorePercent, answers: result.answers });
        return;
      }
      clearDraft(lessonDraftKey(DEMO_MODE ? 'demo' : state.user.id, l.id));
      nav.replace({
        name: 'LessonComplete', lessonId: l.id,
        xpEarned: result.xpEarned, scorePercent: result.scorePercent,
      });
    } catch (e) {
      actions.showToast(t('lessonNotCompletedYourProgressIsKept', { v0: errorMessage(e) }), 'error');
    } finally { setFinishing(false); }
  };
  const goStep = (next: number) => {
    const clamped = Math.max(0, Math.min(blocks.length - 1, next));
    setStep(clamped);
    actions.setLessonStep(l.id, clamped);
  };
  const tryAgain = () => {
    setFailedResult(null); setAnswered({});
    clearDraft(lessonDraftKey(DEMO_MODE ? 'demo' : state.user.id, l.id));
    // Q34-S1: the scored answers were revealed — discard the server
    // draft too so they never restore into the fresh attempt.
    if (!DEMO_MODE) {
      lessonApi.clearAnswers(l.id).catch((e) => setAnswerSaveError(
        t('previousAnswersCouldNotBeClearedOn', { v0: errorMessage(e) }),
      ));
    }
    goStep(0);
  };
  const vocabItem = block.vocabularyId ? (vocab.data ?? []).find((v) => v.id === block.vocabularyId) : undefined;
  // QA speech: real API lessons have no transcript field; the TTS
  // player reads the explanation material (lessonListenText).
  const listenText = lessonListenText(l);
  const questionUnanswered = block.kind === 'question' && !!block.question && !answered[block.id];
  return (
    <Page footer={(
      <View style={{ gap: 8 }}>
        {questionUnanswered ? (
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
            {t('answerThisQuestionToContinueSkippedQuestions')} </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title={t('previous')} variant="secondary" disabled={safeStep === 0} onPress={() => goStep(safeStep - 1)} style={{ flex: 1 }} />
          {failedResult
            // Audit 26 K2 (UI side): after a failed submit the footer must
            // not offer Finish again with the same answers — the only
            // forward action is a fresh attempt.
            ? <Button title={t('tryTheLessonAgain')} onPress={tryAgain} style={{ flex: 2 }} />
            : isLast
              ? <Button title={t('finishLesson')} loading={finishing} disabled={questionUnanswered} onPress={() => void finish()} style={{ flex: 2 }} />
              : <Button title={t('next10AC')} disabled={questionUnanswered} onPress={() => goStep(safeStep + 1)} style={{ flex: 2 }} />}
        </View>
      </View>
    )}>
      <ScreenHeader title={l.title} subtitle={t('stepOf', { v0: safeStep + 1, v1: blocks.length, v2: l.objective })} onBack={nav.goBack}
        right={(
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <IconButton icon={bookmarked ? 'bookmark' : 'bookmark-outline'} label={t('bookmarkLesson')}
              onPress={() => { void actions.toggleBookmark(l.id).catch(() => undefined); }} />
            <IconButton icon="flag-outline" label={t('reportContent')}
              onPress={() => {
                void actions.reportContent(l.id).then((ok) => { if (ok) setReported(true); });
              }} />
          </View>
        )} />
      <ProgressBar value={((safeStep + 1) / blocks.length) * 100} label={t('lessonProgress')} />
      <HeroCard variant="soft" illustration={mode === 'reading' ? 'reading' : mode === 'listening' ? 'cloud' : mode === 'grammar' ? 'welcome' : 'coffee'}
        title={block?.kind === 'question' ? l.objective : (block?.title ?? l.title)}
        subtitle={safeStep === 0 ? t('letSStartGentlyOneStepAt') : isLast ? t('lastStepFinishStrong') : t('stepOf93E1', { v0: safeStep + 1, v1: blocks.length })}
        minHeight={92} />
      {(() => { const h = lessonKindHonesty(l); return h ? (
        <Banner tone="info" icon="information-circle-outline" title={h.title} body={h.body} />
      ) : null; })()}
      {reported ? <Banner tone="info" title={t('thanksForReporting')} body={t('thisLessonWasFlaggedForContentReview')} /> : null}
      {answersRestored && restoredAt && Object.keys(answered).length
        && restoredBannerVisible({ shownStep: restoredAt.step, currentStep: step, shownAt: restoredAt.at, now: Date.now() }) ? (
        <Banner tone="info" icon="refresh-outline" title={t('answersRestored')}
          body={t('savedAnswerFromBeforePickUpWhere', { v0: Object.keys(answered).length, v1: Object.keys(answered).length === 1 ? '' : 's' })}
          onDismiss={() => setAnswersRestored(false)} />
      ) : null}
      {answerSaveError ? (
        <Banner tone="warning" icon="cloud-offline-outline" title={t('savingProblem')}
          body={answerSaveError} onDismiss={() => setAnswerSaveError(null)} />
      ) : null}
      {failedResult ? (
        <Card>
          <AppText variant="h4">{t('notPassedYet')}{failedResult.scorePercent !== undefined ? ` — ${failedResult.scorePercent}%` : ''}</AppText>
          <AppText color="secondary">
            {t('youNeed70ToCompleteThisLesson')} </AppText>
          {(failedResult.answers ?? []).map((a) => {
            const q = questionBlocks.find((b) => b.question?.id === a.questionId)?.question;
            if (!q) return null;
            return (
              <View key={a.questionId} style={{ gap: 2 }}>
                <AppText variant="bodyMedium">{a.correct ? '✓' : '✕'} {q.prompt}</AppText>
                {a.correctIndex !== undefined ? (
                  <AppText variant="caption" color="secondary">{t('correctAnswer')} {q.options[a.correctIndex]}</AppText>
                ) : null}
                {a.explanation ? <AppText variant="caption" color="secondary">{a.explanation}</AppText> : null}
              </View>
            );
          })}
          <Button title={t('tryTheLessonAgain')} onPress={tryAgain} />
        </Card>
      ) : null}

      {mode === 'listening' && listenText ? (
        <SamplePlayer title={t('listeningSample')} durationSeconds={45} transcript={listenText}
          ttsText={listenText} showTranscript={state.accessibility.captions} />
      ) : null}
      {mode === 'reading' && l.article ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AppText variant="h4">{t('article')}</AppText>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Chip label="A−" onPress={() => setTextSize((s) => Math.max(13, s - 1))} />
              <Chip label="A+" onPress={() => setTextSize((s) => Math.min(22, s + 1))} />
            </View>
          </View>
          <AppText style={{ fontSize: textSize, lineHeight: textSize * 1.55 }}>{l.article}</AppText>
          <AppText variant="caption" color="secondary">{t('textSizeAATapAWord')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(vocab.data ?? []).filter((v) => l.vocabularyIds.includes(v.id)).map((v) => (
              <Chip key={v.id} label={v.word} onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: v.id })} />
            ))}
          </View>
        </Card>
      ) : null}
      {mode === 'grammar' ? (
        <Banner tone="info" icon="construct-outline" title={t('grammarFocus')}
          body={t('answerEachQuestionExplanationsForEveryAnswer')} />
      ) : null}

      {block.kind === 'question' ? (
        <QuestionBlock key={block.id} block={block}
          initialSelected={answered[block.id] ? Number(answered[block.id].value) : undefined}
          onAnswered={(questionId, value, correct) => {
            setAnswered((a) => {
              const next = { ...a, [block.id]: { questionId, value, correct } };
              persistAnswers(next);
              return next;
            });
            // Q34-S1: autosave to the server too, so the answer is
            // restored from any context — not only this device.
            if (!DEMO_MODE) {
              lessonApi.saveAnswer(l.id, questionId, value)
                .then(() => setAnswerSaveError(null))
                .catch((e) => setAnswerSaveError(
                  t('answerNotSavedToTheServerYet', { v0: errorMessage(e) }),
                ));
            }
          }} />
      ) : block.kind === 'speaking' ? (
        <SpeakingBlock key={block.id} block={block} lesson={l} />
      ) : block.kind === 'vocabulary' && vocabItem ? (
        <Card onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: vocabItem.id })}
          accessibilityLabel={t('word1689', { v0: vocabItem.word })}>
          <AppText variant="h3">{vocabItem.word}</AppText>
          <AppText color="secondary">{vocabItem.partOfSpeech ? `${vocabItem.partOfSpeech} · ${vocabItem.phonetic}` : vocabItem.phonetic}</AppText>
          <AppText>{vocabItem.definition}</AppText>
          <AppText color="secondary">“{vocabItem.example}”</AppText>
          <AppText variant="caption" color="primary">{t('tapForFullDetailAndSaving')}</AppText>
        </Card>
      ) : block.kind === 'audio' || block.kind === 'video' ? (
        <View style={{ gap: 12 }}>
          <Card>
            <AppText variant="h4">{block.title}</AppText>
            <AppText color="secondary">{block.body}</AppText>
          </Card>
          {listenText ? (
            <SamplePlayer title={block.title} durationSeconds={45} transcript={listenText}
              ttsText={listenText} showTranscript={state.accessibility.captions} />
          ) : null}
        </View>
      ) : block.kind === 'writing' ? (
        <Card>
          <AppText variant="h4">{block.title}</AppText>
          <AppText color="secondary">{block.body}</AppText>
          <Button title={t('openWritingEditor')} onPress={() => nav.navigate({ name: 'WritingLesson', lessonId: l.id })} />
        </Card>
      ) : (
        <Card>
          <AppText variant="h4">{block.title}</AppText>
          <AppText variant="bodyLarge">{block.body}</AppText>
          {block.detail ? <Banner tone="warning" icon="bulb-outline" title={t('watchOut')} body={block.detail} /> : null}
        </Card>
      )}
      {Object.keys(answered).length ? (
        <AppText variant="caption" color="secondary">
          {DEMO_MODE
            ? t('questionsAnsweredCorrectOf', { v0: Object.values(answered).filter((a) => a.correct).length, v1: Object.keys(answered).length })
            : t('questionsAnswered3569', { v0: Object.keys(answered).length })}
        </AppText>
      ) : null}
    </Page>
  );
}

export const LessonContentScreen = (p: ScreenProps & { lessonId: string }) => <LessonPlayer {...p} mode="content" />;
export const GrammarLessonScreen = (p: ScreenProps & { lessonId: string }) => <LessonPlayer {...p} mode="grammar" />;
export const ListeningLessonScreen = (p: ScreenProps & { lessonId: string }) => <LessonPlayer {...p} mode="listening" />;
export const ReadingLessonScreen = (p: ScreenProps & { lessonId: string }) => <LessonPlayer {...p} mode="reading" />;

/* ---------------- C7 Vocabulary detail (Lesson) ---------------- */
export function VocabularyDetailScreen({ nav, vocabularyId }: ScreenProps & { vocabularyId: string }) {
  const { state, actions } = useApp();
  const { theme } = useTheme();
  const item = useAsync(() => repository.getVocabulary(vocabularyId), [vocabularyId]);
  const all = useAsync(() => repository.listVocabulary(), []);
  const [showTranslation, setShowTranslation] = useState(false);
  const [savePending, setSavePending] = useState(false);
  // PF11: translation reveal belongs to one word; navigating to a
  // related/saved word must not pre-reveal its translation.
  useEffect(() => { setShowTranslation(false); }, [vocabularyId]);

  if (item.loading) return <Page><ScreenHeader title={t('vocabulary')} onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  if (item.error || !item.data) return <Page><ScreenHeader title={t('vocabulary')} onBack={nav.goBack} /><ErrorState message={item.error ?? t('wordNotFound')} onRetry={item.retry} /></Page>;
  const v = item.data;
  const saved = state.savedVocabularyIds.includes(v.id);
  const related = (all.data ?? []).filter((w) => v.related.includes(w.word));
  const saySentence = v.example;
  const view = vocabularyDetailView(v);
  return (
    <Page footer={(
      <Button title={saved ? t('savedTapToRemove') : t('saveWord')} icon={saved ? 'bookmark' : 'bookmark-outline'}
        variant={saved ? 'secondary' : 'primary'} loading={savePending}
        onPress={() => {
          // PF11: toast only after the server confirms; a failed
          // save must not announce success first.
          setSavePending(true);
          actions.toggleSavedVocabulary(v.id)
            .then((nowSaved) => actions.showToast(nowSaved ? t('savedForReview', { v0: v.word }) : t('removedFromSavedWords')))
            .catch(() => undefined)
            .finally(() => setSavePending(false));
        }} />
    )}>
      <ScreenHeader title={v.word} subtitle={v.partOfSpeech ? `${v.level} · ${v.partOfSpeech}` : v.level} onBack={nav.goBack} />

      {/* Vocab card: soft gradient + Leri, readable in both themes */}
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <Gradient colors={theme.mode === 'dark' ? ['#352B78', '#4E2A63'] : ['#EDE9FE', '#FFE9DE']}
          direction="diagonal" style={{ height: 104, justifyContent: 'flex-end', padding: 14 }}>
          <Illustration variant="reading" width={150} height={104}
            style={{ position: 'absolute', right: 2, bottom: 0 }} />
          <View style={{
            alignSelf: 'flex-start', backgroundColor: theme.colors.surface,
            borderWidth: 1, borderColor: theme.colors.border,
            borderRadius: 999, paddingHorizontal: 13, paddingVertical: 6, ...theme.shadows.soft,
          }}>
            <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>{saved ? t('savedForReview3FC9') : t('word', { v0: v.level })}</AppText>
          </View>
        </Gradient>
        <View style={{ padding: 18, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <AppText variant="display" style={{ flex: 1 }}>{v.word}</AppText>
            <Badge label={v.level} tone="coral" />
          </View>
          <AppText color="secondary">{v.partOfSpeech ? `${v.phonetic} · ${v.partOfSpeech}` : v.phonetic}</AppText>
          <AppText variant="caption" color="tertiary">{view.definitionLabel}</AppText>
          <AppText variant="bodyLarge">{v.definition}</AppText>
          <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
            style={{ borderRadius: 18, padding: 14, marginTop: 4 }}>
            <AppText variant="bodyMedium">
              <AppText variant="bodyMedium" color="primary">“ </AppText>
              {v.example}
              <AppText variant="bodyMedium" color="primary"> ”</AppText>
            </AppText>
          </Gradient>
        </View>
      </Card>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppText variant="h3">{t('nowSayIt')}</AppText>
        <Ionicons name="sparkles" size={19} color={theme.colors.violet} />
      </View>
      <Card>
        <AppText variant="bodyLarge">
          <AppText variant="bodyLarge" color="primary">“ </AppText>{saySentence}
          <AppText variant="bodyLarge" color="primary"> ”</AppText>
        </AppText>
        <AppText variant="caption" color="secondary">
          {v.phonetic} {t('noAudioModelForWordsYetSo')} </AppText>
        <ListenButton text={v.word} label={t('speechListenWord')} />
        <ListenButton text={saySentence} label={t('speechListenExample')} />
        <AppText variant="caption" color="tertiary">{t('speechListenQuotaNote')}</AppText>
        <Button title={t('practiseSayingIt')} icon="mic" size="medium"
          onPress={() => nav.navigate({
            name: 'Pronunciation', phrase: saySentence,
            focus: t('stressClearlyInTheSentence', { v0: v.word }),
          })} />
      </Card>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={104} height={78} radius={20} />
        <SpeechBubble text={t('sayOutLoudOnceLeriBelievesIn', { v0: v.word })} />
      </View>

      {view.showGuessCard ? (
      <Card>
        <AppText variant="h4">Bahasa Indonesia</AppText>
        {showTranslation ? (
          <>
            <AppText variant="bodyLarge">{v.word} = {v.translationId}</AppText>
            <Button title={t('hideIndonesianTranslation')} variant="tertiary" size="small" onPress={() => setShowTranslation(false)} />
          </>
        ) : (
          <>
            <AppText color="secondary">{t('tryToGuessTheMeaningFirstThen')}</AppText>
            <Button title={t('showIndonesianTranslation')} variant="tertiary" size="small" onPress={() => setShowTranslation(true)} />
          </>
        )}
      </Card>
      ) : null}
      {view.showRelated ? <SectionHeader title={t('relatedWords')} /> : null}
      {!view.showRelated ? null : related.length ? related.map((w) => (
        <Card key={w.id} onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: w.id })}
          accessibilityLabel={t('relatedWord', { v0: w.word })}>
          <AppText variant="bodyMedium">{w.word}</AppText>
          <AppText variant="caption" color="secondary">{w.definition}</AppText>
        </Card>
      )) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {v.related.map((w) => <Chip key={w} label={w} />)}
        </View>
      )}
      <Card>
        <AppText variant="h4">{t('yourSavedWords')}{state.savedVocabularyIds.length})</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(all.data ?? []).filter((w) => state.savedVocabularyIds.includes(w.id)).map((w) => (
            <Chip key={w.id} label={w.word} selected={w.id === v.id}
              onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: w.id })} />
          ))}
          {state.savedVocabularyIds.length === 0
            ? <AppText color="secondary">{t('saveUsefulWordsDuringLessonsToBuild')}</AppText> : null}
        </View>
        {state.savedVocabularyIds.length > 0 ? (
          <Button title={t('adaptiveStartReview')} variant="secondary" size="medium" icon="refresh"
            onPress={() => nav.navigate({ name: 'VocabularyReview' })} />
        ) : null}
        {state.savedVocabularyIds.length > 1 ? (
          <Button title={t('reviewNextSavedWord')} variant="secondary" size="medium" icon="arrow-forward"
            onPress={() => {
              const next = nextSavedWordId(state.savedVocabularyIds, v.id);
              if (next) nav.navigate({ name: 'VocabularyDetail', vocabularyId: next });
            }} />
        ) : null}
      </Card>
    </Page>
  );
}

/* ---------------- C11 Writing lesson ---------------- */
export function WritingLessonScreen({ nav, lessonId }: ScreenProps & { lessonId: string }) {
  const { state, actions } = useApp();
  const lesson = useAsync(() => repository.getLesson(lessonId), [lessonId]);
  const [feedback, setFeedback] = useState<{ summary: string; strengths: string[]; suggestions: string[]; wordCount?: number; score?: number; xpEarned?: number } | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(DEMO_MODE);
  const [consentNeeded, setConsentNeeded] = useState(false);
  // Audit 69 C1: every hook lives above the early returns below —
  // startedAtRef/checkAnswers used to sit after them, so the hook
  // count changed when lesson data arrived (React #310 crash).
  const startedAtRef = useRef(Date.now());
  const [checkAnswers, setCheckAnswers] = useState<Record<string, number>>({});
  // PF10: feedback/error belong to one lesson; never carry them into
  // another writing lesson opened in the same mount.
  useEffect(() => {
    setFeedback(null); setOriginal(null); setError(null);
    setConsentNeeded(false); setDraftLoaded(DEMO_MODE);
    setCheckAnswers({}); startedAtRef.current = Date.now();
  }, [lessonId]);
  const lessonIsWriting = lesson.data ? isWritingLesson(lesson.data) : null;
  useEffect(() => {
    if (DEMO_MODE || lessonIsWriting !== true) return;
    let alive = true;
    actions.loadWritingDraft(lessonId)
      .catch((e) => { if (alive) setError(t('draftCouldNotBeLoaded', { v0: errorMessage(e) })); })
      .finally(() => { if (alive) setDraftLoaded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, lessonIsWriting]);
  if (lesson.loading) return <Page><ScreenHeader title={t('writing')} onBack={nav.goBack} /><LoadingList /></Page>;
  if (lesson.error || !lesson.data) return <Page><ScreenHeader title={t('writing')} onBack={nav.goBack} /><ErrorState message={lesson.error ?? t('lessonNotFound')} onRetry={lesson.retry} /></Page>;
  const l = lesson.data;
  if (!isWritingLesson(l)) {
    return (
      <Page footer={(
        <Button title={t('openThisLessonInstead')}
          onPress={() => nav.replace({ name: 'LessonOverview', lessonId: l.id })} />
      )}>
        <ScreenHeader title={t('writing')} onBack={nav.goBack} />
        <EmptyState icon="create-outline" illustration="reading"
          title={t('thisLessonHasNoWritingEditor')}
          body={t('isALessonWritingPracticeOpensFrom', { v0: l.title, v1: skillLabel(l.skill).toLowerCase() })} />
      </Page>
    );
  }
  const draft = state.writingDrafts[l.id] ?? '';
  const words = writingWordCount(draft);
  const draftStatus = state.writingDraftStatus[l.id];
  const prompt = writingPromptView(l);
  const checkBlocks = (l.blocks ?? []).filter((b) => b.kind === 'question' && b.question);
  const requestFeedback = async () => {
    if (loading || submitting) return;
    const gate = writingFeedbackGate(words);
    if (gate) { setError(gate); return; }
    setError(null); setConsentNeeded(false); setLoading(true); setOriginal(draft);
    try {
      const result = await repository.writingFeedback(draft, prompt, l.id);
      setFeedback(result);
      actions.showToast(t('feedbackReadyScrollDownToReadIt'));
    } catch (e) {
      if (isConsentRequired(e)) {
        setConsentNeeded(true);
        setError(t('aIProcessingConsentIsNeededFirstYour'));
      } else {
        setError(t('yourDraftIsKept', { v0: errorMessage(e, t('feedbackUnavailable')) }));
      }
    } finally { setLoading(false); }
  };
  const agreeAndRetry = async () => {
    try {
      await actions.setAiProcessingConsent(true);
      setConsentNeeded(false);
      await requestFeedback();
    } catch (e) {
      setError(t('consentCouldNotBeSavedYourDraft', { v0: errorMessage(e) }));
    }
  };
  const submit = async () => {
    const gate = writingSubmitGate(draft);
    if (gate) { setError(gate); return; }
    if (submitting || loading) return;
    setSubmitting(true); setError(null);
    try {
      // PF10: the server completes on the saved draft, so flush the
      // autosave first — submitting inside the debounce window must
      // not complete (or fail) on stale text.
      await actions.saveWritingDraftNow(l.id);
      const result = await actions.completeLesson(l.id, l.xpReward, l.durationMinutes, l.title, [],
        lessonActiveSeconds(startedAtRef.current, Date.now(), l.durationMinutes));
      actions.bumpSkill('writing', 2); // demo only; server owns skill scores
      if (!result.passed) {
        setError(t('theServerDidNotMarkThisLesson'));
        return;
      }
      nav.replace({
        name: 'LessonComplete', lessonId: l.id,
        xpEarned: result.xpEarned, scorePercent: result.scorePercent,
      });
    } catch (e) {
      setError(t('writingNotSubmittedYourDraftIsKept', { v0: errorMessage(e) }));
    } finally { setSubmitting(false); }
  };
  return (
    <Page footer={(
      <View style={{ gap: 7 }}>
        {words < 10 ? (
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
            {t('writeAtLeast10WordsToSubmit')}{words}/10).
          </AppText>
        ) : null}
        <Button title={words < 10 ? t('submitWriting10Words', { v0: words }) : t('submitWriting')}
          loading={submitting} disabled={loading || !draftLoaded} onPress={() => void submit()} />
        <Button title={t('getFeedbackFirst')} variant="tertiary" size="medium" loading={loading}
          disabled={submitting || !draftLoaded} onPress={() => void requestFeedback()} />
      </View>
    )}>
      <ScreenHeader title={l.title} subtitle={t('draftFeedbackReviseYourOriginalStaysYours')} onBack={nav.goBack} />
      {/* QA32 DS2: no hero above the editor — the writing surface
          itself is the screen; prompt stays compact so the editor
          is tall and visible without scrolling. */}
      <Card tone="soft" style={{ paddingVertical: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconTile icon="create-outline" size={38} toneKey="prompt" />
          <View style={{ flex: 1 }}>
            <AppText variant="h4">{t('yourPrompt')}</AppText>
            <AppText color="secondary">{prompt}</AppText>
          </View>
        </View>
      </Card>
      {error ? <Banner tone="danger" icon="alert-circle-outline" title={t('writingCheck')} body={error} /> : null}
      {consentNeeded ? (
        <Button title={t('iAgreeTurnOnAIProcessing')} variant="secondary" size="medium"
          loading={loading} onPress={() => void agreeAndRetry()} />
      ) : null}
      <Field label={t('yourWriting')} value={draft} multiline editable={draftLoaded}
        style={{ minHeight: 260, fontSize: 16, lineHeight: 24 }}
        onChangeText={(text) => {
          actions.setWritingDraft(l.id, text);
          if (error && !writingFeedbackGate(writingWordCount(text))) setError(null);
        }}
        placeholder={t('writeHereYourDraftAutosaves')}
        hint={writingDraftHint(draftStatus, words, draftLoaded)} />
      {draftStatus === 'error' ? (
        <Button title={t('retrySave')} variant="secondary" size="medium"
          onPress={() => { void actions.saveWritingDraftNow(l.id).catch(() => undefined); }} />
      ) : null}
      {checkBlocks.length ? (
        <Card>
          <AppText variant="h4">{t('checkYourUnderstanding')}</AppText>
          <AppText color="secondary">
            {t('quickPracticeQuestionsFromThisLessonThey')} </AppText>
          {checkBlocks.map((b) => (
            <View key={b.id} style={{ gap: 6 }}>
              <AppText variant="bodyMedium">{b.question!.prompt}</AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {b.question!.options.map((opt, i) => (
                  <Chip key={opt} label={opt} selected={checkAnswers[b.id] === i}
                    onPress={() => setCheckAnswers((a) => ({ ...a, [b.id]: i }))} />
                ))}
              </View>
              {checkAnswers[b.id] !== undefined ? (
                <AppText variant="caption" color="secondary">
                  {t('practiceOnlyThisCheckIsNotScored')} </AppText>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}
      {feedback ? (
        <Card>
          <AppText variant="h4">{t('feedback')}{feedback.wordCount ? t('words1A8A', { v0: feedback.wordCount }) : ''}</AppText>
          {typeof feedback.score === 'number' || feedback.xpEarned ? (
            <AppText variant="caption" color="secondary">
              {typeof feedback.score === 'number' ? t('score', { v0: feedback.score }) : ''}
              {feedback.xpEarned ? t('xP', { v0: feedback.xpEarned }) : ''}
            </AppText>
          ) : null}
          <AppText>{feedback.summary}</AppText>
          <AppText variant="bodyMedium" color="success">{t('strengths')}</AppText>
          {feedback.strengths.map((s, i) => <AppText key={`st-${i}`} color="secondary">• {s}</AppText>)}
          <AppText variant="bodyMedium" color="warning">{t('suggestions')}</AppText>
          {feedback.suggestions.length
            ? feedback.suggestions.map((s, i) => <AppText key={`sg-${i}`} color="secondary">• {s}</AppText>)
            : <AppText color="secondary">{t('noChangesNeeded')}</AppText>}
          {original && original !== draft ? (
            <>
              <AppText variant="bodyMedium">{t('yourOriginalUnchanged')}</AppText>
              <AppText color="secondary">{original}</AppText>
            </>
          ) : null}
          <AppText variant="caption" color="tertiary">{t('suggestionsNeverOverwriteYourTextReviseAbove')}</AppText>
        </Card>
      ) : null}
    </Page>
  );
}

/* ---------------- C12 Lesson completion ---------------- */
export function LessonCompleteScreen({ nav, lessonId, xpEarned, scorePercent }:
  ScreenProps & { lessonId: string; xpEarned: number; scorePercent?: number }) {
  const { state } = useApp();
  const lesson = useAsync(() => repository.getLesson(lessonId), [lessonId]);
  const lessons = useAsync(() => repository.listLessons(), []);
  const courses = useAsync(() => repository.listCourses(), []);
  const l = lesson.data;
  const next = nextLessonCourseAware(lessons.data ?? [], courses.data ?? [],
    state.progress.completedLessonIds,
    { estimatedLevel: state.user.estimatedLevel, afterLessonId: lessonId });
  // Deep-link XP/score are claims, not facts (audit S4): only a recorded
  // completion may celebrate, XP comes from history / is clamped.
  const trusted = trustedLessonCompletion({
    claimedXp: xpEarned, claimedScore: scorePercent,
    lessonXpReward: l?.xpReward,
    isCompleted: state.progress.completedLessonIds.includes(lessonId),
    historyXp: lessonHistoryXp(state.history, lessonId),
  });
  if (!lesson.loading && l && !trusted.trusted) {
    return (
      <Page footer={(
        <View style={{ gap: 10 }}>
          <Button title={t('openThisLesson')} onPress={() => nav.replace({ name: 'LessonOverview', lessonId })} />
          <Button title={t('backToHome')} variant="secondary" onPress={() => nav.resetToTab('home')} />
        </View>
      )}>
        <ScreenHeader title={t('lesson')} onBack={nav.goBack} />
        <EmptyState icon="alert-circle-outline" title={t('noCompletionRecorded')}
          body={t('thisLessonHasNoRecordedCompletionOn')} />
      </Page>
    );
  }
  const shownXp = trusted.xpEarned;
  const shownScore = trusted.scorePercent;
  return (
    <Page footer={(
      <View style={{ gap: 7 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title={t('backToHome')} variant="secondary" onPress={() => nav.resetToTab('home')} style={{ flex: 1 }} />
          {next ? <Button title={t('nextLesson')} onPress={() => nav.replace({ name: 'LessonOverview', lessonId: next.id })} style={{ flex: 1.3 }} /> : null}
        </View>
        <Button title={t('practiseSpeaking')} variant="tertiary" size="small" onPress={() => nav.resetToTab('tutor')} />
      </View>
    )}>
      {trusted.trusted ? <Confetti /> : null}
      <HeroCard variant="compact" illustration="celebrate"
        bubble={lesson.loading ? t('checking') : t('xP05CE', { v0: shownXp })} minHeight={140}
        title={t('brilliantWork')}
        subtitle={`${l ? t('youWorkedOn', { v0: l.objective }) : t('greatWork')}${shownScore !== undefined ? t('score', { v0: shownScore }) : ''}`} />
      <Card tone="deep">
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          <View style={{ alignItems: 'center' }}>
            <AppText variant="metric" color="#FFFFFF">+{shownXp}</AppText>
            <AppText variant="caption" color="#D8CCFF">{t('xPEARNED')}</AppText>
          </View>
          <View style={{ alignItems: 'center' }}>
            <AppText variant="metric" color="#FFFFFF">{state.progress.xp}</AppText>
            <AppText variant="caption" color="#D8CCFF">{t('tOTALXP')}</AppText>
          </View>
          <View style={{ alignItems: 'center' }}>
            <AppText variant="metric" color="#FFFFFF">{state.progress.streakDays}</AppText>
            <AppText variant="caption" color="#D8CCFF">{t('dAYSTREAK')}</AppText>
          </View>
        </View>
        <ProgressBar value={state.progress.xpGoal > 0 ? (state.progress.xp / state.progress.xpGoal) * 100 : 0} label={t('xPGoalProgress')} onDark />
      </Card>
      <Card>
        <AppText variant="h4">{t('oneUsefulInsight')}</AppText>
        <AppText color="secondary">
          {l
            ? t('youPractisedSayOneSentenceFromOut', { v0: l.objective, v1: l.title })
            : t('sayOneSentenceFromThisLessonOut')}
        </AppText>
        <AppText variant="caption" color="tertiary">
          {t('dailyGoal')} {state.progress.minutesToday}/{state.learningPrefs.dailyGoalMinutes} {t('minutesToday')} </AppText>
      </Card>
      {next ? (
        <Card onPress={() => nav.replace({ name: 'LessonOverview', lessonId: next.id })}
          accessibilityLabel={t('upNext', { v0: next.title })}>
          <Badge label={t('uPNEXT')} tone="info" />
          <AppText variant="h4">{next.title}</AppText>
          <AppText color="secondary">{next.objective}</AppText>
          <AppText variant="caption" color="tertiary">{next.level} · {next.durationMinutes} {t('min0892')} {next.xpReward} XP</AppText>
        </Card>
      ) : null}
    </Page>
  );
}
