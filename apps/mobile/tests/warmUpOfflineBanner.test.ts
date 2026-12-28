// Regression test doc 79 -> 80: a warmUpApi() health ping that
// finishes failing AFTER a successful bootstrap must not light the
// offline banner on Welcome (stale last-writer-wins connectivity).
// The warm-up result is intentionally ignored by design; bootstrap
// and real requests surface genuine connectivity. A genuine request
// failure must still light the banner, and a later success clear it.
// Run: npm run test:warmup
import assert from 'node:assert/strict';
import Module from 'node:module';
import { test } from 'node:test';

// httpClient reads EXPO_PUBLIC_API_URL at module load (config.ts) and
// pulls tokenStore -> react-native/expo-secure-store, neither of
// which loads under plain Node. Stub those two native modules and
// require httpClient only after the env is set.
process.env.EXPO_PUBLIC_API_URL = 'http://api.test/v1';
delete process.env.EXPO_PUBLIC_DEMO_MODE;
type LoadFn = (request: string, ...rest: unknown[]) => unknown;
const moduleInternals = Module as unknown as { _load: LoadFn };
const originalLoad = moduleInternals._load;
moduleInternals._load = function load(request: string, ...rest: unknown[]): unknown {
  if (request === 'react-native') return { Platform: { OS: 'web' } };
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async () => null,
      setItemAsync: async () => undefined,
      deleteItemAsync: async () => undefined,
    };
  }
  return originalLoad.call(this, request, ...rest);
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const httpClient = require('../src/data/httpClient') as typeof import('../src/data/httpClient');
moduleInternals._load = originalLoad;

// Accelerate the GET retry backoff (700/1800 ms) and unref the 20 s
// request timers so the test is fast and the process can exit.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
  const timer = realSetTimeout(fn, ms === 700 || ms === 1800 ? 1 : ms, ...args);
  if ((ms ?? 0) >= 20000) (timer as unknown as { unref?: () => void }).unref?.();
  return timer;
}) as typeof globalThis.setTimeout;

const okResponse = {
  status: 200,
  ok: true,
  text: async () => '{"ok":true}',
  headers: { get: () => null },
};
const flush = () => new Promise<void>((resolve) => { realSetTimeout(resolve, 50); });

// Mirrors AppContext's connectivity handler: offline = !online.
let offline = false;
const connectivityEvents: boolean[] = [];
httpClient.setConnectivityHandler((online) => {
  connectivityEvents.push(online);
  offline = !online;
});

test('doc80: warmUp failure completing after bootstrap success keeps banner off', async () => {
  let rejectHealth: (e: Error) => void = () => undefined;
  let healthCalls = 0;
  (globalThis as { fetch: unknown }).fetch = (url: string) => {
    if (String(url).endsWith('/health')) {
      healthCalls += 1;
      // First health attempt hangs (started before the host woke);
      // its retries fail fast.
      if (healthCalls === 1) {
        return new Promise((_resolve, reject) => { rejectHealth = reject; });
      }
      return Promise.reject(new Error('unreachable'));
    }
    return Promise.resolve(okResponse);
  };

  httpClient.warmUpApi();
  // Bootstrap (a real request) succeeds while the ping is in flight.
  await httpClient.apiRequest('/me/bootstrap');
  assert.equal(offline, false, 'bootstrap success: banner off');

  // Now the stale ping completes failing, retries included.
  rejectHealth(new Error('unreachable'));
  await flush();

  assert.ok(healthCalls >= 1, 'warm-up ping actually fired');
  // Only the real bootstrap request reported connectivity; the
  // ignored ping (success or failure) must never drive the banner.
  assert.deepEqual(connectivityEvents, [true]);
  assert.equal(offline, false,
    `stale warmUp failure lit the offline banner (events: ${connectivityEvents.join(',')})`);
});

test('doc80: genuine request failure still lights banner, success clears it', async () => {
  (globalThis as { fetch: unknown }).fetch = () => Promise.reject(new Error('unreachable'));
  await assert.rejects(httpClient.apiRequest('/me/bootstrap'));
  assert.equal(offline, true, 'genuine transport failure: banner on');

  (globalThis as { fetch: unknown }).fetch = () => Promise.resolve(okResponse);
  await httpClient.apiRequest('/me/bootstrap');
  assert.equal(offline, false, 'later real success clears the banner');
});
