// Smoke stack: gateway, API, learner web, admin web hidup bersama.
import { test, expect } from '@playwright/test';
import { api, mustOk } from '../helpers/api.mjs';
import { expectText } from '../helpers/ui.mjs';

test('[API] health API lewat gateway', async () => {
  const body = mustOk(await api('GET', '/v1/health'), 'GET /v1/health');
  expect(JSON.stringify(body)).toMatch(/ok|healthy|up/i);
});

test('[UI] learner web termuat (bukan blank, bukan demo)', async ({ page }) => {
  await page.goto('/');
  // Wordmark LERIVO adalah gambar; teks welcome yang wajib tampil:
  await expectText(page, /Speak English with confidence|Bicara bahasa Inggris|Get started|Mulai/i);
  const text = await page.locator('body').innerText();
  expect(text.trim().length).toBeGreaterThan(20);
});

test('[UI] admin web termuat di /admin/', async ({ page }) => {
  await page.goto('/admin/');
  await expectText(page, /LERIVO|Admin/i);
  const text = await page.locator('body').innerText();
  expect(text.trim().length).toBeGreaterThan(20);
});
