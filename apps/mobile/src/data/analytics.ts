// Product-analytics client wiring (docs/bmad/63 + 65): the pure
// consent-gated queue from analyticsCore.ts bound to the real API.
// AppContext owns the consent truth (privacy.analyticsConsent +
// signed-in + non-demo) and pushes it here via setAnalyticsConsent;
// screens/actions only call trackAnalyticsEvent. Failures are silent
// by design — analytics must never disturb the learning UX.
import { userApi } from './api';
import { AnalyticsClientCore, AnalyticsEventName } from './analyticsCore';
import { newIdempotencyKey } from './httpClient';

const FLUSH_INTERVAL_MS = 15000;
const FLUSH_BATCH_TRIGGER = 10;

const client = new AnalyticsClientCore({
  send: (events) => userApi.sendAnalyticsEvents(events),
  newEventId: () => newIdempotencyKey(),
  batchSize: 20,
  maxQueue: 100,
});

let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void client.flush();
  }, FLUSH_INTERVAL_MS);
}

/**
 * Sync the consent gate. Turning it off drops the queued events and
 * cancels any pending flush (opt-out / logout / demo / signed out).
 */
export function setAnalyticsConsent(enabled: boolean): void {
  client.setConsent(enabled);
  if (!enabled && flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

export const analyticsConsentEnabled = (): boolean => client.consentEnabled;

/**
 * Queue one allowlisted event with short structured properties.
 * No-ops without consent; flushes promptly once a batch fills.
 */
export function trackAnalyticsEvent(
  name: AnalyticsEventName,
  properties?: Record<string, unknown>,
): void {
  if (!client.track(name, properties)) return;
  if (client.queuedCount >= FLUSH_BATCH_TRIGGER) {
    void client.flush();
  } else {
    scheduleFlush();
  }
}

/** Best-effort immediate flush (e.g. before sign-out completes). */
export function flushAnalytics(): Promise<{ sent: number; queued: number }> {
  return client.flush();
}
