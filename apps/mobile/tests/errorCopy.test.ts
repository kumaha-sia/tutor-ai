// Unit tests for honest server-error copy (docs/bmad/21 §5).
// Run: npm run test:errors
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorMessage, fieldErrors, isConsentRequired } from '../src/data/errorCopy';
import { RepositoryError } from '../src/data/repository';

const err = (code: string, message = 'server message', status?: number, details?: Record<string, unknown>) =>
  new RepositoryError(code, message, { status, details, requestId: 'req-1' });

test('EMAIL_NOT_CONFIGURED never claims a code was sent', () => {
  const copy = errorMessage(err('EMAIL_NOT_CONFIGURED', 'x', 503));
  assert.match(copy, /not set up yet/);
  assert.match(copy, /no code was sent/);
  assert.match(copy, /operator/);
});

test('CONSENT_REQUIRED explains AI processing and is detectable', () => {
  const e = err('CONSENT_REQUIRED', 'x', 403, { kind: 'ai_processing' });
  assert.equal(isConsentRequired(e), true);
  assert.match(errorMessage(e), /consent is needed/);
  assert.equal(isConsentRequired(err('PRO_REQUIRED')), false);
});

test('PRO_REQUIRED and budget copy are plan/honest, not endpoint errors', () => {
  assert.match(errorMessage(err('PRO_REQUIRED', 'x', 403)), /Pro feature/);
  assert.match(errorMessage(err('PROVIDER_BUDGET_EXHAUSTED', 'x', 429)), /paused for today/);
});

test('503 tutor unavailable says provider not configured', () => {
  assert.match(errorMessage(err('SERVICE_UNAVAILABLE', 'x', 503)), /not configured yet/);
});

test('RETAKE_NOT_ALLOWED surfaces availableAt', () => {
  const copy = errorMessage(err('RETAKE_NOT_ALLOWED', 'x', 409, { availableAt: '2026-12-31T00:00:00Z' }));
  assert.match(copy, /retake this assessment from/);
});

test('VALIDATION_ERROR surfaces first field message; fieldErrors maps all', () => {
  const e = err('VALIDATION_ERROR', 'invalid', 400, { fields: { name: 'Name is required', locale: 'Bad locale' } });
  assert.equal(errorMessage(e), 'Name is required');
  assert.deepEqual(fieldErrors(e), { name: 'Name is required', locale: 'Bad locale' });
  assert.deepEqual(fieldErrors(new Error('nope')), {});
});

test('unknown codes and plain errors fall back honestly', () => {
  assert.equal(errorMessage(err('SOMETHING', 'Server said this')), 'Server said this');
  assert.equal(errorMessage(new Error('boom')), 'boom');
  assert.match(errorMessage('weird'), /Something went wrong/);
});
