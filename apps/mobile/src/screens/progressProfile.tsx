// G1–G13 Progress & profile (design system §8G)
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Pressable } from '../components/pressable';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  AchievementBadge, AppText, AreaChart, Avatar, Badge, Banner, BarChart, Button, Card,
  Chip, ChoiceRow, CircularProgress, Dialog, Divider, EmptyState, ErrorState,
  Field, Gradient, HeroCard, IconButton, IconTile, ListRow, LoadingList,
  Illustration, Page, ProgressBar, RadarChart, ScreenHeader, SectionHeader, SegmentedControl,
  SkillBar, StatCard, SwitchRow,
} from '../components/ui';
import { useApp, useAsync, useStrings } from '../state/AppContext';
import { DEMO_MODE, repository } from '../data/index';
import { DataExportResult, errorMessage, fieldErrors, legalApi, userApi } from '../data/api';
import { Platform, Share } from 'react-native';
import { formatNumber, t, tPhrase } from '../i18n/strings';
import { pushCopyKey } from '../data/pushCore';

const formatWhen = (value: string) => formatDateTime(value) || value;
import { useTheme } from '../theme/ThemeContext';
import { emailError, formatDate, formatDateTime, formatDurationMinutes, formatTime, lessonRoute, ScreenProps, skillLabel } from './shared';
import { DueReviewsCard, MasteryList } from './adaptive';
import { masteryFor } from '../domain/adaptive';
import { appearancePreview, avatarInitials, dayShortLabel, capProfileNameInput, deleteAccountErrorCopy, exportContentsLabel, formatBytes, goalCountLabel, inboxLabel, isDraftLegalVersion, isTrialSubscription, levelDisplayLabel, plural, premiumTrialUntilLabel, PROFILE_NAME_MAX, profileFieldErrors, profileNameError, REMINDER_TIMES, streakFreezeView, SUPPORT_MESSAGE_MAX, SUPPORT_SENT_BODY_API, SUPPORT_SENT_BODY_DEMO, supportMessageError } from '../domain/format';

/* ---------------- G1 Progress overview ---------------- */
export function ProgressOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const milestones = useAsync(() => repository.listMyMilestones(), []);
  const t = useStrings();
  const { theme } = useTheme();
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('week');
  const bars = period === 'week'
    ? state.progress.weeklyMinutes.map((d) => ({ label: dayShortLabel(d.day), minutes: d.minutes }))
    : period === 'month'
      ? state.progress.monthlyMinutes.map((w) => ({ label: tPhrase(w.week), minutes: w.minutes }))
      : DEMO_MODE
        ? [
            { label: t('sep'), minutes: 210 }, { label: t('oct'), minutes: 260 },
            { label: t('nov'), minutes: 320 }, { label: t('dec'), minutes: 279 },
          ]
        // API mode has no all-time series; the segment is hidden there
        // instead of relabelling monthly data as all-time.
        : state.progress.monthlyMinutes.map((w) => ({ label: tPhrase(w.week), minutes: w.minutes }));
  const totalMinutes = bars.reduce((sum, b) => sum + b.minutes, 0);
  const skill = (key: string) => state.progress.skills.find((x) => x.skill === key)?.score ?? 0;
  // Doc 54: mastery (null = no evidence) from the adaptive engine.
  const adaptive = DEMO_MODE ? null : state.adaptive;
  const masteryValue = (key: string) => adaptive ? masteryFor(adaptive.mastery, key)?.mastery ?? null : null;
  const speaking = state.progress.speakingMinutes;
  return (
    <Page gap={14}>
      <ScreenHeader title={t('yourProgress')} subtitle={t('visibleGrowthHonestlyLabelled')}
        right={<IconButton icon="calendar-outline" label={t('learningHistory')} onPress={() => nav.navigate({ name: 'LearningHistory' })} />} />

      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color="secondary">{t('speakingTime')}</AppText>
            <AppText variant="metric">{Math.floor(speaking / 60)}h {speaking % 60}m</AppText>
          </View>
          <View style={{
            backgroundColor: theme.colors.mintSoft, borderRadius: 999,
            paddingHorizontal: 12, paddingVertical: 6,
          }}>
            <AppText variant="caption" color="success" style={{ fontWeight: '800' }}>
              {state.progress.speakingGrowthPercent > 0
                ? t('vsLastWeek', { v0: state.progress.speakingGrowthPercent })
                : state.progress.speakingGrowthPercent < 0
                  ? t('vsLastWeek23B9', { v0: state.progress.speakingGrowthPercent })
                  : t('noGrowthMeasuredYet')}
            </AppText>
          </View>
        </View>
        {state.progress.weeklySpeakingMinutes.some((d) => d.minutes > 0) ? (
          <AreaChart height={74}
            data={state.progress.weeklySpeakingMinutes.map((d) => ({ label: dayShortLabel(d.day), value: d.minutes }))} />
        ) : (
          <AppText variant="caption" color="tertiary" style={{ paddingVertical: 10 }}>
            {t('noSpeakingMinutesThisWeekYetYour')} </AppText>
        )}
        <AppText variant="caption" color="tertiary">
          Level {levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource)} {t('notCertification')} {formatNumber(state.progress.xp)} {t('xPB91F')} {state.progress.streakDays}{t('dayStreak')} {state.progress.completedLessonIds.length} {t('lessonsDone')} </AppText>
      </Card>

      <Card style={{ alignItems: 'center', paddingVertical: 14, gap: 4 }}>
        <AppText variant="h4" style={{ alignSelf: 'flex-start' }}>{t('skillRadar')}</AppText>
        <RadarChart size={228} data={[
          { label: t('speaking'), value: skill('speaking') },
          { label: t('listening'), value: skill('listening') },
          { label: t('reading'), value: skill('reading') },
          { label: t('writing'), value: skill('writing') },
          { label: t('vocabulary'), value: skill('vocabulary') },
          { label: t('grammar'), value: skill('grammar') },
          { label: t('pronunciation'), value: skill('pronunciation') },
        ]} />
        {['speaking', 'listening', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'].every((k) => skill(k) === 0) ? (
          <AppText variant="caption" color="tertiary" style={{ textAlign: 'center' }}>
            {t('noScoredPracticeYetTheRadarFills')} </AppText>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, justifyContent: 'center' }}>
            {(['speaking', 'listening', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'] as const).map((k) => (
              <Badge key={k} tone="info"
                label={adaptive
                  ? `${skillLabel(k)} ${masteryValue(k) === null ? '—' : masteryValue(k)}`
                  : `${skillLabel(k)} ${skill(k)}`} />
            ))}
          </View>
        )}
      </Card>
      <SectionHeader title={t('achievements')} actionLabel={t('viewAll')}
        onAction={() => nav.navigate({ name: 'Milestones' })} />
      <Card>
        {milestones.loading ? <LoadingList count={1} />
          : milestones.error ? <ErrorState message={milestones.error} onRetry={milestones.retry} />
          : (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[...(milestones.data ?? [])]
                .sort((a, b) => Number(Boolean(b.achieved)) - Number(Boolean(a.achieved))
                  || ((b.value ?? 0) / b.target) - ((a.value ?? 0) / a.target))
                .slice(0, 4).map((m) => (
                <AchievementBadge key={m.id} icon={m.icon as never} label={tPhrase(m.title)}
                  earned={DEMO_MODE
                    ? (m.metric === 'xp' ? state.progress.xp >= m.target
                      : m.metric === 'streak' ? state.progress.streakDays >= m.target
                      : m.metric === 'lessons' ? state.progress.completedLessonIds.length >= m.target
                      : m.metric === 'words' ? state.savedVocabularyIds.length >= m.target
                      : state.conversations.length >= m.target)
                    : Boolean(m.achieved)} />
              ))}
            </View>
          )}
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {([
          ['calendar-outline', `${state.progress.sessionsThisWeek}`, t('sessionsThisWeek')],
          ['text-outline', `${state.progress.wordsLearned}`, 'saved words'],
          ['mic-outline', state.progress.avgScore > 0 ? `${state.progress.avgScore}` : '—', 'average score'],
        ] as const).map(([icon, value, label]) => (
          <Card key={label} tone="soft" style={{ flex: 1, padding: 13, gap: 5 }}>
            <IconTile icon={icon} size={38} toneKey={label} />
            <AppText variant="h3">{value}</AppText>
            <AppText variant="caption" color="secondary">{tPhrase(label)}</AppText>
          </Card>
        ))}
      </View>
      <Card>
        <ListRow icon="clipboard-outline" title={t('assessments')}
          subtitle={t('placementSkillChecksAndPastResults')}
          onPress={() => nav.navigate({ name: 'AssessmentCenter' })} />
      </Card>
      <Gradient colors={['#4F46E5', '#7C3AED', '#C026D3', '#FF4D3D']} direction="diagonal" decor
        style={{ borderRadius: 32, padding: 22, gap: 13, ...theme.shadows.floating }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="sparkles" size={19} color="#FFB59E" />
          <AppText variant="h3" color="#FFFFFF" style={{ flex: 1 }}>
            {state.progress.speakingGrowthPercent > 0
              ? t('youReSpeakingMoreThanLastWeek', { v0: state.progress.speakingGrowthPercent })
              : state.progress.speakingGrowthPercent < 0
                ? t('speakingTimeDippedThisWeekAShort')
                : t('everySpeakingMinuteBuildsConfidence')}
          </AppText>
        </View>
        <Button title={t('keepGoing6BBC')} variant="white" size="medium"
          onPress={() => nav.switchTab('tutor')} />
      </Gradient>

      <SegmentedControl value={period} onChange={setPeriod} options={DEMO_MODE
        ? [
          { value: 'week', label: t('weekly') }, { value: 'month', label: t('monthly') },
          { value: 'all', label: t('allTime') },
        ]
        : [{ value: 'week', label: t('weekly') }, { value: 'month', label: t('monthly') }]} />
      <Card>
        <AppText variant="h4">{t('learningTime')} {totalMinutes} {t('minutes')}</AppText>
        <AppText variant="caption" color="secondary">
          {period === 'week' ? t('thisWeekMinutesPerDay') : period === 'month' ? t('thisMonthByDayOfMonthLast') : t('minutesPerMonthSinceJoining')}
        </AppText>
        <BarChart height={132} data={bars.map((b) => ({ label: b.label, value: b.minutes }))} />
      </Card>
      {!DEMO_MODE ? <DueReviewsCard nav={nav} /> : null}
      <SectionHeader title={adaptive ? t('adaptiveMastery') : t('skills')} />
      {adaptive ? (
        <Card style={{ gap: 10 }}>
          <AppText variant="caption" color="secondary">{t('adaptiveMasteryNote')}</AppText>
          <MasteryList adaptive={adaptive}
            onSkill={(skillKey) => nav.navigate({ name: 'SkillDetail', skill: skillKey })} />
          <AppText variant="caption" color="tertiary">
            {t('adaptiveLessonsDone', { v0: adaptive.lessonsCompleted, v1: adaptive.lessonsTotal })}
          </AppText>
        </Card>
      ) : null}
      {adaptive ? null : (
      <Card>
        {state.progress.skills.map((sk) => (
          <Pressable key={sk.skill} accessibilityRole="button"
            accessibilityLabel={t('detailOf100', { v0: skillLabel(sk.skill), v1: sk.score })}
            onPress={() => nav.navigate({ name: 'SkillDetail', skill: sk.skill })}
            style={{ minHeight: 48, justifyContent: 'center' }}>
            <SkillBar label={skillLabel(sk.skill)} score={sk.score} />
          </Pressable>
        ))}
      </Card>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title={t('history')} variant="secondary" icon="time-outline" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'LearningHistory' })} />
        <Button title={t('milestones4AB6')} variant="secondary" icon="trophy-outline" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'Milestones' })} />
      </View>
      <AppText variant="caption" color="tertiary">{t('yourProgress')} {t('measuredPracticeNotACertificate')}</AppText>
    </Page>
  );
}

/* ---------------- G2 Skill detail ---------------- */
export function SkillDetailScreen({ nav, skill }: ScreenProps & { skill: string }) {
  const { state } = useApp();
  const { theme } = useTheme();
  const validSkill = ['speaking', 'listening', 'reading', 'writing', 'vocabulary', 'grammar', 'pronunciation'].includes(skill);
  const remote = useAsync(
    () => (DEMO_MODE || !validSkill ? Promise.resolve(null) : userApi.skillDetail(skill)),
    [skill],
  );
  const detail = !validSkill ? undefined
    : (remote.data && remote.data.skill === skill ? remote.data : undefined)
      ?? state.progress.skills.find((s) => s.skill === skill);
  if (!detail) {
    return (
      <Page><ScreenHeader title={t('skill')} onBack={nav.goBack} />
        <EmptyState icon="stats-chart-outline" title={t('skillNotFound')} body={t('chooseASkillFromProgress')} />
      </Page>
    );
  }
  const max = Math.max(...detail.trend, 1);
  return (
    <Page footer={(
      <Button title={skill === 'pronunciation' ? t('practisePronunciation') : skill === 'speaking' ? t('startFreeTalk') : t('browseLessons')}
        onPress={() => skill === 'pronunciation'
          ? nav.navigate({ name: 'Pronunciation' })
          : skill === 'speaking' ? nav.switchTab('tutor') : nav.switchTab('learn')} />
    )}>
      <ScreenHeader title={skillLabel(skill)} subtitle={t('estimatedOverall', { v0: levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource) })} onBack={nav.goBack} />
      <HeroCard variant="compact" illustration="welcome" gradient="violet" minHeight={132}
        title={skillLabel(skill)}
        subtitle={remote.error
          ? t('showingYourLastLoadedProgressRefreshFailed')
          : detail.trend.length
            ? (detail.trend.length === 1 ? t('scoreOf100FromOne', { v0: detail.score }) : t('scoreOf100FromCount', { v0: detail.score, v1: detail.trend.length }))
            : t('noScoredPracticeYetYourFirstActivity')} />
      <Card>
        <AppText variant="h4">{t('recentScoredActivities')}</AppText>
        {detail.trend.length >= 2 ? (
          <AreaChart height={148} data={detail.trend.map((value, i) => ({ label: `${i + 1}`, value }))} />
        ) : (
          <AppText variant="caption" color="tertiary" style={{ paddingVertical: 8 }}>
            {detail.trend.length === 1
              ? t('onlyOneScoredActivitySoFarToo')
              : t('noScoredActivitiesYetPractiseThisSkill')}
          </AppText>
        )}
        {detail.trend.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {([[`${detail.trend[0]}`, 'first score'], [`${detail.trend[detail.trend.length - 1] - detail.trend[0] >= 0 ? '+' : ''}${detail.trend[detail.trend.length - 1] - detail.trend[0]}`, 'change'], [`${detail.trend.length}`, 'activities']] as const).map(([value, label]) => (
              <View key={label} style={{ flex: 1, alignItems: 'center', gap: 1 }}>
                <AppText variant="h3">{value}</AppText>
                <AppText variant="caption" color="secondary">{label}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        <AppText variant="caption" color="secondary">
          {detail.trend.length >= 2
            ? (detail.trend[detail.trend.length - 1] > detail.trend[0]
              ? t('upPointsAcrossYourLastScoredActivities', { v0: detail.trend[detail.trend.length - 1] - detail.trend[0], v1: detail.trend.length })
              : detail.trend[detail.trend.length - 1] === detail.trend[0]
                ? t('steadyAcrossYourLastScoredActivities', { v0: detail.trend.length })
                : t('aDipIsNormalShortRegularPractice'))
            : t('scoresAverageYourScoredActivitiesMorePractice')}
        </AppText>
      </Card>
      <Card>
        <AppText variant="h4">{t('evidence')}</AppText>
        <AppText color="secondary">{detail.evidence || t('noEvidenceYetForThisSkill')}</AppText>
        <AppText variant="h4">{t('recommendedNextStep')}</AppText>
        <AppText color="secondary">{detail.nextStep || t('startWithAShortLessonInThis')}</AppText>
      </Card>
    </Page>
  );
}

/* ---------------- G3 History ---------------- */
export function LearningHistoryScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const lessons = useAsync(() => repository.listLessons(), []);
  const [filter, setFilter] = useState<'all' | 'lesson' | 'voice' | 'assessment' | 'conversation' | 'writing'>('all');
  const rows = state.history.filter((h) => filter === 'all' || h.type === filter);
  const icons = { lesson: 'book-outline', voice: 'mic-outline', assessment: 'clipboard-outline', conversation: 'chatbubbles-outline', writing: 'create-outline', onboarding: 'sparkles-outline' } as const;
  return (
    <Page>
      <ScreenHeader title={t('learningHistory')} subtitle={t('everySessionNewestFirst')} onBack={nav.goBack} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={78} height={58} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {state.history.length === 0
            ? t('nothingLoggedYetYourFirstSessionWill')
            : (state.history.length === 1 ? t('historyLoggedOne') : t('historyLoggedCount', { v0: state.history.length }))}
        </AppText>
        <Badge label={`${state.progress.xp} XP`} tone="coral" />
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['all', 'lesson', 'voice', 'conversation', 'assessment', 'writing'] as const).map((f) => (
          <Chip key={f} label={f === 'all' ? t('all') : skillLabel(f)} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {rows.length === 0 ? (
        <EmptyState icon="time-outline" title={t('nothingHereYet')}
          body={t('yourPracticeSessionsWillAppearHere')}
          actionLabel={t('startALesson')} onAction={() => nav.switchTab('learn')} />
      ) : rows.map((entry) => {
        const lesson = entry.lessonId ? (lessons.data ?? []).find((l) => l.id === entry.lessonId) : undefined;
        return (
          <Card key={entry.id}
            onPress={lesson ? () => nav.navigate(lessonRoute(lesson)) : undefined}
            accessibilityLabel={entry.title}>
            <ListRow icon={icons[entry.type]} title={entry.title}
              subtitle={`${formatDate(entry.date)} · ${formatDurationMinutes(entry.durationMinutes)}${entry.scoreLabel ? ` · ${entry.scoreLabel}` : ''}`}
              value={`+${entry.xpEarned} XP`} />
            {lesson ? <AppText variant="caption" color="primary">{t('tapToReviewThisLesson')}</AppText> : null}
          </Card>
        );
      })}
    </Page>
  );
}

/* ---------------- G4 Milestones ---------------- */
export function MilestonesScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const milestones = useAsync(() => repository.listMyMilestones(), []);
  const metricValue = (metric: string) => metric === 'xp' ? state.progress.xp
    : metric === 'lessons' ? state.progress.completedLessonIds.length
    : metric === 'streak' ? state.progress.streakDays
    : metric === 'words' ? state.savedVocabularyIds.length
    : state.conversations.length;
  const rows = (milestones.data ?? []).map((m) => ({
    ...m,
    value: DEMO_MODE ? metricValue(m.metric) : (m.value ?? 0),
    achieved: DEMO_MODE ? metricValue(m.metric) >= m.target : Boolean(m.achieved),
  }));
  const earned = rows.filter((m) => m.achieved);
  // Streak freeze (Premium, automatic): progress payload wins,
  // subscription payload is the fallback.
  const freezeView = streakFreezeView(
    state.progress.streakFreeze ?? state.subscription.streakFreeze,
    state.subscription.planId !== 'free',
  );
  const next = rows.filter((m) => !m.achieved)
    .sort((a, b) => (b.value / b.target) - (a.value / a.target))[0];
  return (
    <Page>
      <ScreenHeader title={t('milestones4AB6')} subtitle={t('encouragementNeverPressure')} onBack={nav.goBack} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconTile icon="snow" size={46} toneKey="streak-freeze" />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyMedium" style={{ fontWeight: '800' }}>{t('streakFreezeTitle')}</AppText>
          <AppText variant="caption" color="secondary">{freezeView.status}</AppText>
          {freezeView.resetLabel ? (
            <AppText variant="caption" color="tertiary">{freezeView.resetLabel}</AppText>
          ) : null}
          <AppText variant="caption" color="secondary">{freezeView.note}</AppText>
        </View>
        <Badge label={freezeView.state === 'available' ? '1' : '0'}
          tone={freezeView.state === 'available' ? 'success' : 'soft'} />
      </Card>
      {milestones.loading ? <LoadingList />
        : milestones.error ? <ErrorState message={milestones.error} onRetry={milestones.retry} />
        : (
          <>
            {next ? (
              <HeroCard variant="compact" illustration="celebrate" gradient="sunset" minHeight={132} bubble={`${next.value}/${next.target}`}
                title={tPhrase(next.title)}
                subtitle={t('youAreAt', { v0: tPhrase(next.description), v1: next.value, v2: next.target })}>
                <ProgressBar value={(next.value / next.target) * 100} label={t('progress7363', { v0: tPhrase(next.title) })} onDark />
              </HeroCard>
            ) : null}
            <SectionHeader title={t('earned6C10', { v0: earned.length })} />
            {earned.length === 0 ? <AppText color="secondary">{t('yourFirstMilestoneIsCloseKeepPractising')}</AppText>
              : (
                <Card>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 18 }}>
                    {earned.map((m) => (
                      <View key={m.id} style={{ width: '33.33%' }}>
                        <AchievementBadge icon={m.icon as never} label={tPhrase(m.title)} earned />
                      </View>
                    ))}
                  </View>
                  <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
                    {earned.length} {t('badge')}{earned.length === 1 ? '' : 's'} {t('earnedSeeComingUpBelowForWhat')} </AppText>
                </Card>
              )}
            <SectionHeader title={t('comingUp')} />
            {rows.filter((m) => !m.achieved && m.id !== next?.id).map((m) => (
              <Card key={m.id}>
                <ListRow icon={m.icon as never} title={tPhrase(m.title)} subtitle={tPhrase(m.description)}
                  value={`${m.value}/${m.target}`} />
                <ProgressBar value={(m.value / m.target) * 100} label={t('progress7363', { v0: tPhrase(m.title) })} />
              </Card>
            ))}
            <Banner tone="info" title={t('gamificationIsOptional')}
              body={t('streaksAndXPEncouragePracticeMissingA')} />
          </>
        )}
    </Page>
  );
}

/* ---------------- G5 Profile overview ---------------- */
export function ProfileOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const unread = state.notifications.filter((n) => !n.read).length;
  return (
    <Page>
      <ScreenHeader title={t('profile')} subtitle={t('accountPreferencesAndPlan')}
        right={<IconButton icon="notifications-outline" label={t('notifications')} badge={unread || undefined}
          onPress={() => nav.navigate({ name: 'Notifications' })} />} />
      <HeroCard variant="compact" illustration="welcome" minHeight={140}
        title={state.user.name} subtitle={state.user.email}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Badge label={state.user.levelSource === 'none' ? t('levelNotPlacedYet') : t('est', { v0: levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource) })} tone="white" />
          <Badge label={state.subscription.planId === 'free' ? t('freePlan')
            : premiumTrialUntilLabel(state.subscription) ?? 'Premium'} tone="white" />
        </View>
        <AppText variant="caption" color="#EDE9FF">
          {t('goal')} {state.onboarding.goals.length ? state.onboarding.goals.map((g) => tPhrase(g[0].toUpperCase() + g.slice(1))).join(', ') : t('notSetYet')} ·
          {' '}{state.learningPrefs.dailyGoalMinutes} {t('minDay')} </AppText>
      </HeroCard>
      <Card>
        <ListRow icon="person-outline" title={t('editProfile')} subtitle={t('nameEmailLocaleGoals')}
          onPress={() => nav.navigate({ name: 'EditProfile' })} />
        <Divider />
        <ListRow icon="options-outline" title={t('learningPreferences')} subtitle={t('dailyGoalTopicsAccentCorrections')}
          onPress={() => nav.navigate({ name: 'LearningPreferences' })} />
        <Divider />
        <ListRow icon="contrast-outline" title={t('appearance')} subtitle={t('theme', { v0: tPhrase(state.themeMode[0].toUpperCase() + state.themeMode.slice(1)) })}
          onPress={() => nav.navigate({ name: 'Appearance' })} />
        <Divider />
        <ListRow icon="accessibility-outline" title={t('languageAndAccessibility')}
          subtitle={t('textD8B3', { v0: state.accessibility.appLanguage === 'id' ? 'Bahasa Indonesia' : 'English', v1: Math.round(state.accessibility.textScale * 100) })}
          onPress={() => nav.navigate({ name: 'LanguageAccessibility' })} />
        <Divider />
        <ListRow icon="notifications-outline" title={t('notifications')}
          subtitle={state.notificationPrefs.reminders ? t('remindersAt', { v0: state.notificationPrefs.reminderTime }) : t('remindersOff')}
          onPress={() => nav.navigate({ name: 'Notifications' })} />
      </Card>
      <Card>
        <ListRow icon="ribbon-outline" title={t('subscription')}
          subtitle={state.subscription.planId === 'free' ? t('freePlan')
            : isTrialSubscription(state.subscription)
              ? (premiumTrialUntilLabel(state.subscription) ?? t('premiumTrialBadge'))
              : `${state.subscription.planName ?? 'Premium'} · ${state.subscription.status === 'cancelled' ? t('cancelledAccessUntilPeriodEnd') : t('active')}`}
          onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />
        <Divider />
        <ListRow icon="pie-chart-outline" title={t('usageAndQuota')}
          subtitle={t('voiceMinutesTextsToday', { v0: state.subscription.usage.voiceMinutesUsed, v1: state.subscription.usage.voiceMinutesLimit, v2: state.subscription.usage.textMessagesUsedToday ?? 0, v3: state.subscription.usage.textMessagesLimitPerDay ?? 0 })}
          onPress={() => nav.navigate({ name: 'UsageQuota' })} />
        <Divider />
        <ListRow icon="shield-checkmark-outline" title={t('privacyAndData')} subtitle={t('consentExportDeletion')}
          onPress={() => nav.navigate({ name: 'PrivacyData' })} />
        <Divider />
        <ListRow icon="lock-closed-outline" title={t('sessionAndSecurity')} subtitle={t('devicesAndSignOut')}
          onPress={() => nav.navigate({ name: 'SessionSecurity' })} />
        <Divider />
        <ListRow icon="help-circle-outline" title={t('helpAndSupport')} subtitle={t('fAQContactLegal')}
          onPress={() => nav.navigate({ name: 'HelpSupport' })} />
      </Card>
      <Button title={t('signOutOrDeleteAccount')} variant="secondary"
        onPress={() => nav.navigate({ name: 'SignOutDelete' })} />
    </Page>
  );
}

/* ---------------- G6 Edit profile ---------------- */
export function EditProfileScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [name, setName] = useState(state.user.name);
  const [email, setEmail] = useState(state.user.email);
  const [locale, setLocale] = useState(state.user.locale);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);
  const save = () => {
    const next = {
      name: profileNameError(name),
      email: emailError(email),
    };
    setErrors(next);
    if (next.name || next.email) return;
    setSaving(true);
    const patch = {
      name: name.trim(), email: email.trim().toLowerCase(), locale,
      avatarInitials: avatarInitials(name),
    };
    if (DEMO_MODE) {
      setTimeout(() => {
        setSaving(false);
        void actions.updateUser(patch);
        actions.showToast(t('profileSaved'));
        nav.goBack();
      }, 550);
      return;
    }
    actions.updateUser(patch)
      .then((emailChanged) => {
        actions.showToast(emailChanged
          ? t('profileSavedEmailChangeIsNotAvailable')
          : t('profileSaved'), emailChanged ? 'info' : 'success');
        nav.goBack();
      })
      .catch((e) => {
        // QA29 T4: server field errors belong to their own field.
        const fields = fieldErrors(e);
        const mapped = profileFieldErrors(fields);
        setErrors(mapped.name || mapped.email || mapped.locale
          ? mapped
          : { name: errorMessage(e, t('profileCouldNotBeSaved')) });
      })
      .finally(() => setSaving(false));
  };
  return (
    <Page footer={<Button title={t('saveChanges')} loading={saving} onPress={save} />}>
      <ScreenHeader title={t('editProfile')} subtitle={t('changesApplyAcrossTheAppImmediately')} onBack={nav.goBack} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16 }}>
        <Avatar initials={avatarInitials(name) || '—'} size={68} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="h4" numberOfLines={1}>{name.trim() || 'Your name'}</AppText>
          <AppText variant="caption" color="secondary">{t('avatarUsesYourInitials')}</AppText>
        </View>
        <Illustration variant="cloud" width={84} height={62} />
      </Card>
      {/* Q36-R1: no native maxLength (UTF-16 units split emoji);
          cap by code point to match the server's rune limit. */}
      <Field label={t('fullName')} value={name}
        onChangeText={(v) => { const capped = capProfileNameInput(v); setName(capped); setErrors((er) => ({ ...er, name: profileNameError(capped) })); }}
        error={errors.name} autoComplete="name" hint={`${[...name].length}/${PROFILE_NAME_MAX}`} />
      <Field label={t('emailAddress')} value={email} onChangeText={setEmail} error={errors.email}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email"
        hint={t('emailChangeIsNotAvailableYetName')} />
      <SectionHeader title={t('locale')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['en-US', 'en-GB', 'id-ID'].map((l) => (
          <Chip key={l} label={l} selected={locale === l} onPress={() => setLocale(l)} />
        ))}
      </View>
      <SectionHeader title={t('learningGoals')} />
      <Card>
        <AppText color="secondary">
          {goalCountLabel(state.onboarding.goals.length)}
        </AppText>
        <Button title={t('reviewGoals')} variant="secondary" size="medium"
          onPress={() => nav.navigate({ name: 'LearningPreferences' })} />
      </Card>
    </Page>
  );
}

/* ---------------- G7 Learning preferences ---------------- */
export function LearningPreferencesScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const prefs = state.learningPrefs;
  const topics = ['Daily life', 'Career', 'Technology', 'Travel', 'Culture', 'Study', 'Hobbies', 'Business', 'Entertainment'];
  return (
    <Page>
      <ScreenHeader title={t('learningPreferences')} subtitle={t('topicsRankCatalogRecommendationsAccentCorrectionsAnd')} onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="reading" minHeight={112}
        title={t('minutesADay', { v0: prefs.dailyGoalMinutes })}
        subtitle={t('topicAccentCorrections', { v0: prefs.topics.length, v1: prefs.topics.length === 1 ? '' : 's', v2: tPhrase(prefs.targetAccent), v3: tPhrase(prefs.correctionStyle[0].toUpperCase() + prefs.correctionStyle.slice(1)).toLowerCase() })} />
      <SectionHeader title={t('dailyGoal650B')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[5, 10, 15, 20, 30].map((minutes) => (
          <Chip key={minutes} label={t('durationMin', { v0: minutes })} selected={prefs.dailyGoalMinutes === minutes}
            onPress={() => { actions.setLearningPrefs({ dailyGoalMinutes: minutes }); actions.showToast(t('dailyGoalSetToMinutes', { v0: minutes })); }} />
        ))}
      </View>
      <SectionHeader title={t('preferredTopics')} />
      <AppText variant="caption" color="secondary">{t('matchingCoursesRankHigherUnderRecommendedIn')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {topics.map((topic) => (
          <Chip key={topic} label={tPhrase(topic)} selected={prefs.topics.includes(topic)}
            onPress={() => actions.setLearningPrefs({
              topics: prefs.topics.includes(topic) ? prefs.topics.filter((t) => t !== topic) : [...prefs.topics, topic],
            })} />
        ))}
      </View>
      <SectionHeader title={t('targetAccent')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['American', 'British', 'Australian'].map((accent) => (
          <Chip key={accent} label={tPhrase(accent)} selected={prefs.targetAccent === accent}
            onPress={() => actions.setLearningPrefs({ targetAccent: accent })} />
        ))}
      </View>
      <SectionHeader title={t('correctionStyle')} />
      {(['gentle', 'balanced', 'detailed'] as const).map((style) => (
        <ChoiceRow key={style} title={tPhrase(style[0].toUpperCase() + style.slice(1))}
          subtitle={style === 'gentle' ? t('oneKeyFixAtATime') : style === 'balanced' ? t('fixPlusExplanation') : t('fixExplanationAlternatives')}
          selected={prefs.correctionStyle === style}
          onPress={() => actions.setLearningPrefs({ correctionStyle: style })} />
      ))}
      <SectionHeader title={t('difficulty')} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((level) => (
          <Chip key={level} label={level} selected={prefs.difficulty === level}
            onPress={() => actions.setLearningPrefs({ difficulty: level, difficultyChosen: true })} />
        ))}
      </View>
      <SectionHeader title={t('reminderSchedule')} />
      <Card>
        <ListRow icon="notifications-outline" title={t('dailyReminder')}
          subtitle={state.notificationPrefs.reminders ? t('at', { v0: state.notificationPrefs.reminderTime }) : t('off')}
          onPress={() => nav.navigate({ name: 'Notifications' })} />
      </Card>
    </Page>
  );
}

/* ---------------- G8 Appearance ---------------- */
export function AppearanceScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const { theme, setMode } = useTheme();
  const choose = (mode: 'system' | 'light' | 'dark') => {
    setMode(mode);
    actions.setThemeMode(mode);
    actions.showToast(t('themeAppliedImmediately', { v0: mode }), 'info');
  };
  return (
    <Page>
      <ScreenHeader title={t('appearance')} subtitle={t('appliesImmediatelyToEveryScreen')} onBack={nav.goBack} />
      {([
        { mode: 'system' as const, title: t('system'), subtitle: t('followYourDeviceSetting'), icon: 'phone-portrait-outline' as const },
        { mode: 'light' as const, title: t('light'), subtitle: t('warmIvoryVioletAndCoral'), icon: 'sunny-outline' as const },
        { mode: 'dark' as const, title: t('dark'), subtitle: t('navyInkWithGlowingVioletCoral'), icon: 'moon-outline' as const },
      ]).map((opt) => (
        <ChoiceRow key={opt.mode} title={opt.title} subtitle={opt.subtitle} icon={opt.icon}
          selected={state.themeMode === opt.mode} onPress={() => choose(opt.mode)} />
      ))}
      <SectionHeader title={t('preview')} />
      {(() => {
        const preview = appearancePreview({
          levelLabel: levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource),
          dailyGoalMinutes: state.learningPrefs.dailyGoalMinutes,
          minutesToday: state.progress.minutesToday,
          themeMode: state.themeMode,
        });
        return (
          <HeroCard variant="compact" illustration="welcome" minHeight={136}
            title={preview.title} subtitle={preview.subtitle}>
            <ProgressBar value={preview.progress} label={t('todaySGoalProgress')} onDark />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {preview.badges.map((b) => <Badge key={b} label={b} tone="white" />)}
            </View>
            <Button title={t('primaryAction')} variant="white" size="medium" onPress={() => actions.showToast(t('previewOnly'), 'info')} />
          </HeroCard>
        );
      })()}
      <Card>
        <AppText variant="h4">{t('palette')}</AppText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {['#3B3BD6', '#7C3AED', '#FF4D3D', '#FFB59E', '#DDD6FE', '#FFF3E4'].map((c) => (
            <View key={c} accessible accessibilityLabel={t('colour', { v0: c })}
              style={{ flex: 1, height: 44, borderRadius: 14, backgroundColor: c, borderWidth: 1, borderColor: theme.colors.border }} />
          ))}
        </View>
        <Gradient colors={theme.gradients.primary} direction="diagonal"
          style={{ height: 18, borderRadius: 999 }} />
      </Card>
      <AppText variant="caption" color="tertiary">
        {t('appliesImmediatelyOnThisDeviceAndSaves')}
      </AppText>
    </Page>
  );
}

/* ---------------- G9 Language & accessibility ---------------- */
export function LanguageAccessibilityScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  const a11y = state.accessibility;
  return (
    <Page>
      <ScreenHeader title={t('languageAndAccessibility')} subtitle={t('makeLERIVOComfortableToUse')} onBack={nav.goBack} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={78} height={58} radius={18} bubble={t('yourWay')} />
        <AppText color="secondary" style={{ flex: 1 }}>{t('bigTextCaptionsCalmMotionLearningShould')}</AppText>
      </Card>
      <SectionHeader title={t('appLanguage')} />
      <ChoiceRow title="English" subtitle={t('mainScreensAndSettingsInEnglish')} selected={a11y.appLanguage === 'en'}
        onPress={() => actions.setAccessibility({ appLanguage: 'en' })} />
      <ChoiceRow title="Bahasa Indonesia" subtitle={t('languageCoverage')}
        selected={a11y.appLanguage === 'id'}
        onPress={() => actions.setAccessibility({ appLanguage: 'id' })} />
      <SectionHeader title={t('learningLanguage')} />
      <ChoiceRow title="English" subtitle={t('theLanguageYouAreLearning')} selected
        onPress={() => actions.showToast(t('englishIsTheLearningLanguageInThis'), 'info')} />
      <SectionHeader title={t('textSize')} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[{ label: '90%', value: 0.9 }, { label: '100%', value: 1 }, { label: '115%', value: 1.15 }, { label: '130%', value: 1.3 }].map((opt) => (
          <Chip key={opt.value} label={opt.label} selected={a11y.textScale === opt.value}
            onPress={() => actions.setAccessibility({ textScale: opt.value })} />
        ))}
      </View>
      <Card>
        <AppText variant="h4">{t('textPreview')}</AppText>
        <AppText color="secondary">{t('thisParagraphScalesWithYourSettingAcross')}</AppText>
      </Card>
      <Card>
        <SwitchRow title={t('captionsSubtitlesAndTranscripts')} subtitle={t('showTranscriptsByDefaultInListeningAnd')}
          value={a11y.captions}
          onValueChange={(v) => actions.setAccessibility({ captions: v, subtitles: v })} />
        <Divider />
        <SwitchRow title={t('reducedMotion')} subtitle={t('calmWaveformAndLoadingAnimations')}
          value={a11y.reducedMotion} onValueChange={(v) => actions.setAccessibility({ reducedMotion: v })} />
      </Card>
      <Banner tone="info" title={t('accessibilityBaseline')}
        body={t('copy44dpMinimumTouchTargetsLabelledControlsStatus')} />
    </Page>
  );
}

/* ---------------- G10 Notifications ---------------- */
export function NotificationsScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const prefs = state.notificationPrefs;
  const [tab, setTab] = useState<'inbox' | 'settings'>('inbox');
  // Real push status (server configuration + this device's OS
  // permission/registration), never a static claim (docs/bmad/65).
  useEffect(() => {
    void actions.refreshPushStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const icons = {
    reminder: 'alarm-outline', recommendation: 'sparkles-outline',
    subscription: 'ribbon-outline', product: 'megaphone-outline',
    streak: 'flame-outline', review: 'layers-outline',
    payment: 'card-outline', system: 'checkmark-circle-outline',
  } as const;
  return (
    <Page>
      <ScreenHeader title={t('notifications')} subtitle={t('gentleNudgesUnderYourControl')} onBack={nav.goBack} />
      {tab === 'inbox' && state.notifications.some((n) => !n.read) ? (
        <Button title={t('markAllRead')} size="medium" variant="secondary" onPress={actions.markAllNotificationsRead} />
      ) : null}
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={76} height={56} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {state.notifications.filter((n) => !n.read).length} {t('unreadGentleNudgesOnlyNeverSpam')} </AppText>
      </Card>
      <SegmentedControl value={tab} onChange={setTab} options={[
        { value: 'inbox', label: inboxLabel(state.notifications.filter((n) => !n.read).length) },
        { value: 'settings', label: t('settings') },
      ]} />
      {tab === 'inbox' ? (
        state.notifications.length === 0 ? (
          <EmptyState icon="notifications-off-outline" title={t('noNotifications')}
            body={t('remindersAndRecommendationsWillAppearHere')} />
        ) : state.notifications.map((n) => (
          <Card key={n.id} onPress={() => actions.markNotificationRead(n.id)}
            accessibilityLabel={`${n.title}${n.read ? '' : t('unread')}`}>
            <ListRow icon={icons[n.kind]} title={n.title} subtitle={`${n.body}\n${DEMO_MODE ? n.at : formatWhen(n.at)}`}
              right={n.read ? undefined : <Badge label={t('new')} />} />
          </Card>
        ))
      ) : (
        <Card>
          <SwitchRow title={t('learningReminders')} subtitle={t('dailyGoalNudges')}
            value={prefs.reminders}
            onValueChange={(v) => {
              actions.setNotificationPrefs({ reminders: v });
              // Turning reminders on is the moment the OS permission
              // is asked and this device registers for push.
              if (v) void actions.enablePushReminders();
            }} />
          <Divider />
          <SwitchRow title={t('pushRecommendations')} subtitle={t('pushRecommendationsSub')}
            value={prefs.recommendations}
            onValueChange={(v) => actions.setNotificationPrefs({ recommendations: v })} />
          <Divider />
          <SwitchRow title={t('pushSubscriptionNotices')} subtitle={t('pushSubscriptionNoticesSub')}
            value={prefs.subscription}
            onValueChange={(v) => actions.setNotificationPrefs({ subscription: v })} />
          <Divider />
          <SwitchRow title={t('productUpdatesMarketing')} subtitle={t('separateOptInOffByDefault')}
            value={prefs.productUpdates} onValueChange={(v) => void actions.setConsent('marketing', v)} />
          <Divider />
          <AppText variant="bodyMedium">{t('reminderTime')}</AppText>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {REMINDER_TIMES.map((time) => (
              <Chip key={time} label={time} selected={prefs.reminderTime === time}
                onPress={() => actions.setNotificationPrefs({ reminderTime: time })} />
            ))}
          </View>
          <AppText variant="caption" color="tertiary">
            {t(pushCopyKey(state.push.kind, state.push.deviceRegistered))}
          </AppText>
        </Card>
      )}
    </Page>
  );
}

/* ---------------- G11 Privacy & data ---------------- */
export function PrivacyDataScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [exported, setExported] = useState<string | null>(null);
  const [exportConfirm, setExportConfirm] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportReady, setExportReady] = useState<DataExportResult | null>(null);
  const [exportDone, setExportDone] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const privacy = state.privacy;
  const exportData = () => {
    if (!DEMO_MODE) {
      // Never clear a ready one-time download just to ask again: a 429
      // (one export/day) must leave the banner usable (audit S2).
      setExportError(null); setExportConfirm(true);
      return;
    }
    const summary = [
      `Name: ${state.user.name}`, `Email: ${state.user.email}`,
      t('estimatedLevelABC2', { v0: levelDisplayLabel(state.user.estimatedLevel, state.user.levelSource) }), `XP: ${state.progress.xp}`,
      t('lessonsCompleted', { v0: state.progress.completedLessonIds.length }),
      t('savedWords', { v0: state.savedVocabularyIds.length }),
      `Conversations: ${state.conversations.length}`, t('historyEntries', { v0: state.history.length }),
      `Plan: ${state.subscription.planId}`,
    ].join('\n');
    setExported(summary);
    actions.showToast(t('exportPreparedBelow'));
  };
  return (
    <Page>
      <ScreenHeader title={t('privacyAndData')} subtitle={t('yourDataYourControls')} onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="cloud" minHeight={112}
        title={t('privateByDefault')}
        subtitle={t('consentIsGranularExportNeedsYourPassword')} />
      <Card>
        <SwitchRow title={t('aIProcessingConsent')} subtitle={t('allowAIFeedbackOnYourPracticeRequired')}
          value={privacy.aiProcessingConsent}
          onValueChange={(v) => { void actions.setAiProcessingConsent(v).catch(() => undefined); }} />
        <Divider />
        <SwitchRow title={t('analyticsConsent')} subtitle={t('pseudonymousUsageAnalyticsOffByDefault')}
          value={privacy.analyticsConsent}
          onValueChange={(v) => void actions.setConsent('analytics', v)} />
        <Divider />
        <SwitchRow title={t('marketingConsent')} subtitle={t('productUpdatesEmailPushSeparateOptIn')}
          value={privacy.marketingConsent}
          onValueChange={(v) => void actions.setConsent('marketing', v)} />
      </Card>
      <SectionHeader title={t('audioRetention')} />
      <Banner tone="info" icon="mic-outline" title={t('audioIsNotStored')}
        body={DEMO_MODE
          ? t('noAudioIsCapturedOrStored')
          : t('voiceSessionsStreamToTheProviderFor')} />
      <ChoiceRow title={t('sessionOnly')} subtitle={t('theOnlyModeTodayAudioIsProcessed')}
        selected onPress={() => undefined} />
      <Card>
        <ListRow icon="document-text-outline" title={t('privacyPolicy')} onPress={() => nav.navigate({ name: 'LegalDoc', doc: 'privacy' })} />
        <Divider />
        <ListRow icon="download-outline" title={t('exportMyData')} subtitle={DEMO_MODE ? t('prepareASummaryOfYourData') : t('passwordRequiredOneTimeDownload')} onPress={exportData} />
        <AppText variant="caption" color="tertiary">{exportContentsLabel()}</AppText>
      </Card>
      {exportReady && !exportDone ? (
        <Banner tone="success" title={t('exportReady')}
          body={t('oneTimeDownload', { v0: exportReady.sizeBytes ? ` (${formatBytes(exportReady.sizeBytes)})` : '', v1: exportReady.expiresAt ? t('expires', { v0: formatDate(exportReady.expiresAt.slice(0, 10)), v1: formatTime(exportReady.expiresAt) }) : '', v2: exportContentsLabel() })}
          actionLabel={exporting ? t('downloading') : t('downloadNow')}
          onAction={() => {
            void (async () => {
              setExporting(true);
              try {
                const bundle = await userApi.downloadDataExport(exportReady);
                if (Platform.OS === 'web') {
                  const blob = new Blob([bundle], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url; a.download = 'lerivo-data-export.json';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  // Revoke after a delay: revoking synchronously can
                  // cancel the download in some browsers before they
                  // have read the blob.
                  setTimeout(() => URL.revokeObjectURL(url), 4000);
                } else {
                  await Share.share({ title: t('lERIVODataExport'), message: bundle });
                }
                setExportDone(true);
                actions.showToast(t('dataExportDownloaded'));
              } catch (e) {
                const msg = errorMessage(e, t('downloadFailedYourExportLinkIsKept'));
                actions.showToast(msg, 'error');
                setExportError(msg);
                // Keep the banner for transient failures; only a gone/
                // expired token (410/404) makes it useless.
                const status = (e as { status?: number })?.status;
                if (status === 410 || status === 404) setExportReady(null);
              } finally {
                setExporting(false);
              }
            })();
          }} />
      ) : null}
      {exportError ? (
        <Banner tone="danger" icon="alert-circle-outline" title={t('exportRequestFailed')} body={exportError} />
      ) : null}
      {exportDone ? (
        <Banner tone="success" title={t('exportDownloaded')}
          body={t('keepTheFileSomewhereSafeItContains')} />
      ) : null}
      {exported ? (
        <Card>
          <AppText variant="h4">{t('yourDataExport')}</AppText>
          <AppText color="secondary">{exported}</AppText>
        </Card>
      ) : null}
      <Button title={t('deleteMyData')} variant="destructive" onPress={() => setDeleteConfirm(true)} />
      <Dialog visible={exportConfirm} title={t('downloadYourData')}
        body={t('enterYourPasswordTheServerPreparesA', { v0: exportContentsLabel() })}
        confirmLabel={exporting ? t('preparing') : t('prepareExport')} cancelLabel={t('cancel')}
        onConfirm={() => {
          if (!exportPassword) {
            actions.showToast(t('enterYourPasswordToContinue'), 'error');
            return;
          }
          setExporting(true);
          setExportError(null);
          actions.requestDataExport(exportPassword)
            .then((result) => {
              setExportConfirm(false);
              setExportPassword('');
              if (result) { setExportReady(result); setExportDone(false); }
            })
            .catch((e) => {
              // 429 / wrong password: show the error visibly, keep any
              // ready download banner, keep the dialog open to retry.
              const msg = errorMessage(e, t('exportRequestFailedPleaseTryAgain'));
              setExportError(exportReady && !exportDone
                ? t('yourPreviousExportDownloadAboveIsStill', { v0: msg })
                : msg);
            })
            .finally(() => setExporting(false));
        }}
        onCancel={() => setExportConfirm(false)}>
        <Field label={t('password')} value={exportPassword} onChangeText={setExportPassword}
          placeholder={t('yourAccountPassword')} secure autoComplete="password"
          error={exportError ?? undefined} />
      </Dialog>
      <Dialog visible={deleteConfirm} title={t('deleteYourAccount')}
        body={DEMO_MODE
          ? t('progressHistorySavedWordsAndPreferencesWill')
          : t('yourAccountAndLearningDataWillBe')}
        confirmLabel={deleting ? t('deleting') : t('deleteData')} cancelLabel={t('keepData')} destructive
        onConfirm={() => {
          setDeleting(true); setDeleteError(null);
          void actions.deleteAccountData(DEMO_MODE ? undefined : deletePassword)
            .then((result) => {
              if (result.ok) { setDeleteConfirm(false); nav.exitToWelcome(); }
              // Q34-R3: failure stays visible in the dialog.
              else setDeleteError(deleteAccountErrorCopy(result.error));
            })
            .finally(() => setDeleting(false));
        }}
        onCancel={() => { setDeleteConfirm(false); setDeleteError(null); }}>
        {!DEMO_MODE ? (
          <Field label={t('password')} value={deletePassword}
            onChangeText={(v) => { setDeletePassword(v); setDeleteError(null); }}
            secure placeholder={t('yourPassword')} error={deleteError ?? undefined} />
        ) : deleteError ? (
          <Banner tone="danger" icon="alert-circle-outline" title={t('notDeleted')} body={deleteError} />
        ) : null}
      </Dialog>
    </Page>
  );
}

/* ---------------- G12 Help & support ---------------- */
export function HelpSupportScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const faqs = useAsync(() => repository.listFaqs(), []);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState<string | undefined>(undefined);
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [report, setReport] = useState<null | { kind: 'content' | 'ai'; title: string; prefix: string }>(null);
  const [reportDetail, setReportDetail] = useState('');
  const [reportSending, setReportSending] = useState(false);
  const filtered = (faqs.data ?? []).filter((f) =>
    !query || `${f.question} ${f.answer} ${f.category} ${tPhrase(f.question)} ${tPhrase(f.answer)} ${tPhrase(f.category)}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page>
      <ScreenHeader title={t('helpAndSupport')} subtitle={t('answersFirstHumansWhenNeeded')} onBack={nav.goBack}  />
      <HeroCard variant="soft" illustration="reading" minHeight={112}
        title={t('howCanLeriHelp')}
        subtitle={t('searchAnswersBelowOrMessageTheTeam')} />
      <Field label={t('searchHelp')} value={query} onChangeText={setQuery} placeholder={t('eGCancelMicrophoneLevel')} />
      {faqs.loading ? <LoadingList count={2} />
        : faqs.error ? <ErrorState message={faqs.error} onRetry={faqs.retry} />
        : filtered.length === 0 ? (
          <EmptyState icon="help-circle-outline" title={t('noMatchingAnswers')}
            body={t('tryDifferentWordsOrSendUsA')} />
        ) : filtered.map((faq) => (
          <Card key={faq.id} onPress={() => setOpenId(openId === faq.id ? null : faq.id)}
            accessibilityLabel={tPhrase(faq.question)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconTile icon="help-circle-outline" size={44} toneKey={faq.category} />
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="bodyMedium">{tPhrase(faq.question)}</AppText>
              </View>
              <Ionicons name={openId === faq.id ? 'chevron-up' : 'chevron-down'} size={18} color="#A49EC2" />
            </View>
            {openId === faq.id ? <AppText color="secondary">{tPhrase(faq.answer)}</AppText> : null}
          </Card>
        ))}
      <SectionHeader title={t('contactSupport')} />
      {sent ? (
        <View style={{ gap: 10 }}>
          <Banner tone="success" title={t('messageReceived')}
            body={tPhrase(DEMO_MODE ? SUPPORT_SENT_BODY_DEMO : SUPPORT_SENT_BODY_API)} />
          <Button title={t('sendAnotherMessage')} variant="secondary" size="medium"
            onPress={() => setSent(false)} />
        </View>
      ) : (
        <Card>
          <Field label={t('yourMessage')} value={message} multiline
            onChangeText={(v) => { setMessage(v); setMessageError(supportMessageError(v)); }}
            error={messageError}
            hint={`${[...message.trim()].length}/${SUPPORT_MESSAGE_MAX}`}
            placeholder={t('describeTheIssue')} />
          <Button title={t('sendMessage')} loading={sending}
            disabled={message.trim().length < 5 || Boolean(messageError)}
            onPress={() => {
              const err = supportMessageError(message);
              if (err) { setMessageError(err); return; }
              setSending(true);
              actions.sendSupportMessage(message.trim())
                .then((ok) => { if (ok || DEMO_MODE) { setSent(true); setMessage(''); } })
                .finally(() => setSending(false));
            }} />
        </Card>
      )}
      <Card>
        <ListRow icon="flag-outline" title={t('reportAContentIssue')} subtitle={t('lessonsWordsExamples')}
          onPress={() => { setReportDetail(''); setReport({ kind: 'content', title: t('reportAContentIssue'), prefix: 'Report a content issue' }); }} />
        <Divider />
        <ListRow icon="chatbubble-ellipses-outline" title={t('reportAIFeedback')} subtitle={t('incorrectOrUnhelpfulCorrection')}
          onPress={() => { setReportDetail(''); setReport({ kind: 'ai', title: t('reportAIFeedback'), prefix: 'Report AI feedback' }); }} />
        <Divider />
        <ListRow icon="document-text-outline" title={t('terms')} onPress={() => nav.navigate({ name: 'LegalDoc', doc: 'terms' })} />
        <Divider />
        <ListRow icon="shield-checkmark-outline" title={t('privacy')} onPress={() => nav.navigate({ name: 'LegalDoc', doc: 'privacy' })} />
      </Card>
      {DEMO_MODE ? (
        <>
          <SectionHeader title={t('previewControls')} />
          <Card>
            <SwitchRow title={t('simulateOffline')} subtitle={t('seeLoadingErrorAndRetryStatesAcross')}
              value={state.offline} onValueChange={(v) => actions.setOffline(v)} />
            <Divider />
            <ListRow icon="refresh-outline" title={t('resetSampleData')} subtitle={t('restoreTheOriginalSampleState')}
              onPress={() => { actions.resetDemo(); actions.showToast(t('sampleDataReset'), 'info'); }} />
            <AppText variant="caption" color="tertiary">{t('lERIVOVersion200')}</AppText>
          </Card>
        </>
      ) : (
        <>
          <SectionHeader title={t('connectionC2CC')} />
          <Card>
            <ListRow icon="refresh-outline" title={t('refreshMyData')} subtitle={t('reloadProfileProgressAndPlanFromThe')}
              onPress={() => actions.resetDemo()} />
            <AppText variant="caption" color="tertiary">
              {state.offline ? t('youAppearToBeOfflineDataShown') : t('connectedToTheLERIVOAPI')}
              {' '}{t('lERIVOVersion200')} </AppText>
          </Card>
        </>
      )}
      <Dialog visible={report !== null} title={report?.title ?? t('report')}
        body={t('tellUsWhatHappenedSoTheTeam')}
        confirmLabel={reportSending ? t('sending') : t('sendReport')} cancelLabel={t('cancel')}
        onConfirm={() => {
          if (!report) return;
          const detail = reportDetail.trim();
          const text = detail ? `${report.prefix}: ${detail}` : t('noDetailGiven', { v0: report.prefix });
          if (DEMO_MODE) {
            setReport(null);
            actions.showToast(t('reportNotedInThisPreview'), 'info');
            return;
          }
          setReportSending(true);
          void actions.sendSupportMessage(text)
            .then((ok) => {
              if (ok) { setReport(null); actions.showToast(t('reportSentToTheSupportTeam')); }
            })
            .finally(() => setReportSending(false));
        }}
        onCancel={() => setReport(null)}>
        <Field label={t('whatHappened')} value={reportDetail} multiline
          onChangeText={setReportDetail}
          placeholder={report?.kind === 'ai'
            ? t('eGTheTutorCorrectedACorrect')
            : t('eGLessonAtTheCafExample')} />
      </Dialog>
    </Page>
  );
}

/* ---------------- G13 Sign out / delete ---------------- */
export function SignOutDeleteScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [signOutConfirm, setSignOutConfirm] = useState(false);
  const [deleteStep, setDeleteStep] = useState(0);
  const [typed, setTyped] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  return (
    <Page>
      <ScreenHeader title={t('signOutDeleteAccount')} subtitle={t('deliberateReversibleWherePossible')} onBack={nav.goBack} eyebrow={t('aCCOUNT')} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={84} height={62} radius={18}  />
        <AppText color="secondary" style={{ flex: 1 }}>
          {DEMO_MODE
            ? t('signingOutKeepsYourProgressDeletionIs')
            : t('signingOutKeepsYourProgressOnThe')}
        </AppText>
      </Card>
      <Card>
        <AppText variant="h4">{t('signOut')}</AppText>
        <AppText color="secondary">
          {t('signedInAs4B3B')} {state.session.email ?? state.user.email}. {DEMO_MODE
            ? t('progressStaysSavedSigningBackInRestores')
            : t('progressStaysOnTheServerSigningBack')}
        </AppText>
        <Button title={t('signOut')} variant="secondary" onPress={() => setSignOutConfirm(true)} />
      </Card>
      <Card>
        <AppText variant="h4" color="danger">{t('deleteAccount')}</AppText>
        <AppText color="secondary">
          {t('permanentlyDeletesYourProfileProgressHistorySaved')} {DEMO_MODE ? t('reauthenticationIsRequired') : t('yourPasswordIsRequired')}
        </AppText>
        {deleteStep === 0 ? (
          <Button title={t('startAccountDeletion')} variant="destructive" onPress={() => setDeleteStep(1)} />
        ) : (
          <View style={{ gap: 12 }}>
            <Field label={t('typeDELETEToConfirm')} value={typed} onChangeText={setTyped}
              autoCapitalize="characters" placeholder={t('dELETE')} />
            {!DEMO_MODE ? (
              <Field label={t('password')} value={deletePassword}
                onChangeText={(v) => { setDeletePassword(v); setDeleteError(null); }}
                secure placeholder={t('yourPassword')} error={deleteError ?? undefined} />
            ) : null}
            {deleteError && DEMO_MODE ? (
              <Banner tone="danger" icon="alert-circle-outline" title={t('accountNotDeleted')}
                body={deleteError} />
            ) : null}
            <Button title={t('permanentlyDelete')} variant="destructive" loading={deleting}
              disabled={typed !== 'DELETE' || (!DEMO_MODE && !deletePassword)}
              onPress={() => {
                setDeleting(true); setDeleteError(null);
                void actions.deleteAccountData(DEMO_MODE ? undefined : deletePassword)
                  .then((result) => {
                    if (result.ok) nav.exitToWelcome();
                    // Q34-R3: error attached to the form, in view.
                    else setDeleteError(deleteAccountErrorCopy(result.error));
                  })
                  .finally(() => setDeleting(false));
              }} />
            <Button title={t('cancelDeletion')} variant="tertiary"
              onPress={() => { setDeleteStep(0); setTyped(''); setDeletePassword(''); setDeleteError(null); }} />
          </View>
        )}
      </Card>
      <Dialog visible={signOutConfirm} title={t('signOut70D4')}
        body={t('youCanSignBackInAnyTime')}
        confirmLabel={t('signOut')} cancelLabel={t('staySignedIn')}
        onConfirm={() => { void actions.signOut(); setSignOutConfirm(false); nav.exitToWelcome(); }}
        onCancel={() => setSignOutConfirm(false)} />
    </Page>
  );
}

/* ---------------- Legal doc (extra) ---------------- */
export function LegalDocScreen({ nav, doc }: ScreenProps & { doc: 'terms' | 'privacy' }) {
  const docs = useMemo(() => ({
    terms: t('lERIVOPreviewTermsInThisPreviewNo'),
    privacy: t('lERIVOPreviewPrivacyNoteInThisPreview'),
  }), []);
  const remote = useAsync(
    () => (DEMO_MODE
      ? Promise.resolve(null)
      : legalApi.get(doc)),
    [doc],
  );
  return (
    <Page>
      <ScreenHeader title={DEMO_MODE ? (doc === 'terms' ? t('terms') : t('privacy')) : (remote.data?.title ?? (doc === 'terms' ? t('terms') : t('privacy')))}
        onBack={nav.goBack} eyebrow={t('pLAINLANGUAGE')} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={76} height={56} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>{t('shortHonestAndReadableNoFinePrint')}</AppText>
      </Card>
      {DEMO_MODE ? (
        <Card><AppText variant="bodyLarge">{docs[doc]}</AppText></Card>
      ) : remote.loading ? <LoadingList count={2} />
        : remote.error ? <ErrorState message={remote.error} onRetry={remote.retry} />
        : (
          <Card>
            {isDraftLegalVersion(remote.data?.version) ? (
              <Banner tone="warning" icon="document-text-outline" title={t('draftDocument')}
                body={t('thisTextIsAWorkingDraftAnd')} />
            ) : null}
            <AppText variant="bodyLarge">{remote.data?.body}</AppText>
            {remote.data?.version || remote.data?.updatedAt ? (
              <AppText variant="caption" color="tertiary">
                {remote.data.version ? t('version', { v0: remote.data.version }) : ''}
                {remote.data.updatedAt ? t('updated', { v0: formatWhen(remote.data.updatedAt) }) : ''}
              </AppText>
            ) : null}
          </Card>
        )}
    </Page>
  );
}
