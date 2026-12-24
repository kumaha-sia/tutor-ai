// Unit tests for web hash routing (browser Back + refresh restore).
// Run: npm run test:hash
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashToRoute, routeToHash } from '../src/navigation/webHash';

test('auth screens round-trip; email screens never leak email', () => {
  assert.equal(routeToHash('auth', 'home', { name: 'SignIn' }), '#/auth/SignIn');
  assert.deepEqual(hashToRoute('#/auth/SignIn')?.route, { name: 'SignIn' });
  assert.equal(routeToHash('auth', 'home', { name: 'VerifyEmail', email: 'a@b.co' }), '#/auth/SignIn');
  assert.equal(routeToHash('auth', 'home', { name: 'ResetPassword', email: 'a@b.co' }), '#/auth/ForgotPassword');
  assert.equal(routeToHash('auth', 'home', { name: 'Splash' }), null);
});

test('main screens round-trip with ids', () => {
  const hash = routeToHash('main', 'learn', { name: 'CourseDetail', courseId: 'english-a1-foundations' });
  assert.equal(hash, '#/main/learn/CourseDetail?courseId=english-a1-foundations');
  const back = hashToRoute(hash!);
  assert.equal(back?.phase, 'main');
  assert.equal(back?.tab, 'learn');
  assert.deepEqual(back?.route, { name: 'CourseDetail', courseId: 'english-a1-foundations' });
  assert.deepEqual(hashToRoute('#/main/progress')?.route, { name: 'ProgressOverview' });
});

test('live voice and payment screens are not restorable', () => {
  const setup = {
    modeId: 'free-talk', scenarioId: 's-free-day', difficulty: 'A1' as const,
    style: 'guided' as const, voice: 'Warm', accent: 'American',
    correction: 'balanced' as const, durationMinutes: 5,
  };
  assert.equal(routeToHash('main', 'tutor', { name: 'VoiceActive', setup }), '#/main/tutor');
  assert.equal(routeToHash('main', 'profile', { name: 'PaymentProcessing', planId: 'x', outcome: 'success' }), '#/main/profile');
  const ready = routeToHash('main', 'tutor', { name: 'VoiceReady', setup });
  assert.deepEqual(hashToRoute(ready!)?.route, { name: 'VoiceReady', setup });
});

test('unknown hashes fall back safely', () => {
  assert.equal(hashToRoute(''), null);
  assert.equal(hashToRoute('#/nope'), null);
  assert.deepEqual(hashToRoute('#/main/bogus/Whatever')?.route, { name: 'Home' });
  assert.deepEqual(hashToRoute('#/auth/Whatever')?.route, { name: 'Welcome' });
});
