// QA voice-live screenshots (docs/bmad/11 §8): Expo web in API mode
// against the local backend + cmd/fakegemini, fake Chromium mic device,
// real UI flow D4 (consent/quota) -> D5 (live transcript) -> D7 (server
// result). Prereqs: backend on :18080 with GEMINI_LIVE_WS_URL pointing at
// fakegemini, web export built with EXPO_PUBLIC_API_URL=http://127.0.0.1:18080/v1
// (expo export --clear, Metro caches the inlined env), then:
//   node docs/screenshots/qa-voice/capture.mjs /tmp/lerivo-web-api
// The fake server replies per audio frame, so the script mutes after
// ~0.7s of audio and unmutes just before the D5 capture.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const webRoot = process.argv[2] || '/tmp/lerivo-web-api';
import { fileURLToPath } from 'node:url';
const outDir = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(outDir, { recursive: true });
const API = 'http://127.0.0.1:18080/v1';

// Fresh learner so D4 shows the consent gate + full free quota.
const email = `qa-voice-${Date.now()}@example.com`;
const reg = await fetch(`${API}/auth/register`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'QA Voice', email, password: 'qa-voice-pass-123' }),
});
if (!reg.ok) throw new Error(`register ${reg.status} ${await reg.text()}`);
const session = await reg.json();
const refresh = session.refreshToken ?? session.refresh_token;
if (!refresh) throw new Error(`no refresh token in ${Object.keys(session)}`);
console.log('registered', email);

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp',
  '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') url = '/index.html';
  fs.readFile(path.join(webRoot, url), (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(url)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const { chromium } = await import(
  '/home/hatch/workspace/research_notes/muse-lab/repo/apps/web/node_modules/playwright/index.mjs');
const chromePath = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({
  executablePath: fs.existsSync(chromePath) ? chromePath : undefined,
  args: ['--no-sandbox',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
  permissions: ['microphone'],
});
await context.addInitScript((token) => {
  localStorage.setItem('lerivo.refreshToken', token);
}, refresh);
const page = await context.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });

const shot = async (name) => {
  await page.screenshot({ path: path.join(outDir, name) });
  console.log('captured', name);
};
const debug = async (name) => {
  await page.screenshot({ path: `/tmp/qa-voice-debug-${name}.png` });
  console.log('debug', name, (await page.locator('body').innerText()).slice(0, 400).replace(/\n+/g, ' | '));
};

await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => undefined);
await page.waitForTimeout(2500);
await debug('home');

// Speak tab (centre orb, aria-label from i18n tabTutor).
await page.getByLabel('Speak', { exact: true }).first().click();
await page.getByText('Practice modes').waitFor({ timeout: 15000 });
await page.waitForTimeout(1200);
await debug('tutor');

// First practice mode card -> ConversationSetup.
const mode = page.locator('[aria-label]').filter({ hasText: /Free|Guided|Conversation|Talk/ }).first();
await mode.click();
await page.getByText('Start voice session').waitFor({ timeout: 15000 });
await page.waitForTimeout(1000);
await debug('setup');
await page.getByLabel('Start voice session').click();

// D4 VoiceReady: consent gate + server quota.
await page.getByText('Before your first voice session').waitFor({ timeout: 15000 });
await page.getByText(/voice minutes left/i).waitFor({ timeout: 15000 }).catch(() => undefined);
await page.waitForTimeout(1200);
await debug('d4-top');
// Scroll so consent card + quota row are in frame.
await page.mouse.move(195, 420);
await page.mouse.wheel(0, 620);
await page.waitForTimeout(700);
await shot('D4-voice-ready.png');
// Consent card + quota row do not fit one 390x844 frame with the footer;
// second D4 frame shows the server quota row.
await page.mouse.wheel(0, 420);
await page.waitForTimeout(700);
await shot('D4-voice-ready-quota.png');

// Agree consent, back to top, start.
await page.getByLabel('I agree — enable voice').click();
await page.waitForTimeout(1200);
await page.mouse.move(195, 420);
await page.mouse.wheel(0, -2000);
await page.waitForTimeout(500);
await debug('d4-agreed');

// Arm an in-page fast mute: click mute the moment it enables, so the
// fake server gets only a frame or two (it replies per audio frame).
await page.evaluate(() => {
  const iv = setInterval(() => {
    const btn = document.querySelector('[aria-label="Mute microphone"]');
    if (btn && btn.getAttribute('aria-disabled') !== 'true') {
      clearInterval(iv);
      // Let ~0.7s of fake-mic audio flow first so the fake server replies
      // with a transcript, then mute to stop per-frame replies.
      setTimeout(() => btn.click(), 700);
    }
  }, 30);
  setTimeout(() => clearInterval(iv), 20000);
});
await page.getByLabel('Start speaking').click();

// D5 VoiceActive live with transcript.
await page.getByText(/muted|Live —|listening/i).first().waitFor({ timeout: 20000 });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelector('[aria-label="Show transcript"]')?.click());
await page.getByText("Hello! Let's practice speaking.").first()
  .waitFor({ timeout: 15000 }).catch(() => undefined);
await page.waitForTimeout(600);
await debug('d5-muted');
// Unmute for the capture so D5 shows the listening state; screenshot
// quickly before per-frame fake replies pile up.
await page.evaluate(() => document.querySelector('[aria-label="Unmute microphone"]')?.click());
await page.waitForTimeout(300);
await shot('D5-voice-active.png');

// End -> D6 processing -> D7 server results.
await page.getByLabel('End session').first().click();
await page.getByText('Session results').waitFor({ timeout: 30000 });
await page.getByText('Minutes used').waitFor({ timeout: 15000 });
await page.waitForTimeout(1200);
await debug('d7-top');
await shot('D7-voice-results.png');

await browser.close();
server.close();
console.log('done');
