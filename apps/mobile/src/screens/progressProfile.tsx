// G1–G13 Progress & profile (design system §8G)
import React, { useMemo, useState } from 'react';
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
import { apiRequest } from '../data/httpClient';
import { DataExportResult, errorMessage, userApi } from '../data/api';
import { Platform, Share } from 'react-native';

const formatWhen = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};
import { useTheme } from '../theme/ThemeContext';
import { emailError, formatDate, lessonRoute, ScreenProps, skillLabel } from './shared';

/* ---------------- G1 Progress overview ---------------- */
export function ProgressOverviewScreen({ nav }: ScreenProps) {
  const { state } = useApp();
  const milestones = useAsync(() => repository.listMyMilestones(), []);
  const t = useStrings();
  const { theme } = useTheme();
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('week');
  const bars = period === 'week'
    ? state.progress.weeklyMinutes.map((d) => ({ label: d.day, minutes: d.minutes }))
    : period === 'month'
      ? state.progress.monthlyMinutes.map((w) => ({ label: w.week, minutes: w.minutes }))
      : DEMO_MODE
        ? [
            { label: 'Sep', minutes: 210 }, { label: 'Oct', minutes: 260 },
            { label: 'Nov', minutes: 320 }, { label: 'Dec', minutes: 279 },
          ]
        // API mode has no all-time series; the segment is hidden there
        // instead of relabelling monthly data as all-time.
        : state.progress.monthlyMinutes.map((w) => ({ label: w.week, minutes: w.minutes }));
  const totalMinutes = bars.reduce((sum, b) => sum + b.minutes, 0);
  const skill = (key: string) => state.progress.skills.find((x) => x.skill === key)?.score ?? 0;
  const speaking = state.progress.speakingMinutes;
  return (
    <Page gap={14}>
      <ScreenHeader title="Your Progress" subtitle="Visible growth, honestly labelled."
        right={<IconButton icon="calendar-outline" label="Learning history" onPress={() => nav.navigate({ name: 'LearningHistory' })} />} />

      <Card style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color="secondary">Speaking Time</AppText>
            <AppText variant="metric">{Math.floor(speaking / 60)}h {speaking % 60}m</AppText>
          </View>
          <View style={{
            backgroundColor: theme.colors.mintSoft, borderRadius: 999,
            paddingHorizontal: 12, paddingVertical: 6,
          }}>
            <AppText variant="caption" color="success" style={{ fontWeight: '800' }}>
              {state.progress.speakingGrowthPercent > 0
                ? `+${state.progress.speakingGrowthPercent}%`
                : 'No growth measured yet'}
            </AppText>
          </View>
        </View>
        {state.progress.weeklySpeakingMinutes.some((d) => d.minutes > 0) ? (
          <AreaChart height={116}
            data={state.progress.weeklySpeakingMinutes.map((d) => ({ label: d.day, value: d.minutes }))} />
        ) : (
          <AppText variant="caption" color="tertiary" style={{ paddingVertical: 10 }}>
            No speaking minutes this week yet — your first voice or text session will appear here.
          </AppText>
        )}
        <AppText variant="caption" color="tertiary">
          Level {state.user.estimatedLevel} estimate (not certification) · {state.progress.xp.toLocaleString()} XP · {state.progress.streakDays}-day streak
        </AppText>
      </Card>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Card style={{ flex: 1.15, alignItems: 'center', paddingVertical: 16, paddingHorizontal: 6, gap: 2 }}>
          <AppText variant="label" color="primary">SKILL RADAR</AppText>
          <RadarChart size={144} data={DEMO_MODE ? [
            { label: 'Fluency', value: skill('speaking') + 10 },
            { label: 'Vocabulary', value: skill('vocabulary') + 8 },
            { label: 'Grammar', value: skill('grammar') + 6 },
            { label: 'Confidence', value: skill('pronunciation') + 14 },
            { label: 'Listening', value: skill('listening') + 9 },
          ] : [
            { label: 'Speaking', value: skill('speaking') },
            { label: 'Vocabulary', value: skill('vocabulary') },
            { label: 'Grammar', value: skill('grammar') },
            { label: 'Pronunciation', value: skill('pronunciation') },
            { label: 'Listening', value: skill('listening') },
          ]} />
        </Card>
        <Card style={{ flex: 1, paddingVertical: 16, gap: 13 }}>
          <AppText variant="label" color="coral">AT A GLANCE</AppText>
          {([
            ['calendar-outline', `${state.progress.sessionsThisWeek}`, 'sessions this week'],
            ['text-outline', `${state.progress.wordsLearned}`, 'saved words'],
            ['mic-outline', state.progress.avgScore > 0 ? `${state.progress.avgScore}` : '—', 'average score'],
          ] as const).map(([icon, value, label]) => (
            <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <IconTile icon={icon} size={38} toneKey={label} />
              <View style={{ gap: 0 }}>
                <AppText variant="h4">{value}</AppText>
                <AppText variant="caption" color="secondary">{label}</AppText>
              </View>
            </View>
          ))}
        </Card>
      </View>

      <Card>
        <ListRow icon="clipboard-outline" title="Assessments"
          subtitle="Placement, skill checks, and past results"
          onPress={() => nav.navigate({ name: 'AssessmentCenter' })} />
      </Card>
      <SectionHeader title="Achievements" actionLabel="View all"
        onAction={() => nav.navigate({ name: 'Milestones' })} />
      <Card>
        {milestones.loading ? <LoadingList count={1} />
          : milestones.error ? <ErrorState message={milestones.error} onRetry={milestones.retry} />
          : (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(milestones.data ?? []).slice(0, 4).map((m) => (
                <AchievementBadge key={m.id} icon={m.icon as never} label={m.title}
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

      <Gradient colors={['#4F46E5', '#7C3AED', '#C026D3', '#FF4D3D']} direction="diagonal" decor
        style={{ borderRadius: 32, padding: 22, gap: 13, ...theme.shadows.floating }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="sparkles" size={19} color="#FFB59E" />
          <AppText variant="h3" color="#FFFFFF" style={{ flex: 1 }}>
            {DEMO_MODE || state.progress.speakingGrowthPercent > 0
              ? `You’re speaking ${state.progress.speakingGrowthPercent}% more confidently!`
              : 'Every speaking minute builds confidence!'}
          </AppText>
        </View>
        <Button title="Keep Going" variant="white" size="medium"
          onPress={() => nav.switchTab('tutor')} />
      </Gradient>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <StatCard icon="flame" value={`${state.progress.streakDays}`} label="Day streak" />
        <StatCard icon="book" value={`${state.progress.completedLessonIds.length}`} label="Lessons done" />
        <StatCard icon="trophy" value={`${state.progress.milestonesEarned}`} label="Milestones" />
      </View>
      <SegmentedControl value={period} onChange={setPeriod} options={DEMO_MODE
        ? [
          { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' },
          { value: 'all', label: 'All time' },
        ]
        : [{ value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
      <Card>
        <AppText variant="h4">Learning time — {totalMinutes} minutes</AppText>
        <AppText variant="caption" color="secondary">
          {period === 'week' ? 'This week, minutes per day.' : period === 'month' ? 'This month, minutes per week.' : 'Minutes per month since joining.'}
        </AppText>
        <BarChart height={132} data={bars.map((b) => ({ label: b.label, value: b.minutes }))} />
      </Card>
      <SectionHeader title="Skills" />
      <Card>
        {state.progress.skills.map((sk) => (
          <Pressable key={sk.skill} accessibilityRole="button"
            accessibilityLabel={`${skillLabel(sk.skill)} detail, ${sk.score} of 100`}
            onPress={() => nav.navigate({ name: 'SkillDetail', skill: sk.skill })}
            style={{ minHeight: 48, justifyContent: 'center' }}>
            <SkillBar label={skillLabel(sk.skill)} score={sk.score} />
          </Pressable>
        ))}
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="History" variant="secondary" icon="time-outline" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'LearningHistory' })} />
        <Button title="Milestones" variant="secondary" icon="trophy-outline" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'Milestones' })} />
      </View>
      <AppText variant="caption" color="tertiary">{t('yourProgress')} · measured practice, not a certificate.</AppText>
    </Page>
  );
}

/* ---------------- G2 Skill detail ---------------- */
export function SkillDetailScreen({ nav, skill }: ScreenProps & { skill: string }) {
  const { state } = useApp();
  const { theme } = useTheme();
  const remote = useAsync(
    () => (DEMO_MODE ? Promise.resolve(null) : userApi.skillDetail(skill)),
    [skill],
  );
  const detail = remote.data ?? state.progress.skills.find((s) => s.skill === skill);
  if (!detail) {
    return (
      <Page><ScreenHeader title="Skill" onBack={nav.goBack} />
        <EmptyState icon="stats-chart-outline" title="Skill not found" body="Choose a skill from Progress." />
      </Page>
    );
  }
  const max = Math.max(...detail.trend, 1);
  return (
    <Page footer={(
      <Button title={skill === 'pronunciation' ? 'Practise pronunciation' : skill === 'speaking' ? 'Start Free Talk' : 'Browse lessons'}
        onPress={() => skill === 'pronunciation'
          ? nav.navigate({ name: 'Pronunciation' })
          : skill === 'speaking' ? nav.switchTab('tutor') : nav.switchTab('learn')} />
    )}>
      <ScreenHeader title={skillLabel(skill)} subtitle={`Estimated ${state.user.estimatedLevel} overall`} onBack={nav.goBack} />
      <HeroCard eyebrow={`${skillLabel(skill).toUpperCase()} SCORE`} illustration="coffee" gradient="violet" bubble
        title={`${detail.score} / 100`}
        subtitle={remote.error
          ? 'Showing your last loaded progress — refresh failed.'
          : 'From scored evidence on the server'}>
        <View style={{ alignItems: 'center' }}>
          <CircularProgress value={detail.score} size={100} onDark label={`${detail.score}%`} sublabel={skillLabel(skill)} />
        </View>
      </HeroCard>
      <Card>
        <AppText variant="h4">Recent scored activities</AppText>
        {detail.trend.length >= 2 ? (
          <AreaChart height={148} data={detail.trend.map((value, i) => ({ label: `${i + 1}`, value }))} />
        ) : (
          <AppText variant="caption" color="tertiary" style={{ paddingVertical: 8 }}>
            {detail.trend.length === 1
              ? 'Only one scored activity so far — too early for a trend. The score above is an early estimate from that single activity.'
              : 'No scored activities yet — practise this skill to start building a trend.'}
          </AppText>
        )}
        {detail.trend.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {([[`${detail.trend[0]}`, 'first score'], [`${detail.trend[detail.trend.length - 1]}`, 'latest score'], [`${max}`, 'best score']] as const).map(([value, label]) => (
              <View key={label} style={{ flex: 1, alignItems: 'center', gap: 1 }}>
                <AppText variant="h3">{value}</AppText>
                <AppText variant="caption" color="secondary">{label}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        <AppText variant="caption" color="secondary">
          {detail.trend.length >= 2
            ? (detail.trend[detail.trend.length - 1] >= detail.trend[0]
              ? `Up ${detail.trend[detail.trend.length - 1] - detail.trend[0]} points across your last ${detail.trend.length} scored activities.`
              : 'A dip is normal — short regular practice brings it back.')
            : 'Scores average your scored activities; more practice makes the estimate steadier.'}
        </AppText>
      </Card>
      <Card>
        <AppText variant="h4">Evidence</AppText>
        <AppText color="secondary">{detail.evidence || 'No evidence yet for this skill.'}</AppText>
        <AppText variant="h4">Recommended next step</AppText>
        <AppText color="secondary">{detail.nextStep || 'Start with a short lesson in this skill.'}</AppText>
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
  const icons = { lesson: 'book-outline', voice: 'mic-outline', assessment: 'clipboard-outline', conversation: 'chatbubbles-outline', writing: 'create-outline' } as const;
  return (
    <Page>
      <ScreenHeader title="Learning history" subtitle="Every session, newest first." onBack={nav.goBack} eyebrow="YOUR JOURNEY" />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={78} height={58} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {state.history.length} sessions logged — look how far you have come.
        </AppText>
        <Badge label={`${state.progress.xp} XP`} tone="coral" />
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['all', 'lesson', 'voice', 'conversation', 'assessment', 'writing'] as const).map((f) => (
          <Chip key={f} label={f === 'all' ? 'All' : skillLabel(f)} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {rows.length === 0 ? (
        <EmptyState icon="time-outline" title="Nothing here yet"
          body="Your practice sessions will appear here."
          actionLabel="Start a lesson" onAction={() => nav.switchTab('learn')} />
      ) : rows.map((entry) => {
        const lesson = entry.lessonId ? (lessons.data ?? []).find((l) => l.id === entry.lessonId) : undefined;
        return (
          <Card key={entry.id}
            onPress={lesson ? () => nav.navigate(lessonRoute(lesson)) : undefined}
            accessibilityLabel={entry.title}>
            <ListRow icon={icons[entry.type]} title={entry.title}
              subtitle={`${formatDate(entry.date.slice(0, 10))} · ${entry.durationMinutes} min${entry.scoreLabel ? ` · ${entry.scoreLabel}` : ''}`}
              value={`+${entry.xpEarned} XP`} />
            {lesson ? <AppText variant="caption" color="primary">Tap to review this lesson</AppText> : null}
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
  const next = rows.filter((m) => !m.achieved)
    .sort((a, b) => (b.value / b.target) - (a.value / a.target))[0];
  return (
    <Page>
      <ScreenHeader title="Milestones" subtitle="Encouragement, never pressure." onBack={nav.goBack} />
      {milestones.loading ? <LoadingList />
        : milestones.error ? <ErrorState message={milestones.error} onRetry={milestones.retry} />
        : (
          <>
            {next ? (
              <HeroCard eyebrow="NEXT MILESTONE" illustration="celebrate" gradient="sunset" minHeight={172} bubble={`${next.value}/${next.target}`}
                title={next.title}
                subtitle={`${next.description} You are at ${next.value}/${next.target}.`}>
                <ProgressBar value={(next.value / next.target) * 100} label={`${next.title} progress`} onDark />
              </HeroCard>
            ) : null}
            <SectionHeader title={`Earned (${earned.length})`} />
            {earned.length === 0 ? <AppText color="secondary">Your first milestone is close — keep practising.</AppText>
              : (
                <Card>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 18 }}>
                    {earned.map((m) => (
                      <View key={m.id} style={{ width: '33.33%' }}>
                        <AchievementBadge icon={m.icon as never} label={m.title} earned />
                      </View>
                    ))}
                  </View>
                  <AppText variant="caption" color="secondary" style={{ textAlign: 'center' }}>
                    {earned.length} badge{earned.length === 1 ? '' : 's'} earned — see Coming up below for what is next.
                  </AppText>
                </Card>
              )}
            <SectionHeader title="Coming up" />
            {rows.filter((m) => !m.achieved).map((m) => (
              <Card key={m.id}>
                <ListRow icon={m.icon as never} title={m.title} subtitle={m.description}
                  value={`${m.value}/${m.target}`} />
                <ProgressBar value={(m.value / m.target) * 100} label={`${m.title} progress`} />
              </Card>
            ))}
            <Banner tone="info" title="Gamification is optional"
              body="Streaks and XP encourage practice; missing a day never removes progress or shames you." />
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
      <ScreenHeader title="Profile" subtitle="Account, preferences, and plan."
        right={<IconButton icon="notifications-outline" label="Notifications" badge={unread || undefined}
          onPress={() => nav.navigate({ name: 'Notifications' })} />} />
      <HeroCard eyebrow="YOUR PROFILE" illustration="coffee" minHeight={176} bubble
        title={state.user.name} subtitle={state.user.email}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Badge label={`Est. ${state.user.estimatedLevel}`} tone="white" />
          <Badge label={state.subscription.planId === 'free' ? 'Free plan' : DEMO_MODE ? 'Pro (demo)' : 'Pro'} tone="white" />
          <Badge label={`🔥 ${state.progress.streakDays}-day streak`} tone="white" />
          <Badge label={`${state.progress.xp} XP`} tone="white" />
        </View>
        <AppText variant="caption" color="#EDE9FF">
          Goal: {state.onboarding.goals.length ? `${state.onboarding.goals.length} selected` : 'not set yet'} ·
          {' '}{state.learningPrefs.dailyGoalMinutes} min/day
        </AppText>
      </HeroCard>
      <Card>
        <ListRow icon="person-outline" title="Edit profile" subtitle="Name, email, locale, goals"
          onPress={() => nav.navigate({ name: 'EditProfile' })} />
        <Divider />
        <ListRow icon="options-outline" title="Learning preferences" subtitle="Daily goal, topics, accent, corrections"
          onPress={() => nav.navigate({ name: 'LearningPreferences' })} />
        <Divider />
        <ListRow icon="contrast-outline" title="Appearance" subtitle={`Theme: ${state.themeMode}`}
          onPress={() => nav.navigate({ name: 'Appearance' })} />
        <Divider />
        <ListRow icon="accessibility-outline" title="Language and accessibility"
          subtitle={`${state.accessibility.appLanguage === 'id' ? 'Bahasa Indonesia' : 'English'} · text ${Math.round(state.accessibility.textScale * 100)}%`}
          onPress={() => nav.navigate({ name: 'LanguageAccessibility' })} />
        <Divider />
        <ListRow icon="notifications-outline" title="Notifications"
          subtitle={state.notificationPrefs.reminders ? `Reminders at ${state.notificationPrefs.reminderTime}` : 'Reminders off'}
          onPress={() => nav.navigate({ name: 'Notifications' })} />
      </Card>
      <Card>
        <ListRow icon="ribbon-outline" title="Subscription"
          subtitle={state.subscription.planId === 'free' ? 'Free plan' : `${state.subscription.planId} · ${state.subscription.status}`}
          onPress={() => nav.navigate({ name: 'SubscriptionManage' })} />
        <Divider />
        <ListRow icon="pie-chart-outline" title="Usage and quota"
          subtitle={`${state.subscription.usage.voiceMinutesUsed}/${state.subscription.usage.voiceMinutesLimit} voice minutes · ${state.subscription.usage.textMessagesUsedToday ?? 0}/${state.subscription.usage.textMessagesLimitPerDay ?? 0} texts today`}
          onPress={() => nav.navigate({ name: 'UsageQuota' })} />
        <Divider />
        <ListRow icon="shield-checkmark-outline" title="Privacy and data" subtitle="Consent, export, deletion"
          onPress={() => nav.navigate({ name: 'PrivacyData' })} />
        <Divider />
        <ListRow icon="lock-closed-outline" title="Session and security" subtitle="Devices and sign-out"
          onPress={() => nav.navigate({ name: 'SessionSecurity' })} />
        <Divider />
        <ListRow icon="help-circle-outline" title="Help and support" subtitle="FAQ, contact, legal"
          onPress={() => nav.navigate({ name: 'HelpSupport' })} />
      </Card>
      <Button title="Sign out or delete account" variant="secondary"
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
      name: name.trim().length < 2 ? 'Enter your name.' : undefined,
      email: emailError(email),
    };
    setErrors(next);
    if (next.name || next.email) return;
    setSaving(true);
    const patch = {
      name: name.trim(), email: email.trim().toLowerCase(), locale,
      avatarInitials: name.trim().split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
    };
    if (DEMO_MODE) {
      setTimeout(() => {
        setSaving(false);
        void actions.updateUser(patch);
        actions.showToast('Profile saved.');
        nav.goBack();
      }, 550);
      return;
    }
    actions.updateUser(patch)
      .then(() => { actions.showToast('Profile saved.'); nav.goBack(); })
      .catch((e) => setErrors({ email: errorMessage(e, 'Profile could not be saved.') }))
      .finally(() => setSaving(false));
  };
  return (
    <Page footer={<Button title="Save changes" loading={saving} onPress={save} />}>
      <ScreenHeader title="Edit profile" subtitle="Changes apply across the app immediately." onBack={nav.goBack} />
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
          <Avatar initials={name.trim().split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '—'} size={84} />
          <Illustration variant="cloud" width={86} height={64} radius={18} bubble />
        </View>
        <AppText variant="h4">{name.trim() || 'Your name'}</AppText>
        <AppText variant="caption" color="tertiary">Avatar uses your initials.</AppText>
      </Card>
      <Field label="Full name" value={name} onChangeText={setName} error={errors.name} autoComplete="name" />
      <Field label="Email address" value={email} onChangeText={setEmail} error={errors.email}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email"
        hint={DEMO_MODE ? 'Changing email requires re-verification in production.' : 'Email cannot be changed in this build yet; name and locale save to your account.'} />
      <SectionHeader title="Locale" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['en-US', 'en-GB', 'id-ID'].map((l) => (
          <Chip key={l} label={l} selected={locale === l} onPress={() => setLocale(l)} />
        ))}
      </View>
      <SectionHeader title="Learning goals" />
      <Card>
        <AppText color="secondary">
          {state.onboarding.goals.length
            ? `${state.onboarding.goals.length} goal(s) selected during onboarding.`
            : 'No onboarding goals yet.'}
        </AppText>
        <Button title="Review goals" variant="secondary" size="medium"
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
      <ScreenHeader title="Learning preferences" subtitle="Applied to your path and tutor immediately." onBack={nav.goBack} eyebrow="MAKE IT YOURS" />
      <HeroCard eyebrow="YOUR RHYTHM" illustration="travel" gradient="sunset" minHeight={172} bubble
        title={`${prefs.dailyGoalMinutes} minutes a day`}
        subtitle={`${prefs.topics.length} topics · ${prefs.targetAccent} accent · ${prefs.correctionStyle} corrections`} />
      <SectionHeader title="Daily goal" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[5, 10, 15, 20, 30].map((minutes) => (
          <Chip key={minutes} label={`${minutes} min`} selected={prefs.dailyGoalMinutes === minutes}
            onPress={() => { actions.setLearningPrefs({ dailyGoalMinutes: minutes }); actions.showToast(`Daily goal set to ${minutes} minutes.`); }} />
        ))}
      </View>
      <SectionHeader title="Preferred topics" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {topics.map((topic) => (
          <Chip key={topic} label={topic} selected={prefs.topics.includes(topic)}
            onPress={() => actions.setLearningPrefs({
              topics: prefs.topics.includes(topic) ? prefs.topics.filter((t) => t !== topic) : [...prefs.topics, topic],
            })} />
        ))}
      </View>
      <SectionHeader title="Target accent" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {['American', 'British', 'Australian'].map((accent) => (
          <Chip key={accent} label={accent} selected={prefs.targetAccent === accent}
            onPress={() => actions.setLearningPrefs({ targetAccent: accent })} />
        ))}
      </View>
      <SectionHeader title="Correction style" />
      {(['gentle', 'balanced', 'detailed'] as const).map((style) => (
        <ChoiceRow key={style} title={style[0].toUpperCase() + style.slice(1)}
          subtitle={style === 'gentle' ? 'One key fix at a time.' : style === 'balanced' ? 'Fix plus explanation.' : 'Fix, explanation, alternatives.'}
          selected={prefs.correctionStyle === style}
          onPress={() => actions.setLearningPrefs({ correctionStyle: style })} />
      ))}
      <SectionHeader title="Difficulty" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((level) => (
          <Chip key={level} label={level} selected={prefs.difficulty === level}
            onPress={() => actions.setLearningPrefs({ difficulty: level })} />
        ))}
      </View>
      <SectionHeader title="Reminder schedule" />
      <Card>
        <ListRow icon="notifications-outline" title="Daily reminder"
          subtitle={state.notificationPrefs.reminders ? `At ${state.notificationPrefs.reminderTime}` : 'Off'}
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
    actions.showToast(`Theme: ${mode}. Applied immediately.`, 'info');
  };
  return (
    <Page>
      <ScreenHeader title="Appearance" subtitle="Applies immediately to every screen." onBack={nav.goBack} />
      {([
        { mode: 'system' as const, title: 'System', subtitle: 'Follow your device setting.', icon: 'phone-portrait-outline' as const },
        { mode: 'light' as const, title: 'Light', subtitle: 'Warm ivory, violet and coral.', icon: 'sunny-outline' as const },
        { mode: 'dark' as const, title: 'Dark', subtitle: 'Navy ink with glowing violet-coral.', icon: 'moon-outline' as const },
      ]).map((opt) => (
        <ChoiceRow key={opt.mode} title={opt.title} subtitle={opt.subtitle} icon={opt.icon}
          selected={state.themeMode === opt.mode} onPress={() => choose(opt.mode)} />
      ))}
      <SectionHeader title="Preview" />
      <HeroCard eyebrow={`PREVIEW · ${theme.mode.toUpperCase()}`} illustration="coffee" minHeight={176} bubble
        title="Order your favorite coffee"
        subtitle="Warm ivory, violet and coral — in light or navy-ink dark.">
        <ProgressBar value={68} label="Preview progress" onDark />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Badge label="B1" tone="white" /><Badge label="Saved" tone="white" /><Badge label="Review" tone="white" />
        </View>
        <Button title="Primary action" variant="white" size="medium" onPress={() => actions.showToast('Preview only.', 'info')} />
      </HeroCard>
      <Card>
        <AppText variant="h4">Palette</AppText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {['#3B3BD6', '#7C3AED', '#FF4D3D', '#FFB59E', '#DDD6FE', '#FFF3E4'].map((c) => (
            <View key={c} accessible accessibilityLabel={`Colour ${c}`}
              style={{ flex: 1, height: 44, borderRadius: 14, backgroundColor: c, borderWidth: 1, borderColor: theme.colors.border }} />
          ))}
        </View>
        <Gradient colors={theme.gradients.primary} direction="diagonal"
          style={{ height: 18, borderRadius: 999 }} />
      </Card>
      <AppText variant="caption" color="tertiary">
        {DEMO_MODE
          ? 'Preference is kept in memory in this demo and resets on restart.'
          : 'Preference saves to your account and applies on restart.'}
      </AppText>
    </Page>
  );
}

/* ---------------- G9 Language & accessibility ---------------- */
export function LanguageAccessibilityScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const a11y = state.accessibility;
  return (
    <Page>
      <ScreenHeader title="Language and accessibility" subtitle="Make LERIVO comfortable to use." onBack={nav.goBack} eyebrow="COMFORT FIRST" />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={78} height={58} radius={18} bubble="Your way" />
        <AppText color="secondary" style={{ flex: 1 }}>Big text, captions, calm motion — learning should fit you, not the other way round.</AppText>
      </Card>
      <SectionHeader title="App language" />
      <ChoiceRow title="English" subtitle="Full UI language." selected={a11y.appLanguage === 'en'}
        onPress={() => actions.setAccessibility({ appLanguage: 'en' })} />
      <ChoiceRow title="Bahasa Indonesia" subtitle="Navigation and key headings; remaining strings stay English for now."
        selected={a11y.appLanguage === 'id'}
        onPress={() => actions.setAccessibility({ appLanguage: 'id' })} />
      <SectionHeader title="Learning language" />
      <ChoiceRow title="English" subtitle="The language you are learning." selected
        onPress={() => actions.showToast('English is the learning language in this build.', 'info')} />
      <SectionHeader title="Text size" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[{ label: '90%', value: 0.9 }, { label: '100%', value: 1 }, { label: '115%', value: 1.15 }, { label: '130%', value: 1.3 }].map((opt) => (
          <Chip key={opt.value} label={opt.label} selected={a11y.textScale === opt.value}
            onPress={() => actions.setAccessibility({ textScale: opt.value })} />
        ))}
      </View>
      <Card>
        <AppText variant="h4">Text preview</AppText>
        <AppText color="secondary">This paragraph scales with your setting across the app.</AppText>
      </Card>
      <Card>
        <SwitchRow title="Subtitles" subtitle="Show subtitles on learning media."
          value={a11y.subtitles} onValueChange={(v) => actions.setAccessibility({ subtitles: v })} />
        <Divider />
        <SwitchRow title="Captions and transcripts" subtitle="Show transcripts by default in listening and voice."
          value={a11y.captions} onValueChange={(v) => actions.setAccessibility({ captions: v })} />
        <Divider />
        <SwitchRow title="Reduced motion" subtitle="Calm waveform and loading animations."
          value={a11y.reducedMotion} onValueChange={(v) => actions.setAccessibility({ reducedMotion: v })} />
      </Card>
      <SectionHeader title="Audio playback speed" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[0.75, 1, 1.25].map((speed) => (
          <Chip key={speed} label={`${speed}×`} selected={a11y.audioSpeed === speed}
            onPress={() => actions.setAccessibility({ audioSpeed: speed })} />
        ))}
      </View>
      <Banner tone="info" title="Accessibility baseline"
        body="44dp minimum touch targets, labelled controls, status never by colour alone, and dynamic text scaling." />
    </Page>
  );
}

/* ---------------- G10 Notifications ---------------- */
export function NotificationsScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const prefs = state.notificationPrefs;
  const [tab, setTab] = useState<'inbox' | 'settings'>('inbox');
  const icons = { reminder: 'alarm-outline', recommendation: 'sparkles-outline', subscription: 'ribbon-outline', product: 'megaphone-outline' } as const;
  return (
    <Page>
      <ScreenHeader title="Notifications" subtitle="Gentle nudges, under your control." onBack={nav.goBack}
        right={tab === 'inbox' && state.notifications.some((n) => !n.read) ? (
          <Button title="Mark read" size="small" variant="secondary" onPress={actions.markAllNotificationsRead} />
        ) : undefined} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={76} height={56} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>
          {state.notifications.filter((n) => !n.read).length} unread — gentle nudges only, never spam.
        </AppText>
        <Badge label={`${state.progress.streakDays}-day streak`} tone="coral" />
      </Card>
      <SegmentedControl value={tab} onChange={setTab} options={[
        { value: 'inbox', label: `Inbox (${state.notifications.filter((n) => !n.read).length})` },
        { value: 'settings', label: 'Settings' },
      ]} />
      {tab === 'inbox' ? (
        state.notifications.length === 0 ? (
          <EmptyState icon="notifications-off-outline" title="No notifications"
            body="Reminders and recommendations will appear here." />
        ) : state.notifications.map((n) => (
          <Card key={n.id} onPress={() => actions.markNotificationRead(n.id)}
            accessibilityLabel={`${n.title}${n.read ? '' : ', unread'}`}>
            <ListRow icon={icons[n.kind]} title={n.title} subtitle={`${n.body}\n${DEMO_MODE ? n.at : formatWhen(n.at)}`}
              right={n.read ? undefined : <Badge label="New" />} />
          </Card>
        ))
      ) : (
        <Card>
          <SwitchRow title="Learning reminders" subtitle="Daily goal nudges."
            value={prefs.reminders} onValueChange={(v) => actions.setNotificationPrefs({ reminders: v })} />
          <Divider />
          <SwitchRow title="Lesson recommendations" subtitle="When new content matches your goals."
            value={prefs.recommendations} onValueChange={(v) => actions.setNotificationPrefs({ recommendations: v })} />
          <Divider />
          <SwitchRow title="Subscription notices" subtitle="Renewals, receipts, quota warnings."
            value={prefs.subscription} onValueChange={(v) => actions.setNotificationPrefs({ subscription: v })} />
          <Divider />
          <SwitchRow title="Product updates (marketing)" subtitle="Separate opt-in. Off by default."
            value={prefs.productUpdates} onValueChange={(v) => actions.setNotificationPrefs({ productUpdates: v })} />
          <Divider />
          <AppText variant="bodyMedium">Reminder time</AppText>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {['07:00', '08:00', '12:30', '19:00', '20:30'].map((time) => (
              <Chip key={time} label={time} selected={prefs.reminderTime === time}
                onPress={() => actions.setNotificationPrefs({ reminderTime: time })} />
            ))}
          </View>
          <AppText variant="caption" color="tertiary">
            {DEMO_MODE
              ? 'Demo preferences only — no OS permission or push delivery in this build.'
              : 'Preferences save to your account. Push delivery is not connected yet.'}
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
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const privacy = state.privacy;
  const exportData = () => {
    if (!DEMO_MODE) {
      setExportReady(null); setExportDone(false); setExportConfirm(true);
      return;
    }
    const summary = [
      `Name: ${state.user.name}`, `Email: ${state.user.email}`,
      `Estimated level: ${state.user.estimatedLevel}`, `XP: ${state.progress.xp}`,
      `Lessons completed: ${state.progress.completedLessonIds.length}`,
      `Saved words: ${state.savedVocabularyIds.length}`,
      `Conversations: ${state.conversations.length}`, `History entries: ${state.history.length}`,
      `Plan: ${state.subscription.planId}`,
    ].join('\n');
    setExported(summary);
    actions.showToast('Export prepared below (demo).');
  };
  return (
    <Page>
      <ScreenHeader title="Privacy and data" subtitle="Your data, your controls." onBack={nav.goBack} eyebrow="TRUST & SAFETY" />
      <HeroCard eyebrow="YOUR DATA, YOUR RULES" illustration="cloud" gradient="violet" minHeight={172} bubble="Safe with us"
        title="Private by default"
        subtitle="Consent is granular, export is one tap, and deletion is real." />
      <Card>
        <SwitchRow title="AI processing consent" subtitle="Allow AI feedback on your practice (required for tutor text and writing feedback)."
          value={privacy.aiProcessingConsent}
          onValueChange={(v) => void actions.setAiProcessingConsent(v)} />
        <Divider />
        <SwitchRow title="Analytics consent" subtitle="Anonymous usage analytics. Off by default."
          value={privacy.analyticsConsent}
          onValueChange={(v) => {
            actions.setPrivacy({ analyticsConsent: v });
            if (!DEMO_MODE) {
              userApi.recordConsent('analytics', v).catch((e) =>
                actions.showToast(`Analytics consent not saved: ${errorMessage(e)}`, 'error'));
            }
          }} />
        <Divider />
        <SwitchRow title="Marketing consent" subtitle="Product update emails. Separate opt-in."
          value={privacy.marketingConsent}
          onValueChange={(v) => {
            actions.setPrivacy({ marketingConsent: v });
            if (!DEMO_MODE) {
              userApi.recordConsent('marketing', v).catch((e) =>
                actions.showToast(`Marketing consent not saved: ${errorMessage(e)}`, 'error'));
            }
          }} />
      </Card>
      <SectionHeader title="Audio retention" />
      <Banner tone="info" icon="mic-outline" title="Audio is not stored"
        body={DEMO_MODE
          ? 'This demo captures no audio at all.'
          : 'Voice sessions stream to the provider for the reply; LERIVO keeps the transcript and summary with your account, not the recording. There is no replay, so there is nothing to retain.'} />
      <ChoiceRow title="Session only" subtitle="The only mode today: audio is processed live and not kept."
        selected onPress={() => undefined} />
      <Card>
        <ListRow icon="document-text-outline" title={DEMO_MODE ? 'Privacy policy (demo)' : 'Privacy policy'} onPress={() => nav.navigate({ name: 'LegalDoc', doc: 'privacy' })} />
        <Divider />
        <ListRow icon="download-outline" title="Export my data" subtitle={DEMO_MODE ? 'Prepare a summary of your demo data' : 'Password required; one-time download'} onPress={exportData} />
      </Card>
      {exportReady && !exportDone ? (
        <Banner tone="success" title="Export ready"
          body={`One-time download${exportReady.expiresAt ? `, expires ${new Date(exportReady.expiresAt).toLocaleTimeString()}` : ''}.`}
          actionLabel={exporting ? 'Downloading…' : 'Download now'}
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
                  await Share.share({ title: 'LERIVO data export', message: bundle });
                }
                setExportDone(true);
                actions.showToast('Data export downloaded.');
              } catch (e) {
                actions.showToast(errorMessage(e, 'Download failed — request a new export.'), 'error');
                setExportReady(null);
              } finally {
                setExporting(false);
              }
            })();
          }} />
      ) : null}
      {exportDone ? (
        <Banner tone="success" title="Export downloaded"
          body="Keep the file somewhere safe — it contains your learning data." />
      ) : null}
      {exported ? (
        <Card>
          <AppText variant="h4">Your data export (demo)</AppText>
          <AppText color="secondary">{exported}</AppText>
        </Card>
      ) : null}
      <Button title="Delete my data" variant="destructive" onPress={() => setDeleteConfirm(true)} />
      <Dialog visible={exportConfirm} title="Download your data?"
        body="Enter your password. The server prepares a one-time download of your learning data."
        confirmLabel={exporting ? 'Preparing…' : 'Prepare export'} cancelLabel="Cancel"
        onConfirm={() => {
          if (!exportPassword) {
            actions.showToast('Enter your password to continue.', 'error');
            return;
          }
          setExporting(true);
          actions.requestDataExport(exportPassword)
            .then((result) => {
              setExportConfirm(false);
              setExportPassword('');
              if (result) setExportReady(result);
            })
            .finally(() => setExporting(false));
        }}
        onCancel={() => setExportConfirm(false)}>
        <Field label="Password" value={exportPassword} onChangeText={setExportPassword}
          placeholder="Your account password" secure autoComplete="password" />
      </Dialog>
      <Dialog visible={deleteConfirm} title={DEMO_MODE ? 'Delete demo data?' : 'Delete your account?'}
        body={DEMO_MODE
          ? 'Progress, history, saved words, and preferences in this demo session will be reset. This cannot be undone.'
          : 'Your account and learning data will be deleted on the server. This cannot be undone. Enter your password to confirm.'}
        confirmLabel="Delete data" cancelLabel="Keep data" destructive
        onConfirm={() => {
          void actions.deleteAccountData(DEMO_MODE ? undefined : deletePassword).then((ok) => {
            if (ok) { setDeleteConfirm(false); nav.exitToWelcome(); }
          });
        }}
        onCancel={() => setDeleteConfirm(false)}>
        {!DEMO_MODE ? (
          <Field label="Password" value={deletePassword} onChangeText={setDeletePassword}
            secure placeholder="Your password" />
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
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const filtered = (faqs.data ?? []).filter((f) =>
    !query || `${f.question} ${f.answer} ${f.category}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page>
      <ScreenHeader title="Help and support" subtitle="Answers first, humans when needed." onBack={nav.goBack} eyebrow="WE’RE HERE" />
      <HeroCard eyebrow="NEED A HAND?" illustration="reading" gradient="sunset" minHeight={168} bubble="Ask away"
        title="How can Leri help?"
        subtitle="Search answers below or message the team." />
      <Field label="Search help" value={query} onChangeText={setQuery} placeholder="e.g. cancel, microphone, level" />
      {faqs.loading ? <LoadingList count={2} />
        : faqs.error ? <ErrorState message={faqs.error} onRetry={faqs.retry} />
        : filtered.length === 0 ? (
          <EmptyState icon="help-circle-outline" title="No matching answers"
            body="Try different words, or send us a message below." />
        ) : filtered.map((faq) => (
          <Card key={faq.id} onPress={() => setOpenId(openId === faq.id ? null : faq.id)}
            accessibilityLabel={faq.question}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconTile icon="help-circle-outline" size={44} toneKey={faq.category} />
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="bodyMedium">{faq.question}</AppText>
                <Badge label={faq.category} tone="info" />
              </View>
              <Ionicons name={openId === faq.id ? 'chevron-up' : 'chevron-down'} size={18} color="#A49EC2" />
            </View>
            {openId === faq.id ? <AppText color="secondary">{faq.answer}</AppText> : null}
          </Card>
        ))}
      <SectionHeader title="Contact support" />
      {sent ? (
        <Banner tone="success" title="Message received"
          body={DEMO_MODE
            ? 'This demo does not send support messages.'
            : 'Your message is stored for the support team, who reply by email.'} />
      ) : (
        <Card>
          <Field label="Your message" value={message} onChangeText={setMessage} multiline
            placeholder="Describe the issue…" />
          <Button title="Send message" loading={sending} disabled={message.trim().length < 5}
            onPress={() => {
              setSending(true);
              actions.sendSupportMessage(message.trim())
                .then((ok) => { if (ok || DEMO_MODE) { setSent(true); setMessage(''); } })
                .finally(() => setSending(false));
            }} />
        </Card>
      )}
      <Card>
        <ListRow icon="flag-outline" title="Report a content issue" subtitle="Lessons, words, examples"
          onPress={() => {
            if (DEMO_MODE) { actions.showToast('Content report noted (demo).', 'info'); return; }
            void actions.sendSupportMessage('Report a content issue: please review lesson/word content I flagged from Help.')
              .then((ok) => { if (ok) actions.showToast('Report sent to the support team.'); });
          }} />
        <Divider />
        <ListRow icon="chatbubble-ellipses-outline" title="Report AI feedback" subtitle="Incorrect or unhelpful correction"
          onPress={() => {
            if (DEMO_MODE) { actions.showToast('Feedback report noted (demo).', 'info'); return; }
            void actions.sendSupportMessage('Report AI feedback: an incorrect or unhelpful correction from a tutor conversation.')
              .then((ok) => { if (ok) actions.showToast('Report sent to the support team.'); });
          }} />
        <Divider />
        <ListRow icon="document-text-outline" title={DEMO_MODE ? 'Terms (demo)' : 'Terms'} onPress={() => nav.navigate({ name: 'LegalDoc', doc: 'terms' })} />
        <Divider />
        <ListRow icon="shield-checkmark-outline" title={DEMO_MODE ? 'Privacy (demo)' : 'Privacy'} onPress={() => nav.navigate({ name: 'LegalDoc', doc: 'privacy' })} />
      </Card>
      {DEMO_MODE ? (
        <>
          <SectionHeader title="Demo controls" />
          <Card>
            <SwitchRow title="Simulate offline" subtitle="See loading, error, and retry states across the app."
              value={state.offline} onValueChange={(v) => actions.setOffline(v)} />
            <Divider />
            <ListRow icon="refresh-outline" title="Reset demo data" subtitle="Restore the original sample state"
              onPress={() => { actions.resetDemo(); actions.showToast('Demo data reset.', 'info'); }} />
            <AppText variant="caption" color="tertiary">LERIVO demo · version 2.0.0</AppText>
          </Card>
        </>
      ) : (
        <>
          <SectionHeader title="Connection" />
          <Card>
            <ListRow icon="refresh-outline" title="Refresh my data" subtitle="Reload profile, progress, and plan from the server"
              onPress={() => actions.resetDemo()} />
            <AppText variant="caption" color="tertiary">
              {state.offline ? 'You appear to be offline. Data shown is the last loaded from the server.' : 'Connected to the LERIVO API.'}
              {' '}LERIVO · version 2.0.0
            </AppText>
          </Card>
        </>
      )}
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
  return (
    <Page>
      <ScreenHeader title="Sign out / delete account" subtitle="Deliberate, reversible where possible." onBack={nav.goBack} eyebrow="ACCOUNT" />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={84} height={62} radius={18} bubble="See you soon" />
        <AppText color="secondary" style={{ flex: 1 }}>
          {DEMO_MODE
            ? 'Signing out keeps your progress in this demo session. Deletion is permanent — take your time.'
            : 'Signing out keeps your progress on the server. Deletion is permanent — take your time.'}
        </AppText>
      </Card>
      <Card>
        <AppText variant="h4">Sign out</AppText>
        <AppText color="secondary">
          Signed in as {state.session.email ?? state.user.email}. {DEMO_MODE
            ? 'Progress stays in this demo session; signing back in restores it.'
            : 'Progress stays on the server; signing back in restores it.'}
        </AppText>
        <Button title="Sign out" variant="secondary" onPress={() => setSignOutConfirm(true)} />
      </Card>
      <Card>
        <AppText variant="h4" color="danger">Delete account</AppText>
        <AppText color="secondary">
          Permanently deletes your profile, progress, history, saved words, and subscription{DEMO_MODE ? ' in production' : ''}.
          This cannot be undone. {DEMO_MODE ? 'Reauthentication is required.' : 'Your password is required.'}
        </AppText>
        {deleteStep === 0 ? (
          <Button title="Start account deletion" variant="destructive" onPress={() => setDeleteStep(1)} />
        ) : (
          <View style={{ gap: 12 }}>
            <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped}
              autoCapitalize="characters" placeholder="DELETE" />
            {!DEMO_MODE ? (
              <Field label="Password" value={deletePassword} onChangeText={setDeletePassword}
                secure placeholder="Your password" />
            ) : null}
            <Button title={DEMO_MODE ? 'Permanently delete (demo)' : 'Permanently delete'} variant="destructive"
              disabled={typed !== 'DELETE' || (!DEMO_MODE && !deletePassword)}
              onPress={() => {
                void actions.deleteAccountData(DEMO_MODE ? undefined : deletePassword).then((ok) => {
                  if (ok) nav.exitToWelcome();
                });
              }} />
            <Button title="Cancel deletion" variant="tertiary"
              onPress={() => { setDeleteStep(0); setTyped(''); }} />
          </View>
        )}
      </Card>
      <Dialog visible={signOutConfirm} title="Sign out?"
        body={DEMO_MODE ? 'You can sign back in with the demo account any time.' : 'You can sign back in any time; your progress stays on the server.'}
        confirmLabel="Sign out" cancelLabel="Stay signed in"
        onConfirm={() => { void actions.signOut(); setSignOutConfirm(false); nav.exitToWelcome(); }}
        onCancel={() => setSignOutConfirm(false)} />
    </Page>
  );
}

/* ---------------- Legal doc (extra) ---------------- */
export function LegalDocScreen({ nav, doc }: ScreenProps & { doc: 'terms' | 'privacy' }) {
  const docs = useMemo(() => ({
    terms: 'LERIVO demo terms. This build is a local UI demonstration: no account is created on a server, no payment is processed, and sample prices are not an offer. Production terms must be published before release.',
    privacy: 'LERIVO demo privacy note. In this build, everything you enter stays in memory on this device and is cleared when the app restarts. Production privacy policy, audio retention, and AI processing disclosures must be finalized before release.',
  }), []);
  const remote = useAsync(
    () => (DEMO_MODE
      ? Promise.resolve(null)
      : apiRequest<{ version?: string; title?: string; body: string; updatedAt?: string }>(`/legal/${doc}`)),
    [doc],
  );
  return (
    <Page>
      <ScreenHeader title={DEMO_MODE ? (doc === 'terms' ? 'Terms (demo)' : 'Privacy (demo)') : (remote.data?.title ?? (doc === 'terms' ? 'Terms' : 'Privacy'))}
        onBack={nav.goBack} eyebrow="PLAIN LANGUAGE" />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={76} height={56} radius={18} />
        <AppText color="secondary" style={{ flex: 1 }}>Short, honest, and readable — no fine-print games.</AppText>
      </Card>
      {DEMO_MODE ? (
        <Card><AppText variant="bodyLarge">{docs[doc]}</AppText></Card>
      ) : remote.loading ? <LoadingList count={2} />
        : remote.error ? <ErrorState message={remote.error} onRetry={remote.retry} />
        : (
          <Card>
            {remote.data?.version?.includes('draft') ? (
              <Banner tone="warning" icon="document-text-outline" title="Draft document"
                body="This text is a working draft and not the final published version." />
            ) : null}
            <AppText variant="bodyLarge">{remote.data?.body}</AppText>
            {remote.data?.version || remote.data?.updatedAt ? (
              <AppText variant="caption" color="tertiary">
                {remote.data.version ? `Version ${remote.data.version}` : ''}
                {remote.data.updatedAt ? ` · Updated ${formatWhen(remote.data.updatedAt)}` : ''}
              </AppText>
            ) : null}
          </Card>
        )}
    </Page>
  );
}
