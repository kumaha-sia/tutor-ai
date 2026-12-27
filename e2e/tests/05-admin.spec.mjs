// Admin: login UI + semua halaman (overview/users/providers/payments/
// curriculum/analytics/audit/support) dan padanan API-nya. Data yang
// dilihat admin adalah data nyata hasil file tes sebelumnya (learner,
// pembayaran settlement, pesan support).
import { test, expect } from '@playwright/test';
import { api, mustOk, adminToken, learnerToken, LEARNER, ADMIN_EMAIL, ADMIN_PASSWORD } from '../helpers/api.mjs';
import { expectText, loginAdminUI } from '../helpers/ui.mjs';

test('[API] support: learner kirim pesan', async () => {
  const token = await learnerToken();
  const res = await api('POST', '/v1/support/messages', {
    token, idem: true, body: { message: 'E2E support message: halo admin, ini pesan uji.' },
  });
  mustOk(res, 'create support message');
});

test('[API] admin overview + users memuat learner e2e', async () => {
  const token = await adminToken();
  const overview = mustOk(await api('GET', '/v1/admin/overview', { token }), 'GET admin overview');
  expect(overview).toBeTruthy();
  const users = mustOk(await api('GET', '/v1/admin/users?limit=50', { token }), 'GET admin users');
  expect(JSON.stringify(users)).toContain(LEARNER.email);
});

test('[API] admin providers: gemini + expo terdaftar, key tidak bocor', async () => {
  const token = await adminToken();
  const providers = mustOk(await api('GET', '/v1/admin/providers', { token }), 'GET admin providers');
  const raw = JSON.stringify(providers);
  expect(raw).toMatch(/gemini/i);
  expect(raw).toMatch(/expo/i);
  expect(raw).not.toContain('e2e-fake-gemini-key');
});

test('[API] admin payments + payment-gateway (sandbox fake, secret termasker)', async () => {
  const token = await adminToken();
  const payments = mustOk(await api('GET', '/v1/admin/payments', { token }), 'GET admin payments');
  expect(JSON.stringify(payments)).toContain(LEARNER.email);
  const gateway = mustOk(await api('GET', '/v1/admin/payment-gateway', { token }), 'GET payment gateway');
  expect(gateway.configured).toBe(true);
  expect(JSON.stringify(gateway)).not.toContain('e2e-midtrans-server-key');
  expect(JSON.stringify(gateway)).not.toContain('e2e-midtrans-signature-secret');
});

test('[API] admin curriculum status A1-C1 + validate A1', async () => {
  const token = await adminToken();
  const status = mustOk(await api('GET', '/v1/admin/curriculum/status', { token }), 'GET curriculum status');
  const raw = JSON.stringify(status);
  for (const level of ['A1', 'A2', 'B1', 'B2', 'C1']) expect(raw).toContain(level);
  const validate = await api('POST', '/v1/admin/curriculum/A1/validate', { token, body: {} });
  mustOk(validate, 'POST curriculum A1 validate');
});

test('[API] admin analytics + audit log + support list', async () => {
  const token = await adminToken();
  // Event analytics learner (consent-gated di server) agar funnel berisi.
  const learner = await learnerToken();
  await api('POST', '/v1/analytics/events', {
    token: learner,
    body: { events: [{ name: 'e2e_probe', at: new Date().toISOString(), props: {} }] },
  });
  mustOk(await api('GET', '/v1/admin/analytics', { token }), 'GET admin analytics');
  const audit = mustOk(await api('GET', '/v1/admin/audit-log?limit=50', { token }), 'GET audit log');
  expect((audit.items ?? audit).length).toBeGreaterThan(0);
  const support = mustOk(await api('GET', '/v1/admin/support/messages', { token }), 'GET support messages');
  expect(JSON.stringify(support)).toContain('E2E support message');
});

test('[API] learner ditolak dari endpoint admin', async () => {
  const token = await learnerToken();
  const res = await api('GET', '/v1/admin/overview', { token });
  expect(res.status).toBe(403);
});

test('[UI] admin login + jelajah semua halaman', async ({ page }) => {
  test.setTimeout(120_000);
  await loginAdminUI(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  // Label admin Bahasa Indonesia (Sidebar PAGES); tes lama mencari
  // "Dashboard/Analytics/..." dan gagal sejak label diganti.
  await expectText(page, /Ringkasan/i, 20_000);

  const pages = [
    ['Analitik', /Analitik|Funnel|Retensi/i],
    ['Pengguna', new RegExp(LEARNER.email.replace('.', '\\.'))],
    ['Penyedia AI', /Gemini|Penyedia/i],
    ['Pembayaran', /Pembayaran|Midtrans/i],
    ['Kurikulum', /Kurikulum|A1/i],
    ['Log Audit', /Audit/i],
    ['Keamanan', /Autentikasi dua faktor \(MFA\)/i],
    ['Dukungan', /E2E support message|Dukungan/i],
    ['Ringkasan', /Ringkasan|Premium|Pengguna/i],
  ];
  for (const [label, marker] of pages) {
    await page.getByRole('button', { name: new RegExp(`^${label}$`) }).first().click();
    await page.waitForLoadState('networkidle').catch(() => {});
    await expectText(page, marker, 20_000);
  }
});
