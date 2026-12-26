// Audit 46/48/49 learner fixes: age gate, assessment labels, path
// course-awareness, catalog/vocab honesty, cosmetic controls, toasts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ageOnDate, assessmentDescriptionCopy, assessmentResultView, assessmentRuleLines,
  catalogFilterVisibility, clampedStep, courseDisplayCopy, courseIconForLevel,
  dateOfBirthError, formatDateOfBirthInput, formatPlanMoney, honestPlanBenefits, lessonActiveSeconds,
  lessonKindHonesty, lessonListenText, lessonModuleGroups, nextLessonCourseAware, pickActiveCourse,
  pronunciationSet, recommendedCourseRank, REMINDER_TIMES, typedPhraseScore,
  vocabularyDetailView, writingPromptView, writingSubmitGate,
} from '../src/domain/format';
import { strings } from '../src/i18n/strings';
const MOBILE = [path.join(__dirname,'../..'),path.join(__dirname,'../../apps/mobile'),path.join(__dirname,'../../../apps/mobile')]
  .find((d)=>fs.existsSync(path.join(d,'App.tsx'))) ?? path.join(__dirname,'../..');
const read = (rel: string) => fs.readFileSync(path.join(MOBILE, rel), 'utf8');

test('age gate 16+: valid, under-age, invalid calendar, formatting', () => {
  const now = new Date(2026, 11, 26);
  assert.equal(ageOnDate('2010-12-26', now), 16);
  assert.equal(ageOnDate('2010-12-27', now), 15);
  assert.equal(dateOfBirthError('2010-12-26', now), undefined);
  assert.match(dateOfBirthError('2012-01-01', now) ?? '', /16 and over/);
  assert.match(dateOfBirthError('2010-02-30', now) ?? '', /real date/);
  assert.match(dateOfBirthError('', now) ?? '', /date of birth/);
  assert.equal(formatDateOfBirthInput('20080517'), '2008-05-17');
  const auth = read('src/screens/auth.tsx');
  assert.ok(auth.includes('dateOfBirthError(dateOfBirth)'));
  assert.ok(auth.includes("t('ageAttestation')"));
  assert.ok(read('src/data/api.ts').includes('dateOfBirth, ...thisDevice()'));
});

test('H2 level-* assessment never shows generic estimated level', () => {
  const v = assessmentResultView({ typeId: 'level-a1', scorePercent: 100, estimatedLevel: 'C1', scoringNote: 'Open answers are rubric-scored.' });
  assert.equal(v.headline, 'A1 assessment · 100/100');
  assert.equal(v.scoringNote, undefined);
  assert.ok(!v.subline.includes('C1'));
  const low = assessmentResultView({ typeId: 'level-c1', scorePercent: 50, estimatedLevel: 'A2' });
  assert.match(low.headline, /C1 assessment · 50\/100/);
  assert.equal(low.celebrate, false);
  const placement = assessmentResultView({ typeId: 'placement', scorePercent: 80, estimatedLevel: 'B2' });
  assert.match(placement.headline, /Level B2/);
  const screen = read('src/screens/assessment.tsx');
  assert.ok(!screen.includes('Estimated level {result.estimatedLevel}'));
  assert.ok(!screen.includes('14-day retake cooldown'));
});

test('M14 assessment copy per type', () => {
  assert.match(assessmentDescriptionCopy({ id: 'lesson-quiz', description: 'x' }), /fixed practice set/);
  assert.match(assessmentDescriptionCopy({ id: 'skill-check', description: 'x' }), /grammar and vocabulary/);
  const rules = assessmentRuleLines({ id: 'level-b2', timed: false, affectsPath: false, retakePolicy: '', skills: ['grammar'] });
  assert.ok(rules.some((r) => r.includes('Untimed')));
  assert.ok(!rules.some((r) => r.includes('transcript')));
});

const courses = ['A1','A2','B1','B2','C1'].map((level) => ({
  id: `c-${level}`, levelFrom: level,
  lessonIds: Array.from({ length: 12 }, (_, i) => `${level}-${i + 1}`),
}));
const lessons = courses.flatMap((c) => c.lessonIds.map((id) => ({ id, courseId: c.id, level: c.levelFrom })));

test('H1/M9 active course + next lesson follow level/course, all 12', () => {
  assert.equal(pickActiveCourse(courses, [], null, 'B2')?.id, 'c-B2');
  assert.equal(pickActiveCourse(courses, [], 'A1-3', 'B2')?.id, 'c-A1');
  const next = nextLessonCourseAware(lessons, courses, [], { estimatedLevel: 'B2' });
  assert.equal(next?.id, 'B2-1');
  const after = nextLessonCourseAware(lessons, courses, ['B2-1'], { estimatedLevel: 'B2', afterLessonId: 'B2-1' });
  assert.equal(after?.id, 'B2-2');
  const doneCourse = courses[3].lessonIds;
  const afterCourse = nextLessonCourseAware(lessons, courses, doneCourse, { estimatedLevel: 'B2', afterLessonId: 'B2-12' });
  assert.equal(afterCourse?.id, 'C1-1');
  const path_ = read('src/screens/homeLearn.tsx');
  assert.ok(!path_.includes('.slice(0, 8)'), 'journey tidak dipotong 8');
  assert.ok(path_.includes('pickActiveCourse(courses.data'));
});

test('H5 catalog copy, icons, filter visibility, recommended rank', () => {
  const c1 = courseDisplayCopy({ description: 'Desc', outcome: 'Desc', prerequisites: '', levelFrom: 'C1' });
  assert.equal(c1.outcome, '');
  assert.match(c1.prerequisites, /Finish B2 first/);
  const a1 = courseDisplayCopy({ description: 'Desc', outcome: '', prerequisites: '', levelFrom: 'A1' });
  assert.match(a1.prerequisites, /No prerequisites/);
  assert.notEqual(courseIconForLevel('A1', 'book-outline'), courseIconForLevel('C1', 'book-outline'));
  assert.deepEqual(catalogFilterVisibility([
    { topics: [], skills: ['grammar','reading'] }, { topics: [], skills: ['reading','grammar'] },
  ]), { showTopics: false, showSkills: false });
  const rankB2 = recommendedCourseRank({ levelFrom: 'B2', topics: [], title: 'x' }, 'B2', []);
  const rankA1 = recommendedCourseRank({ levelFrom: 'A1', topics: [], title: 'x' }, 'B2', []);
  assert.ok(rankB2 < rankA1);
});

test('H6 vocab detail view', () => {
  const imported = vocabularyDetailView({ definition: 'sopan', translationId: 'sopan', related: [] });
  assert.equal(imported.definitionLabel, 'Arti (Bahasa Indonesia)');
  assert.equal(imported.showGuessCard, false);
  assert.equal(imported.showRelated, false);
  const authored = vocabularyDetailView({ definition: 'Polite.', translationId: 'sopan', related: ['kind'] });
  assert.equal(authored.showGuessCard, true);
  assert.equal(authored.showRelated, true);
});

test('H3/M15 lesson honesty, writing prompt/gate', () => {
  // QA speech 2026-12-26: real API lessons have no transcript field;
  // explanation material is read aloud by TTS and labelled as such.
  assert.match(lessonKindHonesty({ kind: 'listening', blocks: [{ kind: 'explanation', body: 'Numbers help us.' }, { kind: 'question' }] })?.title ?? '', /text-to-speech/);
  assert.match(lessonKindHonesty({ kind: 'listening', blocks: [{ kind: 'question' }] })?.title ?? '', /Transcript/);
  assert.equal(lessonKindHonesty({ kind: 'listening', transcript: 'hi', blocks: [] }), null);
  assert.equal(lessonListenText({ transcript: ' Agent: hello. ', blocks: [{ kind: 'explanation', body: 'body' }] }), 'Agent: hello.');
  assert.equal(lessonListenText({ blocks: [{ kind: 'question', body: '' }, { kind: 'explanation', body: ' Numbers help us. ' }] }), 'Numbers help us.');
  assert.equal(lessonListenText({ blocks: [{ kind: 'question', body: '' }] }), null);
  assert.match(lessonKindHonesty({ kind: 'speaking', blocks: [{ kind: 'question' }] })?.title ?? '', /typed/);
  const longBody = 'x'.repeat(600);
  assert.equal(writingPromptView({ objective: 'Write about your day.', blocks: [{ kind: 'writing', body: longBody }] }), 'Write about your day.');
  assert.match(writingSubmitGate('word '.repeat(12)) ?? '', /different words/);
  assert.equal(writingSubmitGate('I went to the market yesterday and bought fresh bread for my family.'), null);
});

test('M1 pronunciation set + order-aware word match', () => {
  const phrases = Array.from({ length: 100 }, (_, i) => ({ id: String(i), level: ['A1','A2','B1','B2','C1'][Math.floor(i / 20)] }));
  const set = pronunciationSet(phrases, 'B2', 20);
  assert.equal(set.length, 20);
  assert.ok(set.every((p) => p.level === 'B2'));
  assert.equal(typedPhraseScore('I would like tea', 'tea like would I'), 25);
  assert.equal(typedPhraseScore('I would like tea', 'I would like tea'), 100);
  const tutor = read('src/screens/tutor.tsx');
  assert.ok(!tutor.includes('sublabel="clarity"'));
  assert.ok(tutor.includes("t('wordMatch76DC')"));
});

test('M7/M8/L4/L8 plan benefits, measured seconds, reminder times, step clamp', () => {
  assert.ok(honestPlanBenefits(['Core A1 lessons'], 'free').includes('All A1–C1 courses'));
  assert.ok(!honestPlanBenefits(['All courses'], 'premium').includes('All courses'));
  assert.equal(lessonActiveSeconds(0, 90_000, 12), 90);
  assert.equal(lessonActiveSeconds(0, 10_000_000, 12), 1440);
  assert.ok(REMINDER_TIMES.includes('20:30') && REMINDER_TIMES.includes('21:00'));
  assert.equal(clampedStep(9, 6), 5);
  assert.equal(lessonModuleGroups(Array.from({ length: 12 }, (_, i) => i)).length, 4);
});

test('M2/M4/M5/M6/M16 cosmetic + toast honesty in source', () => {
  const profile = read('src/screens/progressProfile.tsx');
  assert.ok(!profile.includes('Audio playback speed'));
  assert.ok(!profile.includes('title="Subtitles"'));
  assert.ok(!profile.includes('title="Lesson recommendations"'));
  const auth = read('src/screens/auth.tsx');
  // Forgot banner only after EMAIL_NOT_CONFIGURED: single occurrence in notConfigured branch
  assert.equal((auth.match(/t\('emailDeliveryIsNotSetUpYet'\)/g) ?? []).length, 1);
  assert.ok(!auth.includes('Sensitive actions are unlocked'));
  assert.ok(auth.includes('authApi.restore()'));
  const ctx = read('src/state/AppContext.tsx');
  assert.ok(ctx.includes('throw e;\n      }\n    },\n    setConsent'));
  assert.ok(read('src/data/httpClient.ts').includes("'Accept-Language': appLanguage"));
});

test('H4 dark surfaces use theme tokens', () => {
  const home = read('src/screens/homeLearn.tsx');
  assert.ok(!home.includes("backgroundColor: isCorrect ? '#DFF7EC'"));
  assert.ok(home.includes('theme.colors.successSoft'));
  const assessment = read('src/screens/assessment.tsx');
  assert.ok(!assessment.includes("backgroundColor: '#F1EBFF'"));
  assert.ok(assessment.includes('theme.colors.lavenderSoft'));
});

test('i18n main surfaces expanded, both languages complete', () => {
  assert.ok(Object.keys(strings.en).length >= 60);
  assert.deepEqual(Object.keys(strings.id).sort(), Object.keys(strings.en).sort());
  assert.equal(strings.id.getStarted, 'Mulai');
  assert.ok(read('src/screens/onboarding.tsx').includes("t('welcomeTitle')"));
  assert.ok(read('src/screens/homeLearn.tsx').includes("t('todaysMission')"));
});

test('QA51 IDR money matches API priceLabel (no $490.00 checkout)', () => {
  assert.equal(formatPlanMoney('IDR', 49000), 'Rp49.000');
  assert.equal(formatPlanMoney('IDR', 399000), 'Rp399.000');
  assert.equal(formatPlanMoney('IDR', 0), 'Rp0');
  const seed = read('src/data/seed.ts');
  assert.ok(seed.includes("priceLabel: 'Rp49.000', amountMinor: 49000, currency: 'IDR'"));
  assert.ok(!seed.includes('$4.99') && !seed.includes('$39.99'));
  assert.ok(read('src/screens/subscription.tsx').includes('formatPlanMoney(plan.currency'));
});
