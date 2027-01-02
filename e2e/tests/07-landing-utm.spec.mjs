// Landing publik /landing/ + atribusi UTM first-touch (doc 84).
// [UI] membuktikan halaman, penyimpanan first-touch, dan CTA ke
// learner; [API] membuktikan payload attribution yang dikirim
// learner saat register tersimpan di users.utm_* dan muncul di
// agregat admin analytics per source/campaign.
import { test, expect } from '@playwright/test';
import { ADMIN_EMAIL, ADMIN_PASSWORD, api, mustOk } from '../helpers/api.mjs';
import { dbQuery, sqlLiteral } from '../helpers/db.mjs';
import { expectText } from '../helpers/ui.mjs';

const CAMPAIGN = '/landing/?utm_source=threads&utm_medium=social&utm_campaign=launch';

test('[UI] landing tampil: hero koreksi Leri, skor 83, harga di hero, tanpa testimoni', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(CAMPAIGN);
  await expectText(page, /Berani ngomong Inggris/);
  await expectText(page, /bukan cuma hafal grammar/);
  await expectText(page, /Contoh koreksi Leri/);
  await expectText(page, /not good at speaking/);
  await expectText(page, /Rp49\.000\/bulan/);
  await expectText(page, /Trial Premium 7 hari/);
  await expectText(page, /Metode LERIVO: pelajari, latihan, pakai/);
  const text = await page.locator('body').innerText();
  expect(text).toContain('83');
  expect(text).not.toMatch(/testimoni|pengguna puas|ribuan pengguna/i);
  // Aset Leri benar-benar termuat, bukan img rusak.
  const leriOk = await page.evaluate(() => {
    const img = document.querySelector('img.leri');
    return !!img && img.complete && img.naturalWidth > 0;
  });
  expect(leriOk).toBe(true);
});

test('[UI] UTM first-touch tersimpan, tidak ditimpa, diteruskan ke CTA learner', async ({ page }) => {
  await page.goto(CAMPAIGN);
  const stored = await page.evaluate(() => localStorage.getItem('lerivo.utm.firstTouch'));
  expect(JSON.parse(stored)).toEqual({
    utmSource: 'threads', utmMedium: 'social', utmCampaign: 'launch',
  });
  const ctas = page.locator('[data-cta]');
  expect(await ctas.count()).toBe(5);
  for (let i = 0; i < await ctas.count(); i++) {
    const href = await ctas.nth(i).getAttribute('href');
    expect(href).toContain('utm_source=threads');
    expect(href).toContain('utm_medium=social');
    expect(href).toContain('utm_campaign=launch');
  }

  // Kunjungan berikutnya dengan UTM lain: first-touch tetap menang.
  await page.goto('/landing/?utm_source=instagram&utm_medium=social&utm_campaign=promo');
  const storedAfter = await page.evaluate(() => localStorage.getItem('lerivo.utm.firstTouch'));
  expect(JSON.parse(storedAfter).utmSource).toBe('threads');
  const hrefAfter = await page.locator('[data-cta]').first().getAttribute('href');
  expect(hrefAfter).toContain('utm_source=threads');
  expect(hrefAfter).not.toContain('instagram');

  // Klik CTA hero: sampai di aplikasi learner dengan UTM di URL.
  await page.locator('.hero [data-cta]').click();
  await page.waitForURL(/utm_source=threads/);
  await expectText(page, /Premium 7 hari, gratis sejak daftar|7 days of Premium, free from sign-up/i);
});

test('[UI] landing mobile 390px: tidak overflow horizontal, CTA terlihat', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/landing/');
  await expectText(page, /Berani ngomong Inggris/);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.locator('.hero [data-cta]')).toBeVisible();
  await expect(page.locator('img.leri')).toBeVisible();
});

test('[API] register dengan attribution tersimpan + agregat admin per source', async () => {
  const email = 'utm@e2e.lerivo.test';
  const reg = await api('POST', '/v1/auth/register', {
    idem: true,
    body: {
      name: 'E2E UTM', email, password: 'E2ePassword!234', dateOfBirth: '2000-05-17',
      attribution: { utmSource: 'threads', utmMedium: 'social', utmCampaign: 'launch' },
    },
  });
  mustOk(reg, 'register dengan attribution');

  const rows = await dbQuery(
    `SELECT utm_source, utm_medium, utm_campaign FROM users WHERE email = ${sqlLiteral(email)}`,
  );
  expect(rows).toEqual([{ utm_source: 'threads', utm_medium: 'social', utm_campaign: 'launch' }]);

  // Login admin segar: tes MFA 06 mencabut sesi admin lama, token
  // cache helper sudah tidak berlaku di titik ini.
  const login = mustOk(await api('POST', '/v1/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  }), 'login admin segar');
  const token = login.accessToken;
  const analytics = mustOk(
    await api('GET', '/v1/admin/analytics?days=30', { token }),
    'GET admin analytics',
  );
  const bySource = analytics.registrationsBySource ?? [];
  const threads = bySource.find(
    (r) => r.source === 'threads' && r.medium === 'social' && r.campaign === 'launch',
  );
  expect(threads?.registrations).toBeGreaterThanOrEqual(1);
  // Pendaftar tanpa UTM (learner utama dll) tetap terhitung jujur
  // sebagai source kosong, bukan hilang/dikarang.
  const direct = bySource.find((r) => r.source === '');
  expect(direct?.registrations).toBeGreaterThanOrEqual(1);
});

test('[API] attribution kotor dibuang, register tidak gagal', async () => {
  const email = 'utm-kotor@e2e.lerivo.test';
  const reg = await api('POST', '/v1/auth/register', {
    idem: true,
    body: {
      name: 'E2E UTM Kotor', email, password: 'E2ePassword!234', dateOfBirth: '2000-05-17',
      attribution: { utmSource: 'halo dunia <script>', utmCampaign: 'x'.repeat(200) },
    },
  });
  mustOk(reg, 'register attribution kotor tetap berhasil');
  const rows = await dbQuery(
    `SELECT utm_source, utm_campaign FROM users WHERE email = ${sqlLiteral(email)}`,
  );
  expect(rows).toEqual([{ utm_source: '', utm_campaign: '' }]);
});
