// Aktivasi (keputusan Juragan 27 Des 2026, doc 77): speaking harus
// daftar, trial Premium 7 hari sejak daftar, sesudah trial 20 menit
// voice sekali saja tanpa refill, streak freeze Premium otomatis,
// MFA admin bisa di-on/off admin sendiri, legal tetap 0.3-draft.
//
// Berjalan sesudah 05-admin: akun learner utama sudah Premium
// berbayar, jadi skenario ini memakai akun segar sendiri. Manipulasi
// DB (helpers/db.mjs) hanya untuk waktu yang tidak bisa ditunggu tes:
// ends_at trial digeser ke masa lalu dan daily_activity kemarin
// dikosongkan. Screenshot bukti ke docs/bmad/screenshots-77/.
import { test, expect } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, mustOk, ONBOARDING, ADMIN_EMAIL, ADMIN_PASSWORD } from '../helpers/api.mjs';
import { expectText, loginAdminUI, loginLearnerUI } from '../helpers/ui.mjs';
import { dbQuery, sqlLiteral } from '../helpers/db.mjs';

const SHOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'bmad', 'screenshots-77');
mkdirSync(SHOT_DIR, { recursive: true });

async function shot(page, name, { fullPage = false } = {}) {
  // Toast sambutan menutupi judul banner/kartu di bagian atas layar:
  // tutup dulu (klik toast = dismiss) agar bukti terbaca utuh.
  const toast = page.getByRole('button', { name: /Selamat datang kembali|Welcome back/i }).first();
  if (await toast.isVisible().catch(() => false)) {
    await toast.click().catch(() => {});
  }
  await page.waitForTimeout(600); // animasi masuk selesai, bukan frame kosong
  await page.screenshot({ path: join(SHOT_DIR, name), fullPage });
}

const PASSWORD = 'AktivasiE2E123!';

async function registerFresh(email, name) {
  const reg = mustOk(await api('POST', '/v1/auth/register', {
    idem: true,
    body: { name, email, password: PASSWORD, dateOfBirth: '2000-05-17' },
  }), `register ${email}`);
  const token = reg.accessToken;
  expect(token).toBeTruthy();
  const me = mustOk(await api('GET', '/v1/me', { token }), 'GET /me akun segar');
  mustOk(await api('PUT', '/v1/me/onboarding', { token, idem: true, body: ONBOARDING }), 'onboarding akun segar');
  mustOk(await api('PATCH', '/v1/me/preferences', {
    token, body: { accessibility: { appLanguage: 'id' }, themeMode: 'light' },
  }), 'preferences id/light');
  return { email, password: PASSWORD, token, userId: me.id };
}

/** Tanggal lokal Asia/Jakarta (YYYY-MM-DD) digeser `offset` hari. */
function jakartaDate(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/* TOTP RFC 6238 dari secret base32, node:crypto saja.
   offsetPeriods dipakai menghindari anti-replay server: confirm
   memakai kode periode -1, verify periode 0, disable periode +1 —
   ketiganya di jendela ±1 server dan counter selalu naik. */
function totp(secret, offsetPeriods = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0; let value = 0; const bytes = [];
  for (const ch of secret.replace(/[\s=-]/g, '').toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  const counter = Math.floor(Date.now() / 30_000) + offsetPeriods;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const off = mac[mac.length - 1] & 0x0f;
  const code = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(code % 1_000_000).padStart(6, '0');
}

let trialUser = null;

test('[UI+API] Welcome copy trial + speaking tanpa akun tertahan di Welcome/401', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expectText(page, /Premium 7 hari, gratis sejak daftar|7 days of Premium, free from sign-up/i);
  await expectText(page, /tanpa kartu, tanpa tagihan otomatis|no card, no automatic charge/i);
  // Doc 83: harga Premium bulanan sesudah trial tampil di banner
  // Welcome, dari data plan API (Rp49.000/bulan atau /month).
  await expectText(page, /Sesudah trial, Premium Rp49\.000\/bulan|After the trial, Premium is Rp49\.000\/month/i);
  await page.getByText(/Premium 7 hari, gratis sejak daftar|7 days of Premium/i).first()
    .scrollIntoViewIfNeeded();
  // Footer CTA tetap menutupi isi banner: gulir lagi agar utuh.
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(500);
  await shot(page, '77-welcome-copy-trial.png');

  // Deep-link speaking tanpa akun: tetap Welcome, hash dinormalisasi.
  await page.goto('/#/main/tutor/TutorHome');
  await expectText(page, /Premium 7 hari, gratis sejak daftar|7 days of Premium, free from sign-up/i);
  expect(page.url()).toContain('#/auth/Welcome');

  // Permukaan speaking/tutor tanpa token: 401 semua, bukan sesi tamu.
  for (const [method, path, body] of [
    ['GET', '/v1/voice/availability', undefined],
    ['POST', '/v1/voice/sessions', {}],
    ['POST', '/v1/pronunciation/assess', { referenceText: 'Hello', audioBase64: '' }],
    ['POST', '/v1/tts/synthesize', { text: 'Hello' }],
    ['POST', '/v1/conversations', { setup: { modeId: 'x', scenarioId: 'y' } }],
  ]) {
    const res = await api(method, path, { idem: true, body });
    expect(res.status, `${method} ${path} tanpa akun: ${res.text.slice(0, 200)}`).toBe(401);
  }
});

test('[UI+API] register baru langsung trial Premium 7 hari: banner Home, status trial, tanpa cancel', async ({ page }) => {
  test.setTimeout(120_000);
  trialUser = await registerFresh('trial@e2e.lerivo.test', 'Trial E2E');

  const sub = mustOk(await api('GET', '/v1/me/subscription', { token: trialUser.token }), 'subscription trial');
  expect(sub.planId).toBe('premium');
  expect(sub.status).toBe('trial');
  expect(sub.isTrial).toBe(true);
  expect(sub.source).toBe('trial');
  expect(sub.trialDaysLeft).toBe(7);
  expect(sub.autoRenew).toBe(false);
  expect(sub.renewalDate).toBeNull();
  expect(sub.usage.voiceQuotaKind).toBe('trial');
  expect(sub.usage.voiceMinutesLimit).toBe(300);
  expect(sub.quota.availableSeconds).toBe(18_000);
  expect(sub.streakFreeze.available).toBe(true);
  const spanMs = new Date(sub.periodEnd).getTime() - new Date(sub.periodStart).getTime();
  expect(Math.abs(spanMs - 7 * 24 * 3600 * 1000)).toBeLessThan(60_000);

  // Trial tidak bisa dibatalkan: tidak ada tagihan (422 jujur).
  const cancel = await api('POST', '/v1/me/subscription/cancel', {
    token: trialUser.token, idem: true, body: { reason: 'e2e' },
  });
  expect(cancel.status, cancel.text).toBe(422);

  await page.setViewportSize({ width: 390, height: 844 });
  await loginLearnerUI(page, trialUser);
  await expectText(page, /Trial Premium 7 harimu sudah mulai|Trial Premium — sisa|Your 7-day Premium trial/i);
  await shot(page, '77-home-banner-trial.png');

  // Ketuk banner -> SubscriptionManage trial, tanpa baris cancel.
  await page.getByText(/Trial Premium 7 harimu sudah mulai|Trial Premium — sisa|Your 7-day Premium trial/i)
    .first().click();
  await expectText(page, /Tidak ada yang perlu dibatalkan|nothing to cancel|no need to cancel/i);
  await expectText(page, /Sisa 7 hari|7 days left/i);
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toMatch(/Batalkan langganan|Cancel subscription/i);
  await shot(page, '77-subscription-manage-trial.png');
});

test('[UI+API] trial berakhir -> Free 20 menit sekali saja, tanpa reset/refill di Usage', async ({ page }) => {
  test.setTimeout(120_000);
  expect(trialUser, 'akun trial dari tes sebelumnya').toBeTruthy();
  // Geser akhir trial ke masa lalu (marker trial:<user> tetap ada).
  await dbQuery(
    `UPDATE entitlements SET starts_at = now() - interval '7 days 1 hour', `
    + `ends_at = now() - interval '1 hour' `
    + `WHERE user_id = ${sqlLiteral(trialUser.userId)} AND source = 'trial'`,
  );

  const sub = mustOk(await api('GET', '/v1/me/subscription', { token: trialUser.token }), 'subscription sesudah trial');
  expect(sub.planId).toBe('free');
  expect(sub.status).toBe('free');
  expect(sub.isTrial).toBe(false);
  expect(sub.usage.voiceQuotaKind).toBe('one-time');
  expect(sub.usage.voiceMinutesLimit).toBe(20);
  expect(sub.usage.resetDate).toBeNull();
  expect(sub.resetDate).toBeNull();
  expect(sub.quota.availableSeconds).toBe(1_200);

  // Baca ulang tidak menerbitkan grant kedua / refill.
  const again = mustOk(await api('GET', '/v1/me/subscription', { token: trialUser.token }), 'subscription baca ulang');
  expect(again.quota.availableSeconds).toBe(1_200);
  const grants = await dbQuery(
    `SELECT plan_slug, source, count(*)::text AS n FROM entitlements `
    + `WHERE user_id = ${sqlLiteral(trialUser.userId)} GROUP BY plan_slug, source ORDER BY plan_slug`,
  );
  expect(grants).toEqual([
    { plan_slug: 'free', source: 'auto', n: '1' },
    { plan_slug: 'premium', source: 'trial', n: '1' },
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await loginLearnerUI(page, trialUser);
  await page.goto('/#/main/profile/UsageQuota');
  await expectText(page, /Menit voice gratis sekali saja — tanpa isi ulang bulanan|One-time free voice minutes/i);
  await expectText(page, /20 menit suara tersisa|20 voice minutes left/i);
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toMatch(/terisi lagi pada|refills on|reset date/i);
  await shot(page, '77-usage-one-time.png');
});

test('[UI+API] streak freeze otomatis: kemarin kosong, hari sebelumnya ada, trial -> streak aman', async ({ page }) => {
  test.setTimeout(120_000);
  const user = await registerFresh('freeze@e2e.lerivo.test', 'Freeze E2E');
  const yesterday = jakartaDate(-1);
  const dayBefore = jakartaDate(-2);
  // Simulasikan akun yang daftar 3 hari lalu (trial mencakup hari
  // terlewat) dan belajar hari sebelumnya, kosong kemarin.
  await dbQuery(
    `UPDATE entitlements SET starts_at = now() - interval '3 days', `
    + `ends_at = now() + interval '4 days' `
    + `WHERE user_id = ${sqlLiteral(user.userId)} AND source = 'trial'`,
  );
  await dbQuery(`DELETE FROM daily_activity WHERE user_id = ${sqlLiteral(user.userId)}`);
  await dbQuery(
    `INSERT INTO daily_activity(user_id, activity_date) VALUES `
    + `(${sqlLiteral(user.userId)}, ${sqlLiteral(dayBefore)}::date)`,
  );

  const progress = mustOk(await api('GET', '/v1/me/progress', { token: user.token }), 'progress freeze');
  // Tanpa freeze streak = 0 (hari ini + kemarin kosong); freeze
  // kemarin + aktivitas hari sebelumnya = streak 2 yang aman.
  expect(progress.streakDays).toBe(2);
  expect(progress.activeToday).toBe(false);
  const sameMonth = yesterday.slice(0, 7) === jakartaDate(0).slice(0, 7);
  if (sameMonth) {
    expect(progress.streakFreeze.usedThisMonth).toBe(true);
    expect(progress.streakFreeze.usedOn).toBe(yesterday);
    expect(progress.streakFreeze.available).toBe(false);
  }
  const freezeRows = await dbQuery(
    `SELECT freeze_date::text AS d FROM streak_freezes WHERE user_id = ${sqlLiteral(user.userId)}`,
  );
  expect(freezeRows).toEqual([{ d: yesterday }]);
  // daily_activity tidak diisi hari palsu untuk kemarin.
  const fakeDay = await dbQuery(
    `SELECT count(*)::text AS n FROM daily_activity `
    + `WHERE user_id = ${sqlLiteral(user.userId)} AND activity_date = ${sqlLiteral(yesterday)}::date`,
  );
  expect(fakeDay[0].n).toBe('0');

  await page.setViewportSize({ width: 390, height: 844 });
  await loginLearnerUI(page, user);
  await page.goto('/#/main/progress/Milestones');
  await expectText(page, /Streak freeze bulanan|Streak freeze/i);
  if (sameMonth) {
    await expectText(page, /Terpakai pada|Sudah terpakai bulan ini|Used on|Already used this month/i);
  }
  await shot(page, '77-milestones-streak-freeze.png');
});

test('[UI+API] legal 0.3-draft: banner draf tampil', async ({ page }) => {
  for (const doc of ['terms', 'privacy']) {
    const legal = mustOk(await api('GET', `/v1/legal/${doc}`), `GET legal ${doc}`);
    expect(legal.version).toBe('0.3-draft');
    expect(legal.body).toMatch(/DRAF/);
  }
  const terms = mustOk(await api('GET', '/v1/legal/terms'), 'GET legal terms');
  expect(terms.body).toMatch(/trial Premium 7 hari/i);
  expect(terms.body).toMatch(/20 menit sekali/i);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/auth/CreateAccount');
  await page.waitForLoadState('networkidle').catch(() => {});
  const legalLink = page.getByRole('button', { name: /Syarat Layanan|Terms of Service/i }).first();
  await legalLink.scrollIntoViewIfNeeded();
  await legalLink.click();
  await expectText(page, /Dokumen draf|Draft document/i);
  await expectText(page, /0\.3-draft/);
});

test('[UI+API] admin MFA on/off penuh: enroll, recovery codes, layar kode, salah, benar, disable, login tanpa kode', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await loginAdminUI(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expectText(page, /Ringkasan/i);
  await page.getByRole('button', { name: /^Keamanan$/ }).first().click();
  await expectText(page, /Autentikasi dua faktor \(MFA\)/i);
  await expectText(page, /Nonaktif — panel hanya dilindungi kata sandi/i);

  // ON: switch -> kata sandi -> secret sekali tampil -> konfirmasi.
  // Input switch tertutup span.track (yang diklik pengguna nyata):
  // klik label-nya, bukan input di bawah track.
  await page.locator('label.switch').click();
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Buat secret$/ }).click();
  const secretInput = page.locator('input.secret-box');
  await expect(secretInput).toBeVisible({ timeout: 15_000 });
  const secret = (await secretInput.inputValue()).replace(/\s/g, '');
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await page.getByPlaceholder('123456').fill(totp(secret, -1));
  await page.getByRole('button', { name: /Konfirmasi & aktifkan/i }).click();

  // Recovery codes: 10, format XXXX-XXXX-XXXX-XXXX, wajib centang.
  const codes = page.locator('.recovery-grid li');
  await expect(codes).toHaveCount(10, { timeout: 15_000 });
  for (let i = 0; i < 10; i++) {
    expect((await codes.nth(i).innerText()).trim()).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
  }
  await page.getByLabel(/Saya sudah menyimpan kode pemulihan/i).check();
  await page.getByRole('button', { name: /^Selesai$/ }).click();
  await expectText(page, /Aktif — login berikutnya wajib kode MFA/i);
  await expectText(page, /10 dari 10 belum terpakai/i);
  await shot(page, '77-admin-keamanan-mfa-on.png');

  // Sesi API baru belum terverifikasi: endpoint admin 403 MFA_REQUIRED,
  // status MFA tetap bisa dibaca.
  const apiLogin = mustOk(await api('POST', '/v1/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  }), 'login admin API (MFA on)');
  expect(apiLogin.mfaEnabled).toBe(true);
  expect(apiLogin.mfaRequired).toBe(true);
  const blocked = await api('GET', '/v1/admin/overview', { token: apiLogin.accessToken });
  expect(blocked.status, blocked.text).toBe(403);
  expect(blocked.text).toContain('MFA_REQUIRED');
  const status = mustOk(await api('GET', '/v1/admin/mfa', { token: apiLogin.accessToken }), 'status MFA');
  expect(status.enabled).toBe(true);
  expect(status.recoveryCodesRemaining).toBe(10);

  // Logout -> login -> layar kode (panel belum dirender).
  await page.getByRole('button', { name: /^Keluar$/ }).first().click();
  await expectText(page, /Masuk Admin/i);
  await page.locator('input[type="email"]').first().fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Masuk$/ }).click();
  await expectText(page, /Verifikasi MFA/i);
  expect(await page.locator('body').innerText()).not.toMatch(/Ringkasan/);
  await shot(page, '77-admin-verifikasi-mfa.png');

  // Kode salah ditolak, tetap di layar kode.
  const validCodes = new Set([totp(secret, -1), totp(secret, 0), totp(secret, 1)]);
  const wrong = ['000000', '111111', '222222', '123456'].find((c) => !validCodes.has(c));
  await page.getByPlaceholder('123456').fill(wrong);
  await page.getByRole('button', { name: /Verifikasi & masuk/i }).click();
  await expectText(page, /Kode salah atau sudah kedaluwarsa/i);
  await expectText(page, /Verifikasi MFA/i);

  // Kode benar masuk panel.
  await page.getByPlaceholder('123456').fill(totp(secret, 0));
  await page.getByRole('button', { name: /Verifikasi & masuk/i }).click();
  await expectText(page, /Ringkasan/i);

  // OFF: Keamanan -> switch -> kata sandi + kode.
  await page.getByRole('button', { name: /^Keamanan$/ }).first().click();
  await expectText(page, /Aktif — login berikutnya wajib kode MFA/i);
  // Input switch tertutup span.track (yang diklik pengguna nyata):
  // klik label-nya, bukan input di bawah track.
  await page.locator('label.switch').click();
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.getByPlaceholder('123456').fill(totp(secret, 1));
  await page.getByRole('button', { name: /Ya, matikan MFA/i }).click();
  await expectText(page, /Nonaktif — panel hanya dilindungi kata sandi/i);

  // Logout -> login lagi: langsung panel, tanpa layar kode.
  await page.getByRole('button', { name: /^Keluar$/ }).first().click();
  await expectText(page, /Masuk Admin/i);
  await page.locator('input[type="email"]').first().fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Masuk$/ }).click();
  await expectText(page, /Ringkasan/i);
  expect(await page.locator('body').innerText()).not.toMatch(/Verifikasi MFA/);

  const apiLoginOff = mustOk(await api('POST', '/v1/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  }), 'login admin API (MFA off)');
  expect(apiLoginOff.mfaEnabled).toBe(false);
  expect(apiLoginOff.mfaRequired).toBe(false);
  mustOk(await api('GET', '/v1/admin/overview', { token: apiLoginOff.accessToken }), 'overview sesudah MFA off');
});
