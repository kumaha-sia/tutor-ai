// Konfigurasi Playwright suite e2e LERIVO.
//
// Versi dipin persis (package.json): @playwright/test + playwright-core
// 1.66.0. Revisi Chromium bawaan playwright-core 1.66.0 adalah 1259
// (browsers.json), sama dengan browser VM di
// ~/.cache/ms-playwright/chromium-1259 — jadi di VM suite memakai
// executablePath itu dan TIDAK mengunduh browser besar. Di CI (browser
// belum ada) workflow menjalankan `playwright install chromium` untuk
// versi pin yang sama, lalu executablePath dibiarkan kosong.
//
// Urutan tes serial (workers=1, fullyParallel=false): suite berbagi satu
// stack + satu akun learner utama yang dibangun bertahap antar-file
// (auth -> onboarding -> learn -> ... -> admin). Nama file berprefix
// nomor agar urutan alfabet = urutan alur. Setiap tes berlabel jujur:
// [UI] klik browser sungguhan, [API] HTTP ke API sungguhan lewat gateway
// yang sama, [UI+API] keduanya.
import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function chromiumExecutable() {
  if (process.env.E2E_CHROMIUM_PATH) return process.env.E2E_CHROMIUM_PATH;
  const candidates = [
    join(homedir(), '.cache/ms-playwright/chromium-1259/chrome-linux64/chrome'),
    join(homedir(), '.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell'),
  ];
  return candidates.find((p) => existsSync(p));
}

const executablePath = chromiumExecutable();

export default defineConfig({
  testDir: './tests',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:18080',
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    },
  },
});
