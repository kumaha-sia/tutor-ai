// Auth + age-gate 16+ + onboarding + home.
// Akun learner utama dibuat di sini (API), lalu dipakai file berikutnya.
import { test, expect } from '@playwright/test';
import { api, mustOk, LEARNER, ONBOARDING, learnerToken } from '../helpers/api.mjs';
import { expectText, loginLearnerUI } from '../helpers/ui.mjs';

test('[API] age-gate: di bawah 16 tahun ditolak, tanpa tanggal lahir ditolak', async () => {
  const young = await api('POST', '/v1/auth/register', {
    idem: true,
    body: { name: 'Too Young', email: 'young@e2e.lerivo.test', password: LEARNER.password, dateOfBirth: '2015-01-01' },
  });
  expect(young.status, young.text).toBeGreaterThanOrEqual(400);
  expect(young.status).toBeLessThan(500);

  const noDob = await api('POST', '/v1/auth/register', {
    idem: true,
    body: { name: 'No Dob', email: 'nodob@e2e.lerivo.test', password: LEARNER.password },
  });
  expect(noDob.status, noDob.text).toBeGreaterThanOrEqual(400);
  expect(noDob.status).toBeLessThan(500);
});

test('[API] register learner utama + login salah ditolak + /me', async () => {
  const reg = await api('POST', '/v1/auth/register', { idem: true, body: { ...LEARNER } });
  const session = mustOk(reg, 'register learner');
  expect(session.accessToken).toBeTruthy();
  expect(session.user?.email).toBe(LEARNER.email);

  const wrong = await api('POST', '/v1/auth/login', {
    body: { email: LEARNER.email, password: 'WrongPass123!' },
  });
  expect(wrong.status).toBe(401);

  const token = await learnerToken();
  const me = mustOk(await api('GET', '/v1/me', { token }), 'GET /v1/me');
  expect(me.email).toBe(LEARNER.email);
  expect(me.dateOfBirth).toBe(LEARNER.dateOfBirth);
});

test('[API] onboarding disimpan dan dibaca balik', async () => {
  const token = await learnerToken();
  const put = await api('PUT', '/v1/me/onboarding', { token, idem: true, body: ONBOARDING });
  mustOk(put, 'PUT onboarding');
  const got = mustOk(await api('GET', '/v1/me/onboarding', { token }), 'GET onboarding');
  expect(got.completed).toBe(true);
  expect(got.dailyMinutes).toBe(ONBOARDING.dailyMinutes);
  expect(got.goals).toContain('work');
});

test('[UI] login learner lewat UI sampai home', async ({ page }) => {
  await loginLearnerUI(page);
  // Home learner: sapaan/nama atau navigasi bawah terlihat, bukan layar auth.
  await expectText(page, /E2E|Beranda|Home|Belajar|Learn/i);
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/Sign in to continue|Masuk untuk melanjutkan/i);
});
