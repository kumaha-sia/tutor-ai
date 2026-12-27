// Helper UI e2e (browser Chromium sungguhan lewat Playwright).
// Learner adalah React Native Web: teks tampil sebagai DOM text,
// tombol sering Pressable dengan accessibilityLabel -> role button.
import { expect } from '@playwright/test';
import { LEARNER } from './api.mjs';

/** Tunggu teks (regex/string) terlihat di halaman. */
export async function expectText(page, text, timeout = 20_000) {
  await expect(page.getByText(text).first()).toBeVisible({ timeout });
}

/** Klik elemen pertama yang cocok teks/role; gagal keras bila tidak ada. */
export async function clickText(page, text, timeout = 15_000) {
  const byRole = page.getByRole('button', { name: text }).first();
  if (await byRole.count().catch(() => 0)) {
    try {
      await byRole.click({ timeout });
      return;
    } catch { /* coba jalur teks di bawah */ }
  }
  await page.getByText(text).first().click({ timeout });
}

/** Isi input berdasarkan placeholder/label yang terlihat. */
export async function fillByPlaceholder(page, placeholder, value) {
  await page.getByPlaceholder(placeholder).first().fill(value);
}

/**
 * Login learner lewat UI dari layar welcome/auth. Dipakai tes UI yang
 * butuh sesi; alur persisnya (tombol Masuk -> form) diverifikasi di
 * 01-auth, helper ini hanya mengulang jalur yang sama.
 */
export async function loginLearnerUI(page, creds = LEARNER) {
  await page.goto('/');
  // State machine tahan-animasi: welcome -> form login -> home.
  // Splash/welcome bisa lambat render; jangan putuskan dari satu cek.
  const emailInput = page.locator('input[type="email"], input[autocomplete="email"]').first();
  const deadline = Date.now() + 45_000;
  let filled = false;
  while (Date.now() < deadline) {
    if (await emailInput.isVisible().catch(() => false)) {
      if (!filled) {
        await emailInput.fill(creds.email);
        await page.locator('input[type="password"]').first().fill(creds.password);
        filled = true;
      }
      // Nama tombol harus persis: regex longgar /masuk/ cocok lebih
      // dulu ke "Masuk dengan Google / Apple" (layar Masuk sosial)
      // daripada submit "Masuk" — bug helper yang ditemukan QA 77.
      await page.getByRole('button', { name: /^(sign in|masuk)$/i }).first().click()
        .catch(() => {});
      const gone = await emailInput.waitFor({ state: 'hidden', timeout: 10_000 })
        .then(() => true).catch(() => false);
      if (gone) break;
      filled = false; // form masih ada: isi ulang + coba lagi
      continue;
    }
    const masuk = page.getByText(/I already have an account|Sudah punya akun/i).first();
    if (await masuk.isVisible().catch(() => false)) {
      await masuk.click().catch(() => {});
      await page.waitForTimeout(800);
      continue;
    }
    // Pulih bila terlanjur di layar Masuk sosial.
    const emailWay = page.getByRole('button', { name: /masuk dengan email|sign in with email/i }).first();
    if (await emailWay.isVisible().catch(() => false)) {
      await emailWay.click().catch(() => {});
      await page.waitForTimeout(800);
      continue;
    }
    // Tidak ada form & tidak ada welcome: kemungkinan sudah di home.
    const home = page.getByRole('tab').first();
    if (await home.isVisible().catch(() => false)) break;
    await page.waitForTimeout(500);
  }
  await page.waitForLoadState('networkidle').catch(() => {});
}

/** Login admin lewat UI /admin/ (form email+password React). */
export async function loginAdminUI(page, email, password) {
  await page.goto('/admin/');
  await page.waitForLoadState('networkidle').catch(() => {});
  const emailInput = page.locator('input[type="email"], input[name="email"]').first();
  if (await emailInput.isVisible({ timeout: 10_000 }).catch(() => false)) {
    await emailInput.fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole('button', { name: /^(masuk|login|sign in)$/i }).first().click();
    await page.waitForLoadState('networkidle').catch(() => {});
  }
}

/** Klik tab navigasi bawah learner (role=tab, label Home/Learn/...). */
export async function clickTab(page, label) {
  const tab = page.getByRole('tab', { name: label }).first();
  if (await tab.count().catch(() => 0)) {
    await tab.click({ timeout: 15_000 });
  } else {
    await page.getByRole('button', { name: label }).first().click({ timeout: 15_000 });
  }
  await page.waitForLoadState('networkidle').catch(() => {});
}
