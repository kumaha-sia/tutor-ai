// Capture all 64 LERIVO screens (light) + 12 dark via the web preview
// deep links (?screen=<RouteName>&theme=dark) and build contact sheets.
// Usage:
//   npx expo export --platform web --output-dir /tmp/lerivo-web
//   node docs/screenshots/capture.mjs /tmp/lerivo-web
// Playwright is resolved from local node_modules when present, else from
// PLAYWRIGHT_PATH, else the shared muse-lab checkout on this VM.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = process.argv[2] || '/tmp/lerivo-web';
const allDir = path.join(here, 'all');
fs.mkdirSync(allDir, { recursive: true });

const SCREENS = [
  ['A1', 'Splash'], ['A2', 'Welcome'], ['A3', 'OnboardingGoal'],
  ['A4', 'OnboardingExperience'], ['A5', 'OnboardingDaily'],
  ['A6', 'OnboardingInterests'], ['A7', 'OnboardingPlan'],
  ['A8', 'OnboardingNotifications'], ['A9', 'OnboardingMicrophone'],
  ['B1', 'SignIn'], ['B2', 'CreateAccount'], ['B3', 'VerifyEmail'],
  ['B4', 'ForgotPassword'], ['B5', 'ResetPassword'], ['B6', 'SocialSignIn'],
  ['B7', 'SessionSecurity'],
  ['C1', 'Home'], ['C2', 'LearningPath'], ['C3', 'CourseCatalog'],
  ['C4', 'CourseDetail'], ['C5', 'LessonOverview'], ['C6', 'LessonContent'],
  ['C7', 'VocabularyDetail'], ['C8', 'GrammarLesson'], ['C9', 'ListeningLesson'],
  ['C10', 'ReadingLesson'], ['C11', 'WritingLesson'], ['C12', 'LessonComplete'],
  ['D1', 'TutorHome'], ['D2', 'ConversationSetup'], ['D3', 'TextConversation'],
  ['D4', 'VoiceReady'], ['D5', 'VoiceActive'], ['D6', 'VoiceProcessing'],
  ['D7', 'VoiceResults'], ['D8', 'Roleplay'], ['D9', 'Pronunciation'],
  ['D10', 'TutorError'],
  ['E1', 'AssessmentCenter'], ['E2', 'AssessmentInstructions'],
  ['E3', 'AssessmentQuestion'], ['E4', 'AssessmentPause'],
  ['E5', 'AssessmentResult'], ['E6', 'AnswerReview'],
  ['F1', 'PlanOverview'], ['F2', 'PlanComparison'], ['F3', 'Checkout'],
  ['F4', 'PaymentProcessing'], ['F5', 'SubscriptionManage'],
  ['F6', 'Cancellation'], ['F7', 'UsageQuota'],
  ['G1', 'ProgressOverview'], ['G2', 'SkillDetail'], ['G3', 'LearningHistory'],
  ['G4', 'Milestones'], ['G5', 'ProfileOverview'], ['G6', 'EditProfile'],
  ['G7', 'LearningPreferences'], ['G8', 'Appearance'],
  ['G9', 'LanguageAccessibility'], ['G10', 'Notifications'],
  ['G11', 'PrivacyData'], ['G12', 'HelpSupport'], ['G13', 'SignOutDelete'],
];
const DARK = ['Welcome', 'SignIn', 'Home', 'CourseCatalog', 'LessonContent',
  'TutorHome', 'VoiceActive', 'AssessmentCenter', 'AssessmentResult',
  'PlanOverview', 'ProgressOverview', 'ProfileOverview'];

async function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    'playwright',
    '/home/hatch/workspace/research_notes/muse-lab/repo/apps/web/node_modules/playwright/index.mjs',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try { return await import(candidate); } catch { /* try next */ }
  }
  throw new Error('Playwright not found; set PLAYWRIGHT_PATH to a playwright index.mjs');
}

const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp',
  '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') url = '/index.html';
  fs.readFile(path.join(webRoot, url), (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(url)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium } = await loadPlaywright();
const chromePath = process.env.CHROME_PATH
  || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({
  executablePath: fs.existsSync(chromePath) ? chromePath : undefined,
  args: ['--no-sandbox'],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
});

async function capture(code, route, theme) {
  const file = path.join(allDir, `${code}-${route}-${theme}.png`);
  await page.goto(`http://127.0.0.1:${port}/?screen=${route}&theme=${theme}`,
    { waitUntil: 'networkidle', timeout: 60000 }).catch(() => undefined);
  // Splash auto-advances after ~1.4s; capture it before that.
  await page.waitForTimeout(route === 'Splash' ? 750 : 1500);
  await page.screenshot({ path: file });
  console.log('captured', path.basename(file));
}

const filter = process.argv[3] ? process.argv[3].split(',') : null;
for (const [code, route] of SCREENS) {
  if (!filter || filter.includes(route)) await capture(code, route, 'light');
}
for (const route of DARK) {
  if (filter && !filter.includes(route)) continue;
  const [code] = SCREENS.find(([, r]) => r === route);
  await capture(code, route, 'dark');
}
await browser.close();
server.close();
console.log(`done: ${SCREENS.length} light + ${DARK.length} dark`);
