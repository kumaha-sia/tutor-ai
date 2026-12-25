// C1–C12 Home & learning (design system §8C)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, View } from 'react-native';
import { Pressable } from '../components/pressable';
import Svg, { Ellipse, Path as SvgPath } from 'react-native-svg';

const AnimatedSvgPath = Animated.createAnimatedComponent(SvgPath);
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AchievementBadge, AppText, Avatar, Badge, Banner, BarChart, Button, Card,
  Chip, CircularProgress, EmptyState, ErrorState, Field, HeroCard, IconButton,
  Confetti, Floaty, Gradient, IconTile, ListRow, LoadingList, Illustration, Page, PathConnector, PathNode, PulseHalo, RiseIn, Twinkle,
  ProgressBar, SamplePlayer, ScreenHeader, SearchField, SectionHeader,
  SegmentedControl, SkillBar, SpeechBubble, USE_NATIVE_DRIVER,
} from '../components/ui';
import { useApp, useAsync, useStrings } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { errorMessage, isConsentRequired, lessonApi } from '../data/api';
import { Course, Lesson, LessonBlock, PathNodeState, SkillKey } from '../domain/types';
import { formatDurationMinutes, lessonRoute, ScreenProps, skillLabel } from './shared';
import {
  achievementsView, catalogFilterVisibility, clampedStep, courseIconForLevel, courseLevelRangeLabel,
  greetingKeyForHour, homeDailyGoalButtonLabel, homeLevelCardLabel,
  homeOfflineView, homeWeekBadge, isWritingLesson, lastDays, lessonActiveSeconds, lessonHistoryXp,
  lessonAnswersFromServer, lessonKindHonesty, lessonLockView, lessonModeMismatch, lessonModuleGroups,
  mergeLessonAnswers, nextLevelLabel, normalizeCatalogQuery,
  levelDisplayLabel, nextLessonCourseAware, pickActiveCourse, recommendedCourseRank, restoredBannerVisible,
  trustedLessonCompletion, vocabularyDetailView,
  nextSavedWordId, weeklyGoalLabel, wordOfDayFor, writingDraftHint, writingFeedbackGate, writingPromptView,
  writingSubmitGate, writingWordCount,
} from '../domain/format';
import { clearDraft, lessonDraftKey, readDraft, readDraftSync, writeDraft } from '../data/localDrafts';
import { parseLessonAnswers } from '../domain/format';
import { useTheme } from '../theme/ThemeContext';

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
  const weekBadge = homeWeekBadge(state.progress.minutesToday, goal);
  return (
    <Page gap={14}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar initials={state.user.avatarInitials} size={52} />
        <View style={{ flex: 1 }}>
          <AppText color="secondary">{t(greetingKeyForHour(new Date().getHours()))},</AppText>
          <AppText variant="h2" numberOfLines={1}>{state.user.name.split(' ')[0]}</AppText>
        </View>
        <IconButton icon="notifications-outline" label={`Notifications, ${unread} unread`} badge={unread || undefined}
          onPress={() => nav.navigate({ name: 'Notifications' })} />
        <Gradient colors={['#FFF1E6', theme.colors.peachSoft]} direction="diagonal"
          style={{
            flexDirection: 'row', alignItems: 'center', gap: 5,
            borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9, ...theme.shadows.soft,
          }}>
          <Ionicons name="flame" size={18} color={theme.colors.coral} />
          <AppText variant="bodyMedium" color="coral" style={{ fontWeight: '800' }}>{state.progress.streakDays}</AppText>
        </Gradient>
      </View>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card style={{ flex: 1, alignItems: 'center', paddingVertical: 12, gap: 4 }}>
          <AppText variant="label" color="primary" style={{ textAlign: 'center' }}>{levelCard.eyebrow}</AppText>
          <CircularProgress value={xpPct} size={76}
            label={`${xpPct}%`}
            sublabel={`${state.progress.xp.toLocaleString()} XP`} />
          {levelCard.sub ? (
            <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>{levelCard.sub}</AppText>
          ) : null}
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
            {DEMO_MODE
              ? `${Math.max(0, state.progress.xpGoal - state.progress.xp)} XP to B2`
              : state.progress.xpGoal > 0
                ? `${Math.max(0, state.progress.xpGoal - state.progress.xp)} XP to your next goal`
                : 'XP goal set by your plan'}
          </AppText>
        </Card>
        <Card style={{ flex: 1, paddingVertical: 12, gap: 4 }}>
          <AppText variant="label" color="coral">{t('thisWeek')}</AppText>
          <BarChart height={80} showValues={false}
            data={week.map((d) => ({ label: d.day.slice(0, 2), value: d.minutes }))} />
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

      {offlineView.showSingleOfflineCard ? (
        <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
          <Illustration variant="cloud" width={190} height={140} />
          <AppText variant="h4" style={{ textAlign: 'center' }}>You are offline</AppText>
          <AppText color="secondary" style={{ textAlign: 'center' }}>
            Lessons could not load, so there is no mission to show yet.
            Your saved progress above is the last loaded — reconnect and retry.
          </AppText>
          <Button title="Retry" size="medium" onPress={() => { lessons.retry(); vocab.retry(); }} />
        </Card>
      ) : null}
      {offlineView.showMission ? (
      <HeroCard eyebrow={t('todaysMission').toUpperCase()} illustration="welcome" minHeight={148}
        title={DEMO_MODE ? 'Order your favorite coffee' : (nextLesson?.title ?? 'Start learning')}
        subtitle={DEMO_MODE ? 'Speak naturally for 2 minutes' : (nextLesson
          ? `${nextLesson.level} · ${nextLesson.durationMinutes} minutes · ${nextLesson.objective}${!DEMO_MODE && nextLesson.level !== state.user.estimatedLevel && state.user.levelSource === 'self-estimate' ? ' — foundations first; placement confirms your level' : ''}`
          : 'Pick a course to begin')}>
        <Button title={t('startMission')} variant="white" size="medium"
          onPress={() => nextLesson
            ? nav.navigate({ name: 'LessonOverview', lessonId: nextLesson.id })
            : nav.switchTab('learn')} />
      </HeroCard>
      ) : null}

      <SectionHeader title={t('quickPractice')} actionLabel={t('seeAll')}
        onAction={() => nav.switchTab('tutor')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {([
          { label: t('aiTutor'), sub: t('voicePractice'), icon: 'mic' as const, grad: [theme.colors.lavenderSoft, theme.colors.surface] as string[], go: () => nav.switchTab('tutor') },
          { label: t('wordOfDay'), sub: DEMO_MODE ? 'confident' : (wordOfDay?.word ?? t('browseWords')), icon: 'book' as const, grad: [theme.colors.peachSoft, theme.colors.surface] as string[], go: () => (wordOfDay ? nav.navigate({ name: 'VocabularyDetail', vocabularyId: wordOfDay.id }) : nav.switchTab('learn')) },
          { label: t('typedPronunciation'), sub: t('wordMatchPractice'), icon: 'stats-chart' as const, grad: [theme.colors.pinkSoft, theme.colors.surface] as string[], go: () => nav.navigate({ name: 'Pronunciation', level: state.user.estimatedLevel }) },
        ]).map((item) => (
          <Pressable key={item.label} onPress={item.go} accessibilityRole="button" accessibilityLabel={item.label}
            style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
            <Gradient colors={item.grad} direction="diagonal"
              style={{
                borderRadius: 26, padding: 13, gap: 5, minHeight: 108, overflow: 'hidden',
                borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)', ...theme.shadows.card,
              }}>
              <IconTile icon={item.icon} size={42} toneKey={item.label} />
              <AppText variant="bodyMedium" numberOfLines={1} style={{ fontWeight: '800', fontSize: 13.5 }}>{item.label}</AppText>
              <AppText variant="caption" color="secondary">{item.sub}</AppText>
            </Gradient>
          </Pressable>
        ))}
      </View>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <CircularProgress value={goalPct} label={`${state.progress.minutesToday}/${goal}`} sublabel="minutes" />
          <View style={{ flex: 1, gap: 6 }}>
            <AppText variant="h4">{t('dailyGoal')}</AppText>
            <AppText color="secondary">
              {state.progress.minutesToday >= goal
                ? 'Goal reached — great work. Extra practice still counts.'
                : `${goal - state.progress.minutesToday} more minutes to reach today's goal.`}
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
      {/* M12: recommendation is a different activity from the mission
          lesson above — a level check or saved-word review. */}
      <Card onPress={() => nav.navigate({ name: 'AssessmentCenter' })}
        accessibilityLabel="Recommended: check your level">
        <Badge label={`${state.user.estimatedLevel} · Assessment`} />
        <AppText variant="h4">Check where you stand</AppText>
        <AppText color="secondary">
          {state.savedVocabularyIds.length
            ? `Take a short assessment, or review your ${state.savedVocabularyIds.length} saved words from the catalog.`
            : 'Take a short assessment so your path matches your real level.'}
        </AppText>
      </Card>

      <SectionHeader title={t('skillsToGrow')} actionLabel={t('yourProgress')} onAction={() => nav.switchTab('progress')} />
      <Card>
        {skills.every((s) => s.score === 0) ? (
          <AppText color="secondary">
            No skill data yet — finish a lesson or assessment and your real skill scores will appear here.
          </AppText>
        ) : skills.map((s) => <SkillBar key={s.skill} label={skillLabel(s.skill)} score={s.score} />)}
      </Card>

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
                      No badges earned yet — your first one is close.
                    </AppText>
                    {view.next ? (
                      <AppText variant="caption" color="tertiary">
                        Next: {view.next.title} · {view.next.value ?? 0}/{view.next.target}
                      </AppText>
                    ) : null}
                  </View>
                );
              }
              return (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {view.earned.slice(0, 4).map((m) => (
                      <AchievementBadge key={m.id} icon={m.icon as never} label={m.title} earned />
                    ))}
                  </View>
                  {view.next ? (
                    <AppText variant="caption" color="tertiary">
                      Next: {view.next.title} · {view.next.value ?? 0}/{view.next.target}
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
  const currentLesson = nextLessonCourseAware(lessons.data ?? [], courses.data ?? [],
    state.progress.completedLessonIds,
    { inProgressLessonId: state.progress.inProgressLessonId, estimatedLevel: state.user.estimatedLevel });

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
        subtitle: done ? 'Done — tap to review'
          : lock.locked ? 'Locked — finish the previous lesson'
          : `${lesson.level} · ${lesson.durationMinutes} min · ${lesson.xpReward} XP`,
        icon: (done ? 'checkmark' : lock.locked ? 'lock-closed'
          : (skillIcons[lesson.skill] ?? 'sparkles')) as never,
        colors: [['#3B3BD6', '#7C3AED', '#9333EA'], ['#FF8A5C', '#FF4D3D', '#E93D30'],
          ['#FFF3EA', '#FFE0D1'], ['#FFF7E0', '#FFEFC4']][i % 4],
        fg: i % 4 < 2 ? '#FFFFFF' : i % 4 === 2 ? '#FF4D3D' : '#E8930C',
        size: isCurrent ? 94 : 76,
        current: isCurrent,
        labelSide: (i % 2 === 0 ? 'right' : 'left') as 'right' | 'left',
        onPress: () => {
          if (lock.locked) {
            showLocked(`Finish the previous lesson to unlock “${lesson.title}”.`);
            return;
          }
          nav.navigate({ name: 'LessonOverview', lessonId: lesson.id });
        },
      };
    });
  const demoJourney = [
    {
      title: 'A2 Done', subtitle: 'Foundations', icon: 'checkmark' as const,
      colors: ['#3B3BD6', '#7C3AED', '#9333EA'], fg: '#FFFFFF', size: 76,
      labelSide: 'right' as const,
      onPress: () => nav.navigate({ name: 'CourseDetail', courseId: 'c-everyday' }),
    },
    {
      title: 'B1', subtitle: 'Everyday Talk', icon: 'chatbubble-ellipses' as const,
      colors: ['#FF8A5C', '#FF4D3D', '#E93D30'], fg: '#FFFFFF', size: 94, current: true,
      labelSide: 'left' as const,
      onPress: () => currentLesson
        ? nav.navigate({ name: 'LessonOverview', lessonId: currentLesson.id })
        : nav.navigate({ name: 'CourseDetail', courseId: 'c-everyday' }),
    },
    {
      title: 'Work & Meetings', subtitle: 'Polite, clear, professional', icon: 'briefcase' as const,
      colors: ['#FFF3EA', '#FFE0D1'], fg: '#FF4D3D', size: 76,
      labelSide: 'right' as const,
      onPress: () => nav.navigate({ name: 'CourseDetail', courseId: 'c-work' }),
    },
    {
      title: 'Travel', subtitle: 'Airports, hotels, cities', icon: 'airplane' as const,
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
      <ScreenHeader title={t('yourPath')} subtitle={DEMO_MODE ? 'B1 → B2 · Intermediate' : `${apiCourse ? `${apiCourse.title} · ` : ''}Estimated level ${levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource)}`}
        right={(
          <Gradient colors={[theme.colors.lavenderSoft, theme.colors.pinkSoft]} direction="diagonal"
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 6,
              borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, ...theme.shadows.soft,
            }}>
            <Ionicons name="trophy" size={16} color={theme.colors.violet} />
            <AppText variant="bodyMedium" color="primary" style={{ fontWeight: '800' }}>{state.progress.milestonesEarned} milestones</AppText>
          </Gradient>
        )} />
      <RiseIn>
        <Card style={{ gap: 8, paddingVertical: 17, paddingHorizontal: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <AppText variant="h4">{DEMO_MODE ? 'Almost B2!' : 'Keep going!'}</AppText>
            <AppText variant="caption" color="secondary">{xpPct}% of your XP goal</AppText>
          </View>
          <ProgressBar value={xpPct} label="XP goal progress" height={12} />
        </Card>
      </RiseIn>
      {lockedInfo ? <Banner tone="warning" icon="lock-closed-outline" title="Why is this locked?" body={lockedInfo} /> : null}

      {!DEMO_MODE && courses.loading ? <LoadingList count={2} />
        : !DEMO_MODE && courses.error ? <ErrorState message={courses.error} onRetry={courses.retry} />
        : !DEMO_MODE && journey.length === 0 ? (
          <EmptyState icon="map-outline" title="No courses yet"
            body="Your learning path will appear here when courses are published." />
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
                  accessibilityLabel={`${node.title}${node.current ? ', you are here' : ''}`}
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
              <AppText variant="caption" style={{ fontWeight: '800' }}>Let’s keep going!</AppText>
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
              ? 'Reach B2 by finishing your B1 path — or preview the B2 material in English for Work (part of Pro).'
              : apiCourse && nextLevelLabel(apiCourse.levelFrom)
                ? `Finish ${apiCourse.title} to move on to ${nextLevelLabel(apiCourse.levelFrom)}.`
                : 'This is the highest course level — finish it and keep practising with assessments and voice.')}
            accessibilityRole="button" accessibilityLabel={DEMO_MODE ? 'B2 Fluent Conversations, locked' : 'Next level after this course'}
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
                <AppText variant="bodyMedium" style={{ fontSize: 18, fontWeight: '800' }}>{DEMO_MODE ? 'B2' : (apiCourse && nextLevelLabel(apiCourse.levelFrom) ? `Next: ${nextLevelLabel(apiCourse.levelFrom)}` : 'Finish line')}</AppText>
                <AppText variant="caption" color="secondary" style={{ fontSize: 13 }}>{DEMO_MODE ? 'Fluent Conversations' : apiCourse ? `Complete all ${journeyLessons.length} lessons in ${apiCourse.title}` : 'Complete every lesson in this course'}</AppText>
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
          accessibilityLabel={DEMO_MODE ? 'Up next: At the café roleplay' : `Up next: ${currentLesson?.title ?? 'Browse courses'}`} style={{ padding: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
            <Illustration variant="cafe" width={78} height={68} radius={18} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="h4">{DEMO_MODE ? 'At the café' : (currentLesson?.title ?? 'Browse courses')}</AppText>
              <AppText variant="caption" color="secondary">{DEMO_MODE ? '8 min · Speaking + Vocabulary' : currentLesson ? `${currentLesson.durationMinutes} min · ${skillLabel(currentLesson.skill)}` : 'Pick your next lesson'}</AppText>
              <AppText variant="caption" color="tertiary">{DEMO_MODE ? 'Order and pay like a local.' : (currentLesson?.objective ?? 'Your path continues in the catalog.')}</AppText>
            </View>
            <Gradient colors={theme.gradients.primary} direction="diagonal"
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...theme.shadows.button }}>
              <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
            </Gradient>
          </View>
        </Card>
      </View>
      </RiseIn>

      <SectionHeader title={t('allLessons')} actionLabel="Catalog"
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
              actionLabel={expanded ? 'Hide' : 'Show'}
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
                    subtitle={`${st === 'completed' ? 'Done — tap to review' : st === 'in-progress' ? 'Resume where you left off'
                      : st === 'locked' ? 'Locked — tap to see how to unlock' : 'Available now'} · ${lesson.durationMinutes} min · ${lesson.xpReward} XP`}
                    onPress={() => {
                      if (st === 'locked') {
                        showLocked(course.proOnly && !isPro
                          ? (DEMO_MODE
                            ? `${course.title} is part of Pro. Open Plans to unlock it, or continue with free courses.`
                            : `${course.title} is part of Pro. Open Plans to unlock it, or continue with free courses.`)
                          : `Finish the previous lesson in ${course.title} to unlock “${lesson.title}”.`);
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
  return (
    <Page>
      <ScreenHeader title={t('tabLearn')} subtitle={t('catalogSubtitle')} eyebrow="EXPLORE"
        right={<IconButton icon="map-outline" label="Open learning path" onPress={() => nav.navigate({ name: 'LearningPath' })} />} />
      {!query.trim() ? (
        <HeroCard variant="soft" illustration="reading" minHeight={96}
          title="Small lessons, big confidence"
          subtitle="Pick a course and Leri will guide you step by step." />
      ) : null}
      <SearchField value={query} onChangeText={setQuery} placeholder={t('searchCourses')} />
      {courses.data && filtered.length === 0 ? (
        <EmptyState compact icon="search-outline" title={t('noCoursesMatch')}
          body={`Nothing matches “${query.trim() || 'these filters'}”. Try a different search, or reset the filters to see the full catalog.`}
          actionLabel={t('resetFilters')} onAction={reset} />
      ) : null}
      {filterVis.showSkills ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label="All skills" selected={skill === 'all'} onPress={() => setSkill('all')} />
        {skillOptions.map((s) => (
          <Chip key={s} label={skillLabel(s)} selected={skill === s} onPress={() => setSkill(s)} />
        ))}
      </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['all', ...levels]).map((l) => (
          <Chip key={l} label={l === 'all' ? t('anyLevel') : l} selected={level === l} onPress={() => setLevel(l)} />
        ))}
        <Chip label={t('savedLabel')} icon="bookmark-outline" selected={savedOnly} onPress={() => setSavedOnly((v) => !v)} />
        {filterVis.showTopics ? topics.map((tp) => <Chip key={tp} label={tp} selected={topic === tp} onPress={() => setTopic(topic === tp ? 'all' : tp)} />) : null}
      </View>
      <SegmentedControl value={sort} onChange={setSort} options={[
        { value: 'recommended', label: t('sortRecommended') }, { value: 'shortest', label: t('sortShortest') }, { value: 'title', label: 'A–Z' },
      ]} />
      {lessons.error ? (
        <Banner tone="warning" icon="cloud-offline-outline" title="Lesson times unavailable"
          body={`Course durations could not load: ${lessons.error}`}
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
              accessibilityLabel={`Course ${course.title}`}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <IconTile icon={courseIconForLevel(course.levelFrom, course.icon) as never} size={54} toneKey={course.title} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="h4">{course.title}</AppText>
                  {course.outcome ? <AppText variant="caption" color="secondary">{course.outcome}</AppText> : null}
                </View>
                {course.proOnly && !isPro ? <Badge label="PRO" tone="warning" /> : null}
              </View>
              <AppText color="secondary">{course.description}</AppText>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Badge label={courseLevelRangeLabel(course.levelFrom, course.levelTo)} />
                <Badge label={`${course.lessonIds.length} ${t('lessonsLabel')}`} tone="info" />
                {lessons.error ? null : <Badge label={`${duration(course)} min`} tone="info" />}
                {done ? <Badge label={`${done}/${course.lessonIds.length} done`} tone="success" /> : null}
              </View>
              <ProgressBar value={(done / Math.max(1, course.lessonIds.length)) * 100} label={`${course.title} completion`} />
            </Card>
          );
        })}
      <Button title={state.savedVocabularyIds.length
          ? `${t('reviewSavedWords')} (${state.savedVocabularyIds.length})` : t('reviewSavedWords')}
        variant="secondary" icon="bookmark-outline"
        onPress={() => {
          const first = state.savedVocabularyIds[0];
          if (first) nav.navigate({ name: 'VocabularyDetail', vocabularyId: first });
          else actions.showToast('No saved words yet. Save words during lessons.', 'info');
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
  if (course.loading || lessons.loading) return <Page><ScreenHeader title="Course" onBack={nav.goBack} /><LoadingList /></Page>;
  if (course.error || !course.data) return <Page><ScreenHeader title="Course" onBack={nav.goBack} /><ErrorState message={course.error ?? 'Course not found.'} onRetry={course.retry} /></Page>;
  const c = course.data;
  const locked = c.proOnly && !isPro;
  const levelWords = (vocab.data ?? []).filter((v) => v.level === c.levelFrom);
  const levelAssessment = (assessmentTypes.data ?? []).find(
    (t) => t.id === `level-${c.levelFrom.toLowerCase()}`,
  );
  const next = (lessons.data ?? []).find((l) => !state.progress.completedLessonIds.includes(l.id)) ?? lessons.data?.[0];
  return (
    <Page footer={locked ? (
      <Button title="See Pro plans" onPress={() => nav.navigate({ name: 'PlanOverview' })} />
    ) : next ? (
      <Button title={state.progress.completedLessonIds.includes(next.id) ? 'Review first lesson' : 'Start next lesson'}
        onPress={() => nav.navigate({ name: 'LessonOverview', lessonId: next.id })} />
    ) : undefined}>
      <ScreenHeader title={c.title} subtitle={c.outcome || courseLevelRangeLabel(c.levelFrom, c.levelTo)} onBack={nav.goBack} />
      <HeroCard variant="compact" eyebrow={`${courseLevelRangeLabel(c.levelFrom, c.levelTo)} · ${c.lessonIds.length} LESSONS`} minHeight={136}
        illustration={c.id === 'c-travel' ? 'travel' : 'reading'}
        title={c.title} subtitle={c.description} />
      {locked ? <Banner tone="warning" icon="lock-closed-outline" title="Part of Pro"
        body="This course is included with Pro. Free courses stay fully available." /> : null}
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {c.skills.map((s) => <Badge key={s} label={skillLabel(s)} />)}
          {c.topics.map((tp) => <Badge key={tp} label={tp} tone="info" />)}
        </View>
        <AppText variant="caption" color="secondary">Before you start: {c.prerequisites}</AppText>
      </View>
      {levelAssessment ? (
        <Button title={`${c.levelFrom} assessment — ${levelAssessment.title}`} variant="secondary"
          icon="clipboard-outline"
          onPress={() => nav.navigate({ name: 'AssessmentInstructions', typeId: levelAssessment.id })} />
      ) : null}
      <Button title={`${c.levelFrom} pronunciation practice (typed)`} variant="secondary" icon="mic-outline"
        onPress={() => nav.navigate({ name: 'Pronunciation', level: c.levelFrom })} />
      <SectionHeader title="Lessons" />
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
            accessibilityLabel={`Lesson ${lesson.title}${lock.locked ? ', locked' : ''}`}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <IconTile icon={done ? 'checkmark' : locked || lock.locked ? 'lock-closed' : 'play'} size={46} toneKey={lesson.title} />
              <View style={{ flex: 1 }}>
                <AppText variant="bodyMedium">{lesson.title}</AppText>
                <AppText variant="caption" color="secondary">{lesson.objective}</AppText>
                <AppText variant="caption" color="tertiary">
                  {lock.locked
                    ? `Locked — finish “${prereq?.title ?? 'the previous lesson'}” first`
                    : `${lesson.durationMinutes} min · ${lesson.xpReward} XP · ${skillLabel(lesson.skill)}`}
                </AppText>
              </View>
              {lock.locked ? <Badge label="Locked" tone="warning" /> : null}
            </View>
          </Card>
        );
          })}
        </View>
      ))}
      {levelWords.length ? (
        <>
          <SectionHeader title={`Words at this level (${levelWords.length})`} />
          <SearchField value={wordQuery} onChangeText={setWordQuery} placeholder={`Search ${c.levelFrom} words`} />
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
            <Button title={showAllWords ? 'Show fewer words' : `Show all ${levelWords.length} words`}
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
  if (lesson.loading) return <Page><ScreenHeader title="Lesson" onBack={nav.goBack} /><LoadingList /></Page>;
  if (lesson.error || !lesson.data) return <Page><ScreenHeader title="Lesson" onBack={nav.goBack} /><ErrorState message={lesson.error ?? 'Lesson not found.'} onRetry={lesson.retry} /></Page>;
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
      <Button title="See Pro plans" onPress={() => nav.navigate({ name: 'PlanOverview' })} />
    ) : lock.locked ? (
      <Button title="Go to previous lesson"
        onPress={() => lock.prerequisiteLessonId
          ? nav.navigate({ name: 'LessonOverview', lessonId: lock.prerequisiteLessonId })
          : nav.goBack()} />
    ) : (
      <Button title={done ? 'Review lesson' : step > 0 || savedCount ? 'Resume lesson' : 'Start lesson'}
        onPress={() => nav.navigate(lessonRoute(l))} />
    )}>
      <ScreenHeader title={l.title} subtitle={`${l.level} · ${skillLabel(l.skill)} · ${l.durationMinutes} min`} onBack={nav.goBack}
        right={lock.locked || proLocked ? undefined : (
          <IconButton icon={bookmarked ? 'bookmark' : 'bookmark-outline'}
            label={bookmarked ? 'Remove bookmark' : 'Bookmark lesson'}
            onPress={() => {
              void actions.toggleBookmark(l.id)
                .then((now) => actions.showToast(now ? 'Lesson bookmarked.' : 'Bookmark removed.'))
                .catch(() => undefined);
            }} />
        )} />
      <HeroCard variant="compact" gradient="sunset" minHeight={132}
        illustration={l.skill === 'reading' || l.skill === 'writing' ? 'reading' : l.skill === 'listening' ? 'cloud' : 'welcome'}
        bubble={`${l.xpReward} XP`}
        title={l.objective}
        subtitle={`${l.xpReward} XP on first completion · ${l.durationMinutes} minutes`}>
        {done ? <Badge label="Completed" tone="success" /> : lock.locked ? <Badge label="Locked" tone="warning" /> : step > 0 || savedCount ? <Badge label={`In progress · step ${clampedStep(step, l.blocks.length) + 1}${savedCount ? ` · ${savedCount} answered` : ''}`} tone="white" /> : <Badge label="Ready when you are" tone="white" />}
      </HeroCard>
      {(() => { const h = lessonKindHonesty(l); return h && !lock.locked ? (
        <Banner tone="info" icon="information-circle-outline" title={h.title} body={h.body} />
      ) : null; })()}
      {lock.locked && !proLocked ? (
        <Banner tone="warning" icon="lock-closed-outline" title="This lesson is locked"
          body="Finish the previous lesson in this course first — then this one opens automatically." />
      ) : null}
      {proLocked ? (
        <Banner tone="warning" icon="lock-closed-outline" title="Part of Pro"
          body="This lesson is included with Pro. Free lessons stay fully available." />
      ) : null}
      {lock.locked ? null : <SectionHeader title="In this lesson" />}
      {lock.locked ? null : (
      <Card>
        {l.blocks.map((block, i) => (
          <ListRow key={block.id}
            icon={done || blockAnswered(block.id) || (i < step && block.kind !== 'question')
              ? 'checkmark-circle-outline' : 'ellipse-outline'}
            title={block.title}
            subtitle={block.kind === 'question'
              ? (done || blockAnswered(block.id) ? 'Check your understanding · answered' : 'Check your understanding · not answered yet')
              : block.kind === 'explanation' ? 'Learn the idea'
              : block.kind === 'dialogue' ? 'Listen and read'
              : block.kind === 'vocabulary' ? 'New words'
              : block.kind === 'writing' ? 'Draft, feedback, revise in the editor'
              : block.kind === 'speaking' ? 'Say it out loud'
              : skillLabel(block.kind as SkillKey)} />
        ))}
      </Card>
      )}
      {lock.locked && l.vocabularyIds.length ? (
        <AppText variant="caption" color="tertiary">
          Vocabulary preview unlocks with the lesson.
        </AppText>
      ) : !lock.locked && (l.vocabularyIds.length || l.kind === 'vocabulary') ? (
        <>
          <SectionHeader title={l.vocabularyIds.length ? 'Vocabulary preview' : `Words at ${l.level}`} />
          {(l.vocabularyIds.length
            ? (vocab.data ?? []).filter((v) => l.vocabularyIds.includes(v.id))
            : (vocab.data ?? []).filter((v) => v.level === l.level).slice(0, 5)).map((v) => (
        <Card key={v.id} onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: v.id })}
          accessibilityLabel={`Word ${v.word}`}>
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
          title={selected === q.correctIndex ? 'Great work.' : 'Almost — here is why.'} body={q.explanation ?? ''} />
      ) : selected !== null ? (
        <Banner tone="info" title="Answer recorded"
          body="Feedback for this question arrives when you finish the lesson — scoring happens on the server. You can change your answer until then." />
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
    if (text.trim().split(/\s+/).length < 4) { actions.showToast('Write a fuller sentence first (4+ words).', 'error'); return; }
    setLoading(true);
    try {
      const scenario = DEMO_MODE
        ? await repository.getScenario('s-free-day')
        : await repository.listScenarios().then((list) => {
            if (!list.length) throw new Error('No tutor scenario is available yet.');
            // M15: nearest level to this lesson, not list[0] blindly.
            const order = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
            const target = order.indexOf(lesson.level);
            return [...list].sort((a, b) =>
              Math.abs(order.indexOf(a.level) - target) - Math.abs(order.indexOf(b.level) - target))[0];
          });
      const reply = await repository.tutorReply(text, scenario, state.learningPrefs.correctionStyle);
      setFeedback([reply.text, reply.correction ? `Try: “${reply.correction}”` : '', reply.explanation ?? ''].filter(Boolean).join('\n'));
      actions.bumpSkill('speaking', 1);
    } catch (e) {
      if (isConsentRequired(e)) {
        setFeedback('AI processing consent is needed first. Turn it on in Profile → Privacy and data, then try again — your text is sent to the AI provider for feedback.');
      } else {
        setFeedback(errorMessage(e, 'Feedback unavailable.'));
      }
    } finally { setLoading(false); }
  };
  return (
    <Card>
      <AppText variant="h4">{block.title}</AppText>
      <AppText color="secondary">{block.body}</AppText>
      <Banner tone="info" title="Speaking practice (typed)"
        body="Type what you would say and Leri replies with corrections. Feedback uses your daily text-tutor messages. For spoken practice, use a live voice session in AI Tutor." />
      <Field label="Your spoken response (typed)" value={text} onChangeText={setText} multiline
        placeholder="Type your sentences here…" />
      <Button title="Get feedback" loading={loading} disabled={!text.trim()} onPress={submit} />
      {feedback ? <Banner tone="success" icon="chatbubble-ellipses-outline" title="Tutor feedback" body={feedback} /> : null}
      <AppText variant="caption" color="tertiary">Lesson: {lesson.title}</AppText>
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
  if (lesson.loading) return <Page><ScreenHeader title="Lesson" onBack={nav.goBack} /><LoadingList /></Page>;
  if (lesson.error || !lesson.data) return <Page><ScreenHeader title="Lesson" onBack={nav.goBack} /><ErrorState message={lesson.error ?? 'Lesson not found.'} onRetry={lesson.retry} /></Page>;
  const l = lesson.data;
  const blocks = l.blocks ?? [];
  // QA32 R1: kind-framed players only open their own kind, like
  // the writing guard — a grammar/listening/reading deep link to
  // an MCQ speaking lesson must not render mis-framed.
  if (lessonModeMismatch(mode, l.kind)) {
    return (
      <Page footer={(
        <Button title="Open this lesson instead"
          onPress={() => nav.replace({ name: 'LessonOverview', lessonId: l.id })} />
      )}>
        <ScreenHeader title={mode.charAt(0).toUpperCase() + mode.slice(1)} onBack={nav.goBack} />
        <EmptyState icon="book-outline" illustration="reading"
          title={`This lesson has no ${mode} player`}
          body={`“${l.title}” is a ${skillLabel(l.skill).toLowerCase()} lesson. ${mode.charAt(0).toUpperCase() + mode.slice(1)} practice opens from a ${mode} lesson.`} />
      </Page>
    );
  }
  const playerLock = lessonLockView(l, state.progress.completedLessonIds);
  if (playerLock.locked || blocks.length === 0) {
    return (
      <Page footer={(
        <Button title="Back to lesson overview"
          onPress={() => nav.replace({ name: 'LessonOverview', lessonId: l.id })} />
      )}>
        <ScreenHeader title={l.title} onBack={nav.goBack} />
        <Banner tone="warning" icon="lock-closed-outline" title="This lesson is locked"
          body="Finish the previous lesson in this course first — then this one opens automatically. Nothing was changed." />
        <EmptyState icon="lock-closed-outline" title="Not available yet"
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
      actions.showToast('Answer every question first — unanswered questions score zero.', 'error');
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
      actions.showToast(`Lesson not completed: ${errorMessage(e)} Your progress is kept — try again.`, 'error');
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
        `Previous answers could not be cleared on the server: ${errorMessage(e)}`,
      ));
    }
    goStep(0);
  };
  const vocabItem = block.vocabularyId ? (vocab.data ?? []).find((v) => v.id === block.vocabularyId) : undefined;
  const questionUnanswered = block.kind === 'question' && !!block.question && !answered[block.id];
  return (
    <Page footer={(
      <View style={{ gap: 8 }}>
        {questionUnanswered ? (
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
            Answer this question to continue — skipped questions are never marked done.
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Previous" variant="secondary" disabled={safeStep === 0} onPress={() => goStep(safeStep - 1)} style={{ flex: 1 }} />
          {failedResult
            // Audit 26 K2 (UI side): after a failed submit the footer must
            // not offer Finish again with the same answers — the only
            // forward action is a fresh attempt.
            ? <Button title="Try the lesson again" onPress={tryAgain} style={{ flex: 2 }} />
            : isLast
              ? <Button title="Finish lesson" loading={finishing} disabled={questionUnanswered} onPress={() => void finish()} style={{ flex: 2 }} />
              : <Button title="Next" disabled={questionUnanswered} onPress={() => goStep(safeStep + 1)} style={{ flex: 2 }} />}
        </View>
      </View>
    )}>
      <ScreenHeader title={l.title} subtitle={`Step ${safeStep + 1} of ${blocks.length} · ${l.objective}`} onBack={nav.goBack}
        right={(
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <IconButton icon={bookmarked ? 'bookmark' : 'bookmark-outline'} label="Bookmark lesson"
              onPress={() => { void actions.toggleBookmark(l.id).catch(() => undefined); }} />
            <IconButton icon="flag-outline" label="Report content"
              onPress={() => {
                void actions.reportContent(l.id).then((ok) => { if (ok) setReported(true); });
              }} />
          </View>
        )} />
      <ProgressBar value={((safeStep + 1) / blocks.length) * 100} label="Lesson progress" />
      <HeroCard variant="soft" illustration={mode === 'reading' ? 'reading' : mode === 'listening' ? 'cloud' : mode === 'grammar' ? 'welcome' : 'coffee'}
        title={block?.kind === 'question' ? l.objective : (block?.title ?? l.title)}
        subtitle={safeStep === 0 ? 'Let’s start gently — one step at a time.' : isLast ? 'Last step. Finish strong!' : `Step ${safeStep + 1} of ${blocks.length}`}
        minHeight={92} />
      {(() => { const h = lessonKindHonesty(l); return h ? (
        <Banner tone="info" icon="information-circle-outline" title={h.title} body={h.body} />
      ) : null; })()}
      {reported ? <Banner tone="info" title="Thanks for reporting" body="This lesson was flagged for content review." /> : null}
      {answersRestored && restoredAt && Object.keys(answered).length
        && restoredBannerVisible({ shownStep: restoredAt.step, currentStep: step, shownAt: restoredAt.at, now: Date.now() }) ? (
        <Banner tone="info" icon="refresh-outline" title="Answers restored"
          body={`${Object.keys(answered).length} saved answer${Object.keys(answered).length === 1 ? '' : 's'} from before — pick up where you left off.`}
          onDismiss={() => setAnswersRestored(false)} />
      ) : null}
      {answerSaveError ? (
        <Banner tone="warning" icon="cloud-offline-outline" title="Saving problem"
          body={answerSaveError} onDismiss={() => setAnswerSaveError(null)} />
      ) : null}
      {failedResult ? (
        <Card>
          <AppText variant="h4">Not passed yet{failedResult.scorePercent !== undefined ? ` — ${failedResult.scorePercent}%` : ''}</AppText>
          <AppText color="secondary">
            You need 70% to complete this lesson. Nothing was marked complete and no XP was awarded.
            Review the explanations, then try again.
          </AppText>
          {(failedResult.answers ?? []).map((a) => {
            const q = questionBlocks.find((b) => b.question?.id === a.questionId)?.question;
            if (!q) return null;
            return (
              <View key={a.questionId} style={{ gap: 2 }}>
                <AppText variant="bodyMedium">{a.correct ? '✓' : '✕'} {q.prompt}</AppText>
                {a.correctIndex !== undefined ? (
                  <AppText variant="caption" color="secondary">Correct answer: {q.options[a.correctIndex]}</AppText>
                ) : null}
                {a.explanation ? <AppText variant="caption" color="secondary">{a.explanation}</AppText> : null}
              </View>
            );
          })}
          <Button title="Try the lesson again" onPress={tryAgain} />
        </Card>
      ) : null}

      {mode === 'listening' && l.transcript ? (
        <SamplePlayer title="Listening sample" durationSeconds={45} transcript={l.transcript}
          showTranscript={state.accessibility.captions} />
      ) : null}
      {mode === 'reading' && l.article ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AppText variant="h4">Article</AppText>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Chip label="A−" onPress={() => setTextSize((s) => Math.max(13, s - 1))} />
              <Chip label="A+" onPress={() => setTextSize((s) => Math.min(22, s + 1))} />
            </View>
          </View>
          <AppText style={{ fontSize: textSize, lineHeight: textSize * 1.55 }}>{l.article}</AppText>
          <AppText variant="caption" color="secondary">Text size A− / A+ · tap a word below for its meaning.</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(vocab.data ?? []).filter((v) => l.vocabularyIds.includes(v.id)).map((v) => (
              <Chip key={v.id} label={v.word} onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: v.id })} />
            ))}
          </View>
        </Card>
      ) : null}
      {mode === 'grammar' ? (
        <Banner tone="info" icon="construct-outline" title="Grammar focus"
          body="Answer each question — explanations for every answer arrive when you finish the lesson." />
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
                  `Answer not saved to the server yet: ${errorMessage(e)} It is kept on this device and sent when you finish.`,
                ));
            }
          }} />
      ) : block.kind === 'speaking' ? (
        <SpeakingBlock key={block.id} block={block} lesson={l} />
      ) : block.kind === 'vocabulary' && vocabItem ? (
        <Card onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: vocabItem.id })}
          accessibilityLabel={`Word ${vocabItem.word}`}>
          <AppText variant="h3">{vocabItem.word}</AppText>
          <AppText color="secondary">{vocabItem.partOfSpeech ? `${vocabItem.partOfSpeech} · ${vocabItem.phonetic}` : vocabItem.phonetic}</AppText>
          <AppText>{vocabItem.definition}</AppText>
          <AppText color="secondary">“{vocabItem.example}”</AppText>
          <AppText variant="caption" color="primary">Tap for full detail and saving</AppText>
        </Card>
      ) : block.kind === 'audio' || block.kind === 'video' ? (
        <View style={{ gap: 12 }}>
          <Card>
            <AppText variant="h4">{block.title}</AppText>
            <AppText color="secondary">{block.body}</AppText>
          </Card>
          {l.transcript ? (
            <SamplePlayer title={block.title} durationSeconds={45} transcript={l.transcript}
              showTranscript={state.accessibility.captions} />
          ) : null}
        </View>
      ) : block.kind === 'writing' ? (
        <Card>
          <AppText variant="h4">{block.title}</AppText>
          <AppText color="secondary">{block.body}</AppText>
          <Button title="Open writing editor" onPress={() => nav.navigate({ name: 'WritingLesson', lessonId: l.id })} />
        </Card>
      ) : (
        <Card>
          <AppText variant="h4">{block.title}</AppText>
          <AppText variant="bodyLarge">{block.body}</AppText>
          {block.detail ? <Banner tone="warning" icon="bulb-outline" title="Watch out" body={block.detail} /> : null}
        </Card>
      )}
      {Object.keys(answered).length ? (
        <AppText variant="caption" color="secondary">
          {DEMO_MODE
            ? `Questions answered: ${Object.values(answered).filter((a) => a.correct).length} correct of ${Object.keys(answered).length}.`
            : `Questions answered: ${Object.keys(answered).length}.`}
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

  if (item.loading) return <Page><ScreenHeader title="Vocabulary" onBack={nav.goBack} /><LoadingList count={2} /></Page>;
  if (item.error || !item.data) return <Page><ScreenHeader title="Vocabulary" onBack={nav.goBack} /><ErrorState message={item.error ?? 'Word not found.'} onRetry={item.retry} /></Page>;
  const v = item.data;
  const saved = state.savedVocabularyIds.includes(v.id);
  const related = (all.data ?? []).filter((w) => v.related.includes(w.word));
  const saySentence = v.example;
  const view = vocabularyDetailView(v);
  return (
    <Page footer={(
      <Button title={saved ? 'Saved — tap to remove' : 'Save word'} icon={saved ? 'bookmark' : 'bookmark-outline'}
        variant={saved ? 'secondary' : 'primary'} loading={savePending}
        onPress={() => {
          // PF11: toast only after the server confirms; a failed
          // save must not announce success first.
          setSavePending(true);
          actions.toggleSavedVocabulary(v.id)
            .then((nowSaved) => actions.showToast(nowSaved ? `“${v.word}” saved for review.` : 'Removed from saved words.'))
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
            <AppText variant="caption" color="primary" style={{ fontWeight: '800' }}>{saved ? 'Saved for review' : `${v.level} word`}</AppText>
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
        <AppText variant="h3">Now say it</AppText>
        <Ionicons name="sparkles" size={19} color={theme.colors.violet} />
      </View>
      <Card>
        <AppText variant="bodyLarge">
          <AppText variant="bodyLarge" color="primary">“ </AppText>{saySentence}
          <AppText variant="bodyLarge" color="primary"> ”</AppText>
        </AppText>
        <AppText variant="caption" color="secondary">
          {v.phonetic} — no audio model for words yet, so read it aloud and check yourself in Pronunciation.
        </AppText>
        <Button title="Practise saying it" icon="mic" size="medium"
          onPress={() => nav.navigate({
            name: 'Pronunciation', phrase: saySentence,
            focus: `Stress “${v.word}” clearly in the sentence.`,
          })} />
      </Card>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={104} height={78} radius={20} />
        <SpeechBubble text={`Say “${v.word}” out loud once — Leri believes in you.`} />
      </View>

      {view.showGuessCard ? (
      <Card>
        <AppText variant="h4">Bahasa Indonesia</AppText>
        {showTranslation ? (
          <>
            <AppText variant="bodyLarge">{v.word} = {v.translationId}</AppText>
            <Button title="Hide Indonesian translation" variant="tertiary" size="small" onPress={() => setShowTranslation(false)} />
          </>
        ) : (
          <>
            <AppText color="secondary">Try to guess the meaning first, then check.</AppText>
            <Button title="Show Indonesian translation" variant="tertiary" size="small" onPress={() => setShowTranslation(true)} />
          </>
        )}
      </Card>
      ) : null}
      {view.showRelated ? <SectionHeader title="Related words" /> : null}
      {!view.showRelated ? null : related.length ? related.map((w) => (
        <Card key={w.id} onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: w.id })}
          accessibilityLabel={`Related word ${w.word}`}>
          <AppText variant="bodyMedium">{w.word}</AppText>
          <AppText variant="caption" color="secondary">{w.definition}</AppText>
        </Card>
      )) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {v.related.map((w) => <Chip key={w} label={w} />)}
        </View>
      )}
      <Card>
        <AppText variant="h4">Your saved words ({state.savedVocabularyIds.length})</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(all.data ?? []).filter((w) => state.savedVocabularyIds.includes(w.id)).map((w) => (
            <Chip key={w.id} label={w.word} selected={w.id === v.id}
              onPress={() => nav.navigate({ name: 'VocabularyDetail', vocabularyId: w.id })} />
          ))}
          {state.savedVocabularyIds.length === 0
            ? <AppText color="secondary">Save useful words during lessons to build your list.</AppText> : null}
        </View>
        {state.savedVocabularyIds.length > 1 ? (
          <Button title="Review next saved word" variant="secondary" size="medium" icon="arrow-forward"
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
  const [feedback, setFeedback] = useState<{ summary: string; strengths: string[]; suggestions: string[]; wordCount?: number } | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(DEMO_MODE);
  const [consentNeeded, setConsentNeeded] = useState(false);
  // PF10: feedback/error belong to one lesson; never carry them into
  // another writing lesson opened in the same mount.
  useEffect(() => {
    setFeedback(null); setOriginal(null); setError(null);
    setConsentNeeded(false); setDraftLoaded(DEMO_MODE);
  }, [lessonId]);
  const lessonIsWriting = lesson.data ? isWritingLesson(lesson.data) : null;
  useEffect(() => {
    if (DEMO_MODE || lessonIsWriting !== true) return;
    let alive = true;
    actions.loadWritingDraft(lessonId)
      .catch((e) => { if (alive) setError(`Draft could not be loaded: ${errorMessage(e)}`); })
      .finally(() => { if (alive) setDraftLoaded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, lessonIsWriting]);
  if (lesson.loading) return <Page><ScreenHeader title="Writing" onBack={nav.goBack} /><LoadingList /></Page>;
  if (lesson.error || !lesson.data) return <Page><ScreenHeader title="Writing" onBack={nav.goBack} /><ErrorState message={lesson.error ?? 'Lesson not found.'} onRetry={lesson.retry} /></Page>;
  const l = lesson.data;
  if (!isWritingLesson(l)) {
    return (
      <Page footer={(
        <Button title="Open this lesson instead"
          onPress={() => nav.replace({ name: 'LessonOverview', lessonId: l.id })} />
      )}>
        <ScreenHeader title="Writing" onBack={nav.goBack} />
        <EmptyState icon="create-outline" illustration="reading"
          title="This lesson has no writing editor"
          body={`“${l.title}” is a ${skillLabel(l.skill).toLowerCase()} lesson. Writing practice opens from a writing lesson.`} />
      </Page>
    );
  }
  const draft = state.writingDrafts[l.id] ?? '';
  const words = writingWordCount(draft);
  const draftStatus = state.writingDraftStatus[l.id];
  const prompt = writingPromptView(l);
  const startedAtRef = useRef(Date.now());
  const [checkAnswers, setCheckAnswers] = useState<Record<string, number>>({});
  const checkBlocks = (l.blocks ?? []).filter((b) => b.kind === 'question' && b.question);
  const requestFeedback = async () => {
    if (loading || submitting) return;
    const gate = writingFeedbackGate(words);
    if (gate) { setError(gate); return; }
    setError(null); setConsentNeeded(false); setLoading(true); setOriginal(draft);
    try {
      const result = await repository.writingFeedback(draft, prompt, l.id);
      setFeedback(result);
      actions.showToast('Feedback ready — scroll down to read it.');
    } catch (e) {
      if (isConsentRequired(e)) {
        setConsentNeeded(true);
        setError('AI processing consent is needed first — your writing is sent to the AI provider to generate feedback. Agree below, or turn it on in Profile → Privacy and data. Your draft is kept.');
      } else {
        setError(`${errorMessage(e, 'Feedback unavailable.')} Your draft is kept.`);
      }
    } finally { setLoading(false); }
  };
  const agreeAndRetry = async () => {
    try {
      await actions.setAiProcessingConsent(true);
      setConsentNeeded(false);
      await requestFeedback();
    } catch (e) {
      setError(`Consent could not be saved: ${errorMessage(e)} Your draft is kept.`);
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
        setError('The server did not mark this lesson complete yet. Keep writing and submit again — your draft is kept.');
        return;
      }
      nav.replace({
        name: 'LessonComplete', lessonId: l.id,
        xpEarned: result.xpEarned, scorePercent: result.scorePercent,
      });
    } catch (e) {
      setError(`Writing not submitted: ${errorMessage(e)} Your draft is kept — try again.`);
    } finally { setSubmitting(false); }
  };
  return (
    <Page footer={(
      <View style={{ gap: 7 }}>
        {words < 10 ? (
          <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
            Write at least 10 words to submit ({words}/10).
          </AppText>
        ) : null}
        <Button title={words < 10 ? `Submit writing (${words}/10 words)` : 'Submit writing'}
          loading={submitting} disabled={loading || !draftLoaded} onPress={() => void submit()} />
        <Button title="Get feedback first" variant="tertiary" size="medium" loading={loading}
          disabled={submitting || !draftLoaded} onPress={() => void requestFeedback()} />
      </View>
    )}>
      <ScreenHeader title={l.title} subtitle="Draft, feedback, revise — your original stays yours." onBack={nav.goBack} />
      {/* QA32 DS2: no hero above the editor — the writing surface
          itself is the screen; prompt stays compact so the editor
          is tall and visible without scrolling. */}
      <Card tone="soft" style={{ paddingVertical: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconTile icon="create-outline" size={38} toneKey="prompt" />
          <View style={{ flex: 1 }}>
            <AppText variant="h4">Your prompt</AppText>
            <AppText color="secondary">{prompt}</AppText>
          </View>
        </View>
      </Card>
      {error ? <Banner tone="danger" icon="alert-circle-outline" title="Writing check" body={error} /> : null}
      {consentNeeded ? (
        <Button title="I agree — turn on AI processing" variant="secondary" size="medium"
          loading={loading} onPress={() => void agreeAndRetry()} />
      ) : null}
      <Field label="Your writing" value={draft} multiline editable={draftLoaded}
        style={{ minHeight: 260, fontSize: 16, lineHeight: 24 }}
        onChangeText={(text) => {
          actions.setWritingDraft(l.id, text);
          if (error && !writingFeedbackGate(writingWordCount(text))) setError(null);
        }}
        placeholder="Write here — your draft autosaves."
        hint={writingDraftHint(draftStatus, words, draftLoaded)} />
      {draftStatus === 'error' ? (
        <Button title="Retry save" variant="secondary" size="medium"
          onPress={() => { void actions.saveWritingDraftNow(l.id).catch(() => undefined); }} />
      ) : null}
      {checkBlocks.length ? (
        <Card>
          <AppText variant="h4">Check your understanding</AppText>
          <AppText color="secondary">
            Quick practice questions from this lesson. They are not scored and do not block submitting your writing.
          </AppText>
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
                  Practice only — this check is not scored and does not block your writing.
                </AppText>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}
      {feedback ? (
        <Card>
          <AppText variant="h4">Feedback{feedback.wordCount ? ` · ${feedback.wordCount} words` : ''}</AppText>
          <AppText>{feedback.summary}</AppText>
          <AppText variant="bodyMedium" color="success">Strengths</AppText>
          {feedback.strengths.map((s, i) => <AppText key={`st-${i}`} color="secondary">• {s}</AppText>)}
          <AppText variant="bodyMedium" color="warning">Suggestions</AppText>
          {feedback.suggestions.length
            ? feedback.suggestions.map((s, i) => <AppText key={`sg-${i}`} color="secondary">• {s}</AppText>)
            : <AppText color="secondary">No changes needed.</AppText>}
          {original && original !== draft ? (
            <>
              <AppText variant="bodyMedium">Your original (unchanged)</AppText>
              <AppText color="secondary">{original}</AppText>
            </>
          ) : null}
          <AppText variant="caption" color="tertiary">Suggestions never overwrite your text. Revise above, then submit.</AppText>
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
          <Button title="Open this lesson" onPress={() => nav.replace({ name: 'LessonOverview', lessonId })} />
          <Button title="Back to Home" variant="secondary" onPress={() => nav.resetToTab('home')} />
        </View>
      )}>
        <ScreenHeader title="Lesson" onBack={nav.goBack} />
        <EmptyState icon="alert-circle-outline" title="No completion recorded"
          body="This lesson has no recorded completion on your account, so there is no XP to show. Finish the lesson and your real result will appear here." />
      </Page>
    );
  }
  const shownXp = trusted.xpEarned;
  const shownScore = trusted.scorePercent;
  return (
    <Page footer={(
      <View style={{ gap: 7 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Back to Home" variant="secondary" onPress={() => nav.resetToTab('home')} style={{ flex: 1 }} />
          {next ? <Button title="Next lesson" onPress={() => nav.replace({ name: 'LessonOverview', lessonId: next.id })} style={{ flex: 1.3 }} /> : null}
        </View>
        <Button title="Practise speaking" variant="tertiary" size="small" onPress={() => nav.resetToTab('tutor')} />
      </View>
    )}>
      {trusted.trusted ? <Confetti /> : null}
      <HeroCard variant="compact" illustration="celebrate"
        bubble={lesson.loading ? 'Checking…' : `+${shownXp} XP`} minHeight={140}
        title="Brilliant work!"
        subtitle={`${l ? `You worked on: ${l.objective}` : 'Great work.'}${shownScore !== undefined ? ` Score: ${shownScore}%.` : ''}`} />
      <Card tone="deep">
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          <View style={{ alignItems: 'center' }}>
            <AppText variant="metric" color="#FFFFFF">+{shownXp}</AppText>
            <AppText variant="caption" color="#D8CCFF">XP EARNED</AppText>
          </View>
          <View style={{ alignItems: 'center' }}>
            <AppText variant="metric" color="#FFFFFF">{state.progress.xp}</AppText>
            <AppText variant="caption" color="#D8CCFF">TOTAL XP</AppText>
          </View>
          <View style={{ alignItems: 'center' }}>
            <AppText variant="metric" color="#FFFFFF">{state.progress.streakDays}</AppText>
            <AppText variant="caption" color="#D8CCFF">DAY STREAK</AppText>
          </View>
        </View>
        <ProgressBar value={state.progress.xpGoal > 0 ? (state.progress.xp / state.progress.xpGoal) * 100 : 0} label="XP goal progress" onDark />
      </Card>
      <Card>
        <AppText variant="h4">One useful insight</AppText>
        <AppText color="secondary">
          {l
            ? `You practised: ${l.objective} Say one sentence from “${l.title}” out loud now to lock it in.`
            : 'Say one sentence from this lesson out loud now to lock it in.'}
        </AppText>
        <AppText variant="caption" color="tertiary">
          Daily goal: {state.progress.minutesToday}/{state.learningPrefs.dailyGoalMinutes} minutes today.
        </AppText>
      </Card>
      {next ? (
        <Card onPress={() => nav.replace({ name: 'LessonOverview', lessonId: next.id })}
          accessibilityLabel={`Up next: ${next.title}`}>
          <Badge label="UP NEXT" tone="info" />
          <AppText variant="h4">{next.title}</AppText>
          <AppText color="secondary">{next.objective}</AppText>
          <AppText variant="caption" color="tertiary">{next.level} · {next.durationMinutes} min · {next.xpReward} XP</AppText>
        </Card>
      ) : null}
    </Page>
  );
}
