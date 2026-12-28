// Progress, subscription checkout fake Midtrans + webhook settlement,
// profile i18n/tema, notifications + push status/device.
// Urutan penting: device push didaftarkan SEBELUM webhook settlement
// agar notifikasi pembayaran benar-benar terkirim ke fake Expo.
import { test, expect } from '@playwright/test';
import { api, mustOk, learnerToken, fakeCalls, midtransSignature } from '../helpers/api.mjs';
import { clickTab, expectText, loginLearnerUI } from '../helpers/ui.mjs';

test('[API] progress, history, milestones, skill detail', async () => {
  const token = await learnerToken();
  const progress = mustOk(await api('GET', '/v1/me/progress', { token }), 'GET progress');
  expect(progress).toBeTruthy();
  mustOk(await api('GET', '/v1/me/history', { token }), 'GET history');
  mustOk(await api('GET', '/v1/me/milestones', { token }), 'GET milestones');
  mustOk(await api('GET', '/v1/me/skills/grammar', { token }), 'GET skill grammar');
  mustOk(await api('GET', '/v1/me/quota/ledger', { token }), 'GET quota ledger');
});

test('[UI] layar Progress termuat', async ({ page }) => {
  await loginLearnerUI(page);
  await clickTab(page, /progress|progres/i);
  await expectText(page, /Progress|Progres|XP|Streak|Level/i, 20_000);
});

test('[API] tema default light + i18n ID/EN lewat preferences', async () => {
  const token = await learnerToken();
  const prefs = mustOk(await api('GET', '/v1/me/preferences', { token }), 'GET preferences');
  // Default light: belum pernah diubah -> kosong atau eksplisit light,
  // tidak pernah dark diam-diam.
  expect(prefs.themeMode ?? 'light').toBe('light');

  mustOk(await api('PATCH', '/v1/me/preferences', {
    token, body: { accessibility: { appLanguage: 'en' } },
  }), 'PATCH language en');
  let got = mustOk(await api('GET', '/v1/me/preferences', { token }), 'GET preferences en');
  expect(got.accessibility?.appLanguage).toBe('en');

  mustOk(await api('PATCH', '/v1/me/preferences', {
    token, body: { accessibility: { appLanguage: 'id' }, themeMode: 'light' },
  }), 'PATCH language id + theme light');
  got = mustOk(await api('GET', '/v1/me/preferences', { token }), 'GET preferences id');
  expect(got.accessibility?.appLanguage).toBe('id');
  expect(got.themeMode).toBe('light');
});

test('[UI] home tampil terang (tema light default) untuk sesi baru', async ({ page }) => {
  await loginLearnerUI(page);
  // Paku layar Home dulu (doc 80): loginLearnerUI bisa kembali saat
  // input email hilang di transisi pasca-login, sebelum Home
  // ter-render — tanpa ini luminansi bisa mengukur layar
  // transisi/SignIn yang terang dan lulus palsu.
  await expect(page.getByRole('tab').first()).toBeVisible({ timeout: 20_000 });
  // Luminansi latar body/root harus terang, bukan navy gelap.
  const luminance = await page.evaluate(() => {
    // Latar body/root sering transparan (gradien di anak); ambil elemen
    // ber-latar opak dengan area terbesar sebagai wakil tema layar.
    let best = null;
    for (const el of document.querySelectorAll('body *')) {
      const bg = getComputedStyle(el).backgroundColor;
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m || (m[4] !== undefined && Number(m[4]) === 0)) continue;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > (best?.area ?? 0)) {
        best = { area, lum: (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255 };
      }
    }
    return best?.lum ?? null;
  });
  expect(luminance, 'latar tidak terbaca').not.toBeNull();
  expect(luminance).toBeGreaterThan(0.6);
});

test('[API] push: register device Expo + push-status', async () => {
  const token = await learnerToken();
  const put = await api('PUT', '/v1/me/push-devices', {
    token,
    body: {
      provider: 'expo',
      token: 'ExponentPushToken[e2e-learner-device]',
      platform: 'android',
      deviceName: 'E2E Android',
      locale: 'id',
      timezone: 'Asia/Jakarta',
    },
  });
  mustOk(put, 'PUT push device');
  const status = mustOk(await api('GET', '/v1/me/push-status', { token }), 'GET push-status');
  expect(JSON.stringify(status)).toMatch(/expo/i);
  // Token mentah tidak boleh dibaca balik.
  expect(JSON.stringify(status)).not.toContain('e2e-learner-device');
});

test('[API] subscription: plans, checkout fake Midtrans, webhook settlement -> Premium', async () => {
  const token = await learnerToken();
  const plans = mustOk(await api('GET', '/v1/plans'), 'GET plans');
  const planItems = plans.items ?? plans;
  const premium = planItems.find((p) => (p.id || p.slug) === 'premium');
  expect(premium, JSON.stringify(planItems).slice(0, 300)).toBeTruthy();
  expect(premium.amountMinor).toBe(49000);

  // Aktivasi 27 Des 2026: akun baru langsung trial Premium 7 hari,
  // jadi sebelum checkout statusnya trial (bukan free, bukan
  // berbayar). Membeli saat trial memperpanjang dari akhir trial.
  const before = mustOk(await api('GET', '/v1/me/subscription', { token }), 'GET subscription before');
  expect(before.planId).toBe('premium');
  expect(before.status).toBe('trial');
  expect(before.isTrial).toBe(true);
  expect(before.source).toBe('trial');

  const checkout = mustOk(await api('POST', '/v1/me/subscription/checkout', {
    token, idem: true, body: { planId: 'premium' },
  }), 'create checkout');
  expect(checkout.checkoutUrl).toContain('/pay/');
  const providerOrderId = checkout.providerOrderId;
  expect(providerOrderId).toBeTruthy();

  const calls = await fakeCalls();
  expect(calls.some((c) => c.provider === 'midtrans' && c.op === 'snap-create' && c.orderId === providerOrderId)).toBe(true);

  // Halaman checkout fake benar-benar bisa dibuka.
  const payPage = await fetch(checkout.checkoutUrl);
  expect(payPage.ok).toBe(true);
  expect(await payPage.text()).toContain('Fake Midtrans');

  // Webhook signature salah ditolak.
  const bad = await api('POST', '/v1/webhooks/payments/midtrans', {
    body: {
      order_id: providerOrderId, status_code: '200', gross_amount: '49000.00',
      transaction_status: 'settlement', fraud_status: 'accept', signature_key: 'salah',
    },
  });
  expect(bad.status).toBeGreaterThanOrEqual(400);

  // Webhook settlement sah (signature SHA512) mengaktifkan Premium.
  const good = await api('POST', '/v1/webhooks/payments/midtrans', {
    body: {
      order_id: providerOrderId, status_code: '200', gross_amount: '49000.00',
      transaction_status: 'settlement', fraud_status: 'accept', payment_type: 'qris',
      signature_key: midtransSignature(providerOrderId, '200', '49000.00'),
    },
  });
  mustOk(good, 'webhook settlement');

  const order = mustOk(await api('GET', `/v1/me/subscription/orders/${encodeURIComponent(checkout.orderId)}`, { token }), 'GET order');
  expect(JSON.stringify(order)).toMatch(/paid|settlement|success/i);

  const after = mustOk(await api('GET', '/v1/me/subscription', { token }), 'GET subscription after');
  expect(after.planId).toBe('premium');
  expect(after.status).toBe('active');
  expect(after.isTrial).toBe(false);
  expect(after.source).toBe('midtrans');
  // Perpanjangan dari akhir trial, bukan dari hari pembayaran.
  expect(new Date(after.periodEnd).getTime())
    .toBeGreaterThan(new Date(before.trialEndsAt).getTime() + 27 * 24 * 3600 * 1000);
});

test('[API] notifikasi pembayaran masuk inbox + push terkirim ke fake Expo', async () => {
  test.setTimeout(90_000);
  const token = await learnerToken();
  const notifs = mustOk(await api('GET', '/v1/me/notifications', { token }), 'GET notifications');
  const items = notifs.items ?? notifs;
  expect(items.length).toBeGreaterThan(0);

  // Worker push jalan tiap tick 30 detik; tunggu pengiriman ke fake.
  await expect.poll(async () => {
    const calls = await fakeCalls();
    return calls.some((c) => c.provider === 'expo' && c.op === 'push-send');
  }, { timeout: 45_000, intervals: [2_000] }).toBe(true);

  mustOk(await api('POST', '/v1/me/notifications/read-all', { token, body: {} }), 'mark all read');
});

test('[API] subscription cancel + uncancel', async () => {
  const token = await learnerToken();
  mustOk(await api('POST', '/v1/me/subscription/cancel', { token, idem: true, body: { reason: 'e2e' } }), 'cancel subscription');
  mustOk(await api('POST', '/v1/me/subscription/uncancel', { token, idem: true, body: {} }), 'uncancel subscription');
  const sub = mustOk(await api('GET', '/v1/me/subscription', { token }), 'GET subscription final');
  expect(JSON.stringify(sub)).toMatch(/premium/i);
});

test('[UI] profil termuat (nama/email learner)', async ({ page }) => {
  await loginLearnerUI(page);
  await clickTab(page, /profile|profil/i);
  await expectText(page, /E2E Learner|learner@e2e\.lerivo\.test|Profil|Profile/i, 20_000);
});
