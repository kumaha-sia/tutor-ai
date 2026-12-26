// Regression tests for the learner design/a11y fixes (docs/bmad/73,
// from audits 69 + 71). Run: npm run test:design73
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { dayShortLabel, scrollHintPlacement } from '../src/domain/format';
import { setCurrentLanguage, tPhrase } from '../src/i18n/strings';
import { darkTheme, lightTheme } from '../src/theme/tokens';

const src = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('69 C1: WritingLesson hooks all sit above the early returns', () => {
  const home = src('src/screens/homeLearn.tsx');
  const screen = home.slice(home.indexOf('export function WritingLessonScreen'));
  const firstReturn = screen.indexOf('if (lesson.loading) return');
  assert.ok(firstReturn > 0);
  for (const hook of ['useRef(Date.now())', 'useState<Record<string, number>>']) {
    const at = screen.indexOf(hook);
    assert.ok(at > 0 && at < firstReturn, `${hook} must be above early returns`);
  }
});

test('69 M1: catalog first viewport is courses — no hero, filters collapsed', () => {
  const home = src('src/screens/homeLearn.tsx');
  const catalog = home.slice(
    home.indexOf('export function CourseCatalogScreen'),
    home.indexOf('export function CourseDetailScreen'),
  );
  assert.doesNotMatch(catalog, /HeroCard/);
  assert.match(catalog, /filtersOpen/);
  assert.match(catalog, /accessibilityState=\{\{ expanded: filtersOpen \}\}/);
});

test('69 M2: pronunciation record CTA is beside Listen, not below the fold', () => {
  const tutor = src('src/screens/tutor.tsx');
  const screen = tutor.slice(tutor.indexOf('export function PronunciationScreen'));
  const listen = screen.indexOf("label={t('speechListenModel')}");
  const record = screen.indexOf("t('speechRecordStart')");
  assert.ok(listen > 0 && record > listen && record - listen < 900,
    'record button must be in the same row block as Listen');
  assert.match(screen, /disabled=\{assessing \|\| !support\.recording\}/);
});

test('69 M5: scroll affordance is a fade above the footer, hidden from SR', () => {
  assert.deepEqual(scrollHintPlacement(0), { bottom: 0, height: 46 });
  assert.equal(scrollHintPlacement(132).bottom, 132);
  const ui = src('src/components/ui.tsx');
  assert.match(ui, /accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/);
  assert.doesNotMatch(ui, /scrollForMoreContent/);
});

test('69 M6 + 71 K1/K2/K10: disabled and toast contrast clear AA', () => {
  const ui = src('src/components/ui.tsx');
  // Disabled drops the gradient instead of fading it.
  assert.match(ui, /const gradient = disabled \? null/);
  assert.doesNotMatch(ui, /opacity: disabled \? 0\.45/);
  assert.ok(contrast(lightTheme.colors.primary, lightTheme.colors.lavenderSoft) >= 4.5);
  assert.ok(contrast(darkTheme.colors.primary, darkTheme.colors.lavenderSoft) >= 4.5);
  // Toast stops: white text >= 4.5:1 at both ends of every kind.
  for (const stop of ['#B42318', '#D92D20', '#3B3BD6', '#7C3AED', '#065F46', '#067647']) {
    assert.ok(contrast('#FFFFFF', stop) >= 4.5, `white on ${stop}`);
  }
  assert.doesNotMatch(ui, /\['#0E9F6E', '#3ED6A4'\]/);
  // Dark gradients carrying white text end no lighter than deep coral.
  for (const grad of [darkTheme.gradients.primary, darkTheme.gradients.hero, darkTheme.gradients.coral]) {
    assert.ok(contrast('#FFFFFF', grad[grad.length - 1]) >= 4.5, grad.join(','));
  }
  // Control border >= 3:1 on the surfaces it sits on.
  assert.ok(contrast(lightTheme.colors.borderControl, '#FFFFFF') >= 3);
  assert.ok(contrast(darkTheme.colors.borderControl, darkTheme.colors.surface) >= 3);
});

test('71 A3: heading roles + web focus moves to the heading', () => {
  const ui = src('src/components/ui.tsx');
  assert.ok((ui.match(/accessibilityRole="header"/g) ?? []).length >= 3);
  const app = src('App.tsx');
  assert.match(app, /querySelector<HTMLElement>\('\[role="heading"\]'\)/);
  assert.match(app, /document\.documentElement\.lang = state\.accessibility\.appLanguage/);
});

test('71 B4: reduced motion seeds from and follows the OS until toggled', () => {
  const ctx = src('src/state/AppContext.tsx');
  assert.match(ctx, /prefers-reduced-motion: reduce/);
  assert.match(ctx, /AccessibilityInfo\.isReduceMotionEnabled/);
  assert.match(ctx, /reduceMotionChanged/);
  assert.match(ctx, /reducedMotionExplicit/);
  const ui = src('src/components/ui.tsx');
  assert.match(ui, /animationType=\{state\.accessibility\.reducedMotion \? 'none' : 'fade'\}/);
  assert.match(ui, /if \(state\.accessibility\.reducedMotion\) return null;/);
});

test('69 M3: product labels localize in ID mode, material stays EN', () => {
  try {
    setCurrentLanguage('id');
    assert.equal(tPhrase('Free Talk'), 'Ngobrol Bebas');
    assert.equal(tPhrase('Open conversation on any topic you like.'),
      'Percakapan terbuka tentang topik apa pun yang kamu suka.');
    assert.equal(tPhrase('Placement test'), 'Tes penempatan');
    assert.equal(tPhrase('300 / month'), '300 / bulan');
    assert.equal(tPhrase('Full sessions'), 'Sesi penuh');
    assert.equal(tPhrase('Fourteen-day streak'), 'Streak empat belas hari');
    assert.equal(tPhrase('How is my level estimated?'), 'Bagaimana levelku diestimasi?');
    assert.equal(tPhrase('This device'), 'Perangkat ini');
    assert.equal(dayShortLabel('Mon'), 'Sen');
    assert.equal(dayShortLabel('Sun'), 'Min');
    setCurrentLanguage('en');
    assert.equal(tPhrase('Free Talk'), 'Free Talk');
    assert.equal(dayShortLabel('Mon'), 'Mon');
  } finally {
    setCurrentLanguage('en');
  }
});

test('69 M7/M11/m1/m2: desktop dedup, quick-practice wrap, min sizes, switch row', () => {
  const app = src('App.tsx');
  assert.match(app, /'tabHome'/);
  assert.doesNotMatch(app, /\['tutor', 'mic-outline', 'Speak'\]/);
  const onboarding = src('src/screens/onboarding.tsx');
  assert.match(onboarding, /desktopPanel/);
  const home = src('src/screens/homeLearn.tsx');
  assert.match(home, /numberOfLines=\{2\} style=\{\{ fontWeight: '800', fontSize: 13\.5/);
  const ui = src('src/components/ui.tsx');
  const nav = src('src/components/BottomNav.tsx');
  assert.doesNotMatch(ui + nav, /fontSize: 10[,}]/);
  assert.match(ui, /accessibilityRole="switch"/);
  assert.match(ui, /accessibilityState=\{\{ checked: value \}\}/);
});
