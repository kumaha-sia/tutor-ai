// Unit tests for the push + product-analytics mobile slice
// (docs/bmad/63 + 65): pure pushCore (status resolution, token /
// registration validation, push-status parsing, deep-link allowlist)
// and analyticsCore (event allowlist, property sanitising, consent
// gate, batching queue). Native Expo calls are not exercised here —
// they need a device build with an EAS projectId.
// Run: npm run test:push
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildPushRegistration, extractEasProjectId, isExpoPushToken,
  parseNotificationPayload, parsePushDeviceId, parsePushServerStatus,
  pushCopyKey, resolvePushUiKind, routeForDeepLink,
} from '../src/data/pushCore';
import {
  AnalyticsClientCore, durationBucket, isAnalyticsEventName,
  makeAnalyticsEvent, sanitizeAnalyticsProperties, scoreBucket,
} from '../src/data/analyticsCore';
import { strings } from '../src/i18n/strings';

const MOBILE = [
  path.join(__dirname, '../..'),
  path.join(__dirname, '../../apps/mobile'),
  path.join(__dirname, '../../../apps/mobile'),
].find((d) => fs.existsSync(path.join(d, 'App.tsx'))) ?? path.join(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(MOBILE, rel), 'utf8');

const baseStatus = {
  demo: false, platform: 'android', projectId: 'proj-1',
  permission: 'granted' as const, serverConfigured: true, deviceRegistered: true,
};

test('push status resolution is honest for every state', () => {
  assert.equal(resolvePushUiKind(baseStatus), 'registered');
  assert.equal(resolvePushUiKind({ ...baseStatus, deviceRegistered: false }), 'ready');
  assert.equal(resolvePushUiKind({ ...baseStatus, demo: true }), 'demo');
  assert.equal(resolvePushUiKind({ ...baseStatus, platform: 'web' }), 'web-unsupported');
  assert.equal(resolvePushUiKind({ ...baseStatus, projectId: null }), 'no-project-id');
  assert.equal(resolvePushUiKind({ ...baseStatus, permission: 'denied' }), 'permission-denied');
  assert.equal(
    resolvePushUiKind({ ...baseStatus, permission: 'undetermined' }),
    'permission-undetermined',
  );
  assert.equal(resolvePushUiKind({ ...baseStatus, serverConfigured: false }), 'not-configured');
  assert.equal(resolvePushUiKind({ ...baseStatus, serverConfigured: null }), 'unknown');
  // Missing projectId wins over a denied permission: no prompt is
  // wasted on a build that cannot fetch a token.
  assert.equal(
    resolvePushUiKind({ ...baseStatus, projectId: null, permission: 'denied' }),
    'no-project-id',
  );
});

test('every push status has bilingual copy', () => {
  const kinds = [
    'unknown', 'demo', 'web-unsupported', 'no-project-id', 'permission-denied',
    'permission-undetermined', 'not-configured', 'ready', 'registered', 'error',
  ] as const;
  for (const kind of kinds) {
    for (const registered of [false, true]) {
      const key = pushCopyKey(kind, registered);
      assert.ok(strings.en[key]?.trim(), `missing EN ${key}`);
      assert.ok(strings.id[key]?.trim(), `missing ID ${key}`);
      assert.notEqual(strings.id[key], strings.en[key], `untranslated ${key}`);
    }
  }
  assert.equal(pushCopyKey('not-configured', true), 'pushStatusNotConfiguredRegistered');
  assert.equal(pushCopyKey('not-configured', false), 'pushStatusNotConfigured');
});

test('EAS projectId extraction handles missing/empty config', () => {
  assert.equal(
    extractEasProjectId({ expoConfig: { extra: { eas: { projectId: 'abc-123' } } } }),
    'abc-123',
  );
  assert.equal(extractEasProjectId({ easConfig: { projectId: 'xyz' } }), 'xyz');
  assert.equal(extractEasProjectId({ expoConfig: { extra: { eas: { projectId: '' } } } }), null);
  assert.equal(extractEasProjectId({ expoConfig: { extra: {} } }), null);
  assert.equal(extractEasProjectId(null), null);
  assert.equal(extractEasProjectId('nope'), null);
});

test('Expo token + registration payload validation', () => {
  assert.ok(isExpoPushToken('ExponentPushToken[abcDEF123_-]'));
  assert.ok(isExpoPushToken('ExpoPushToken[abcDEF123]'));
  assert.ok(!isExpoPushToken('fcm-token-123'));
  assert.ok(!isExpoPushToken('ExponentPushToken[]'));
  assert.ok(!isExpoPushToken(''));
  assert.ok(!isExpoPushToken(undefined));

  const payload = buildPushRegistration({
    token: 'ExponentPushToken[abc123]', platform: 'ios',
    deviceName: '  iPhone  ', appVersion: '2.0.0', locale: 'id',
    timezone: 'Asia/Jakarta',
  });
  assert.deepEqual(payload, {
    provider: 'expo', token: 'ExponentPushToken[abc123]', platform: 'ios',
    deviceName: 'iPhone', appVersion: '2.0.0', locale: 'id',
    timezone: 'Asia/Jakarta',
  });
  // Web and malformed tokens can never register; empty optionals omit.
  assert.equal(buildPushRegistration({ token: 'ExponentPushToken[abc123]', platform: 'web' }), null);
  assert.equal(buildPushRegistration({ token: 'junk', platform: 'android' }), null);
  const minimal = buildPushRegistration({
    token: 'ExponentPushToken[abc123]', platform: 'android', deviceName: '   ',
  });
  assert.deepEqual(minimal, {
    provider: 'expo', token: 'ExponentPushToken[abc123]', platform: 'android',
  });
});

test('push-status and device-id parsing tolerate server shapes', () => {
  const status = parsePushServerStatus({
    configured: true,
    providers: ['expo', 'fcm', 42, ''],
    devices: [
      { id: 'dev-1', provider: 'expo', platform: 'android', deviceName: 'Pixel' },
      { deviceId: 'dev-2', provider: 'fcm', platform: 'android' },
      { provider: 'expo', platform: 'ios' },
      'junk',
    ],
  });
  assert.equal(status?.configured, true);
  assert.deepEqual(status?.providers, ['expo', 'fcm']);
  assert.deepEqual(status?.devices.map((d) => d.id), ['dev-1', 'dev-2']);
  assert.equal(parsePushServerStatus({ providers: [] }), null);
  assert.equal(parsePushServerStatus(null), null);
  assert.deepEqual(
    parsePushServerStatus({ configured: false }),
    { configured: false, providers: [], devices: [] },
  );

  assert.equal(parsePushDeviceId({ id: 'dev-9' }), 'dev-9');
  assert.equal(parsePushDeviceId({ device: { id: 'dev-10' } }), 'dev-10');
  assert.equal(parsePushDeviceId({ ok: true }), null);
  assert.equal(parsePushDeviceId(null), null);
});

test('notification deep links are allowlist-only', () => {
  assert.deepEqual(
    parseNotificationPayload({ deepLink: 'inbox', kind: 'reminder', notificationId: 'n-1' }),
    { deepLink: 'inbox', kind: 'reminder', notificationId: 'n-1' },
  );
  assert.equal(parseNotificationPayload({ target: 'review' })?.deepLink, 'review');
  assert.equal(parseNotificationPayload({ route: '/subscription' })?.deepLink, 'subscription');
  assert.equal(parseNotificationPayload({ deepLink: 'lerivo://home' })?.deepLink, 'home');
  assert.equal(parseNotificationPayload({ deepLink: 'notifications' })?.deepLink, 'inbox');
  // Anything outside the allowlist is ignored, never navigated to.
  assert.equal(parseNotificationPayload({ deepLink: 'https://evil.example' }), null);
  assert.equal(parseNotificationPayload({ deepLink: 'settings' }), null);
  assert.equal(parseNotificationPayload({}), null);
  assert.equal(parseNotificationPayload(null), null);
  assert.equal(parseNotificationPayload('inbox'), null);
  // Unknown kinds / unsafe ids are stripped, destination survives.
  const stripped = parseNotificationPayload({
    deepLink: 'inbox', kind: 'spam', notificationId: 'a b@c',
  });
  assert.deepEqual(stripped, { deepLink: 'inbox' });

  assert.deepEqual(routeForDeepLink('inbox'), { tab: 'profile', routeName: 'Notifications' });
  assert.deepEqual(routeForDeepLink('review'), { tab: 'learn', routeName: 'VocabularyReview' });
  assert.deepEqual(routeForDeepLink('subscription'), { tab: 'profile', routeName: 'SubscriptionManage' });
  assert.deepEqual(routeForDeepLink('home'), { tab: 'home', routeName: 'Home' });
});

test('analytics event + property allowlists drop free text and PII', () => {
  assert.ok(isAnalyticsEventName('lesson_completed'));
  assert.ok(!isAnalyticsEventName('transcript_uploaded'));
  assert.equal(makeAnalyticsEvent('nope', {}, 'id-1'), null);

  const event = makeAnalyticsEvent('lesson_completed', {
    lessonId: 'l-daily-1',
    firstCompletion: true,
    scoreBucket: '80-99',
    transcript: 'I had a busy week at work',
    email: 'learner@example.com',
    note: 'free text here',
    nested: { a: 1 },
    planId: 'a'.repeat(100),
  }, 'evt-1');
  assert.deepEqual(event, {
    eventId: 'evt-1',
    eventName: 'lesson_completed',
    properties: { lessonId: 'l-daily-1', firstCompletion: true, scoreBucket: '80-99' },
  });

  assert.deepEqual(
    sanitizeAnalyticsProperties({ platform: 'android', locale: 'id', count: 3 }),
    { platform: 'android', locale: 'id' },
  );
  assert.equal(durationBucket(30), 'under-1m');
  assert.equal(durationBucket(240), '1-5m');
  assert.equal(durationBucket(600), '5-15m');
  assert.equal(durationBucket(3600), '15m-plus');
  assert.equal(scoreBucket(40), 'under-50');
  assert.equal(scoreBucket(100), '100');
  assert.equal(scoreBucket(undefined), undefined);
});

test('analytics queue is consent-gated and opt-out drops the queue', async () => {
  const sent: string[][] = [];
  let seq = 0;
  const client = new AnalyticsClientCore({
    send: async (events) => { sent.push(events.map((e) => e.eventName)); },
    newEventId: () => `evt-${(seq += 1)}`,
    batchSize: 2,
  });

  // No consent: nothing queues, nothing sends.
  assert.equal(client.track('app_opened', { platform: 'web' }), false);
  assert.equal(client.queuedCount, 0);
  await client.flush();
  assert.deepEqual(sent, []);

  client.setConsent(true);
  assert.equal(client.track('app_opened', { platform: 'web' }), true);
  assert.equal(client.track('paywall_viewed', { surface: 'plan-overview' }), true);
  assert.equal(client.track('checkout_started', { planId: 'pro-monthly' }), true);
  assert.equal(client.track('not_allowlisted'), false);
  const result = await client.flush();
  assert.deepEqual(sent, [['app_opened', 'paywall_viewed'], ['checkout_started']]);
  assert.deepEqual(result, { sent: 3, queued: 0 });

  // Opt-out discards whatever is queued.
  client.track('lesson_completed', { lessonId: 'l-1' });
  assert.equal(client.queuedCount, 1);
  client.setConsent(false);
  assert.equal(client.queuedCount, 0);
  await client.flush();
  assert.equal(sent.length, 2);
});

test('analytics flush failure keeps the queue and never throws', async () => {
  let attempts = 0;
  let seq = 0;
  const client = new AnalyticsClientCore({
    send: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
    },
    newEventId: () => `evt-${(seq += 1)}`,
  });
  client.setConsent(true);
  client.track('voice_completed', { durationBucket: '1-5m' });
  const first = await client.flush();
  assert.deepEqual(first, { sent: 0, queued: 1 });
  const second = await client.flush();
  assert.deepEqual(second, { sent: 1, queued: 0 });
});

test('analytics queue is bounded, oldest drops first', async () => {
  const batches: string[] = [];
  let seq = 0;
  const client = new AnalyticsClientCore({
    send: async (events) => { batches.push(...events.map((e) => e.eventId)); },
    newEventId: () => `evt-${(seq += 1)}`,
    maxQueue: 3,
  });
  client.setConsent(true);
  for (let i = 0; i < 5; i += 1) client.track('app_opened');
  assert.equal(client.queuedCount, 3);
  await client.flush();
  assert.deepEqual(batches, ['evt-3', 'evt-4', 'evt-5']);
});

test('wiring: native prompt only from enable paths, contract endpoints used', () => {
  const appContext = read('src/state/AppContext.tsx');
  const push = read('src/data/push.ts');
  const api = read('src/data/api.ts');
  const app = read('App.tsx');

  // Contract endpoints (docs/bmad/63).
  assert.ok(api.includes("'/me/push-devices'"), 'PUT push-devices');
  assert.ok(api.includes('`/me/push-devices/${encodeURIComponent(deviceId)}`'), 'DELETE push-device');
  assert.ok(api.includes("'/me/push-status'"), 'GET push-status');
  assert.ok(api.includes("'/analytics/events'"), 'POST analytics events');

  // The OS prompt lives in exactly one wrapper function and is only
  // called from enablePushReminders (settings toggle / onboarding).
  assert.equal(push.match(/requestPermissionsAsync/g)?.length, 1);
  assert.equal(appContext.match(/requestPushPermission\(\)/g)?.length, 1);
  assert.ok(appContext.includes('enablePushReminders'));

  // Logout revokes the device; token refresh + tap listeners exist.
  assert.ok(appContext.includes('revokePushDevice()'));
  assert.ok(push.includes('addPushTokenListener'));
  assert.ok(push.includes('addNotificationResponseReceivedListener'));
  assert.ok(app.includes('notification_opened'));

  // Old "push not connected" copy is gone from screens and catalogs.
  for (const stale of [
    'preferencesSaveHerePushDeliveryIsNot',
    'preferencesSaveToYourAccountPushDelivery',
    'thisRecordsYourPreferenceOnlyItDoes',
    'recommendationAndSubscriptionNoticesAreNotSent',
  ]) {
    assert.ok(!read('src/screens/progressProfile.tsx').includes(stale), stale);
    assert.ok(!read('src/screens/onboarding.tsx').includes(stale), stale);
    assert.ok(!(stale in strings.en), `stale key ${stale}`);
  }

  // app.json: notifications plugin + Android POST_NOTIFICATIONS.
  const appJson = JSON.parse(read('app.json')) as {
    expo: {
      android: { permissions: string[] };
      plugins: unknown[];
    };
  };
  assert.ok(appJson.expo.android.permissions.includes('android.permission.POST_NOTIFICATIONS'));
  assert.ok(JSON.stringify(appJson.expo.plugins).includes('expo-notifications'));
});

test('audit fixes: deepLink per kind, defaults, enum, producers, copy', () => {
  // H1 contract mirror: server deepLinkForKind values parse per kind.
  const perKind: Record<string, string> = {
    reminder: 'home', streak: 'home', recommendation: 'home',
    review: 'review', subscription: 'subscription', payment: 'subscription',
    product: 'inbox', system: 'inbox',
  };
  for (const [kind, deepLink] of Object.entries(perKind)) {
    assert.deepEqual(
      parseNotificationPayload({ deepLink, kind, notificationId: 'n-1' }),
      { deepLink, kind, notificationId: 'n-1' },
      kind,
    );
  }

  // M1: one default source — 19:00, productUpdates off; AppContext
  // consumes it and marketing consent writes the pref to the server.
  const format = read('src/domain/format.ts');
  assert.ok(format.includes("DEFAULT_REMINDER_TIME = '19:00'"));
  assert.ok(format.includes('productUpdates: false'));
  const appContext = read('src/state/AppContext.tsx');
  assert.ok(appContext.includes('DEFAULT_NOTIFICATION_PREFS'));
  assert.ok(!appContext.includes("reminderTime: '08:00'"));
  assert.ok(appContext.includes('notifications: { productUpdates: granted }'));

  // M3: enum property values locked client-side too.
  assert.deepEqual(
    sanitizeAnalyticsProperties({
      source: 'bebas', surface: 'plan-overview', kind: 'promo',
      deepLink: 'inbox',
    }),
    { surface: 'plan-overview', deepLink: 'inbox' },
  );
  // Copy is pseudonymous, never anonymous; marketing mentions push.
  assert.ok(strings.en.pseudonymousUsageAnalyticsOffByDefault.includes('pseudonymous'));
  assert.ok(strings.id.pseudonymousUsageAnalyticsOffByDefault.includes('pseudonim'));
  assert.ok(strings.en.productUpdatesEmailPush.includes('push'));
  assert.ok(strings.id.productUpdatesEmailPushSeparateOptIn.includes('push'));

  // M4: every allowlisted event has a mobile producer.
  for (const name of [
    'onboarding_started', 'lesson_started', 'voice_started',
    'premium_activated', 'review_completed',
  ]) {
    assert.ok(isAnalyticsEventName(name), name);
  }
  assert.ok(read('src/screens/onboarding.tsx').includes("'onboarding_started'"));
  assert.ok(appContext.includes("'lesson_started'"));
  assert.ok(read('src/screens/tutor.tsx').includes("'voice_started'"));
  assert.ok(appContext.includes("'premium_activated'"));
  assert.ok(appContext.includes("'review_completed'"));

  // L1: inbox union + icons cover streak/review/payment/system.
  const types = read('src/domain/types.ts');
  for (const kind of ['streak', 'review', 'payment', 'system']) {
    assert.ok(types.includes(`'${kind}'`), kind);
    assert.ok(
      read('src/screens/progressProfile.tsx').includes(`${kind}:`),
      `icon ${kind}`,
    );
  }
});
