// Helper API e2e: HTTP sungguhan ke gateway yang sama dengan UI
// (E2E_BASE_URL, path /v1/... diteruskan gateway ke API Go).
// Tes [API] memakai ini; tes [UI] memakai browser. Label di nama tes
// menyatakan jalur mana yang benar-benar diuji.
import { createHash, randomUUID } from 'node:crypto';

export const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:18080';
export const FAKE = process.env.E2E_FAKE_URL || 'http://127.0.0.1:18082';
export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@e2e.lerivo.test';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'E2eAdminPass123!';
export const LEARNER = {
  name: 'E2E Learner',
  email: 'learner@e2e.lerivo.test',
  password: 'E2eLearnerPass123!',
  dateOfBirth: '2000-05-17', // dewasa, lolos age-gate 16+
};

export async function api(method, path, { token, body, idem, headers } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(idem ? { 'idempotency-key': idem === true ? randomUUID() : idem } : {}),
      ...(headers || {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* respons non-JSON */ }
  return { status: res.status, body: parsed, text, headers: res.headers };
}

export function mustOk(res, what) {
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`${what}: HTTP ${res.status} ${res.text.slice(0, 400)}`);
  }
  return res.body;
}

let learnerSession = null;
let adminSession = null;

/** Login learner utama (dibuat di 01-auth). Cache per proses worker. */
export async function learnerToken() {
  if (!learnerSession) {
    const res = await api('POST', '/v1/auth/login', {
      body: { email: LEARNER.email, password: LEARNER.password },
    });
    learnerSession = mustOk(res, 'login learner');
  }
  return learnerSession.accessToken;
}

export async function adminToken() {
  if (!adminSession) {
    const res = await api('POST', '/v1/auth/login', {
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    adminSession = mustOk(res, 'login admin');
  }
  return adminSession.accessToken;
}

/** Panggilan yang benar-benar diterima fake provider lokal. */
export async function fakeCalls() {
  const res = await fetch(`${FAKE}/__calls`);
  const body = await res.json();
  return body.calls;
}

/** Signature webhook Midtrans: SHA512(order+status+gross+secret). */
export function midtransSignature(orderId, statusCode, grossAmount) {
  const secret = process.env.E2E_MIDTRANS_SIGNATURE_SECRET || 'e2e-midtrans-signature-secret';
  return createHash('sha512').update(`${orderId}${statusCode}${grossAmount}${secret}`).digest('hex');
}

export const ONBOARDING = {
  goals: ['work'],
  experience: 'beginner',
  dailyMinutes: 15,
  interests: ['Technology'],
  notificationsChoice: 'later',
  microphoneChoice: 'text-only',
  completed: true,
  timezone: 'Asia/Jakarta',
};
