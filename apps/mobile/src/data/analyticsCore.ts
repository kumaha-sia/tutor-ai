// Pure product-analytics core (docs/bmad/63 + 65): event allowlist,
// structured-property sanitising, and a consent-gated batching queue.
// No React Native / network imports — the sender is injected by
// analytics.ts, so every rule here is unit-testable in plain Node.
//
// Privacy contract: events are only queued while analytics consent is
// on, opting out drops the queue, and properties are short structured
// values from a key allowlist. Free text, transcripts, emails, and
// other PII can never ride along: unknown keys are dropped and string
// values with whitespace or '@' (sentences, addresses) are dropped.

export const ANALYTICS_EVENTS = [
  'app_opened',
  'onboarding_started',
  'onboarding_completed',
  'lesson_started',
  'lesson_completed',
  'voice_started',
  'voice_completed',
  'paywall_viewed',
  'checkout_started',
  'premium_activated',
  'review_completed',
  'notification_opened',
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

const EVENT_SET: ReadonlySet<string> = new Set(ANALYTICS_EVENTS);

export function isAnalyticsEventName(name: unknown): name is AnalyticsEventName {
  return typeof name === 'string' && EVENT_SET.has(name);
}

/** Property keys that may ever leave the device. */
export const ANALYTICS_PROPERTY_KEYS = [
  'platform',
  'locale',
  'appVersion',
  'lessonId',
  'planId',
  'surface',
  'deepLink',
  'kind',
  'durationBucket',
  'scoreBucket',
  'firstCompletion',
  'passed',
  'source',
] as const;

const PROPERTY_KEY_SET: ReadonlySet<string> = new Set(ANALYTICS_PROPERTY_KEYS);

/** Locked enum values for context properties (M3) — mirrors the
 *  server analyticsEnumProperties; anything else is dropped here
 *  instead of rejecting the whole batch server-side. */
export const ANALYTICS_PROPERTY_ENUMS: Record<string, readonly string[]> = {
  source: ['app', 'home', 'onboarding', 'lesson', 'voice', 'review',
    'paywall', 'checkout', 'notification', 'profile'],
  surface: ['plan-overview', 'plan-comparison', 'home', 'lesson',
    'voice', 'review', 'onboarding', 'profile', 'notifications',
    'subscription'],
  kind: ['reminder', 'streak', 'review', 'recommendation',
    'subscription', 'payment', 'product', 'system'],
  deepLink: ['inbox', 'review', 'subscription', 'home'],
};

export type AnalyticsPropertyValue = string | number | boolean;
export type AnalyticsProperties = Record<string, AnalyticsPropertyValue>;

const MAX_PROPERTIES = 8;
const MAX_STRING_LENGTH = 64;

/**
 * Keep only allowlisted keys with short structured values. Strings
 * must be single tokens (ids, buckets, enums): anything containing
 * whitespace or '@', or longer than 64 chars, is dropped rather than
 * truncated into something that still looks like free text.
 */
export function sanitizeAnalyticsProperties(
  input: Record<string, unknown> | undefined | null,
): AnalyticsProperties {
  const out: AnalyticsProperties = {};
  if (!input || typeof input !== 'object') return out;
  for (const [key, value] of Object.entries(input)) {
    if (Object.keys(out).length >= MAX_PROPERTIES) break;
    if (!PROPERTY_KEY_SET.has(key)) continue;
    if (typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = value;
    } else if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > MAX_STRING_LENGTH) continue;
      if (/\s/.test(trimmed) || trimmed.includes('@')) continue;
      const enumValues = ANALYTICS_PROPERTY_ENUMS[key];
      if (enumValues && !enumValues.includes(trimmed)) continue;
      out[key] = trimmed;
    }
    // Objects/arrays/null/undefined never leave the device.
  }
  return out;
}

export interface AnalyticsEvent {
  eventId: string;
  eventName: AnalyticsEventName;
  properties: AnalyticsProperties;
}

/** Build one wire event, or null when the name is not allowlisted. */
export function makeAnalyticsEvent(
  name: string,
  properties: Record<string, unknown> | undefined,
  eventId: string,
): AnalyticsEvent | null {
  if (!isAnalyticsEventName(name)) return null;
  if (!eventId || typeof eventId !== 'string') return null;
  return {
    eventId: eventId.slice(0, 128),
    eventName: name,
    properties: sanitizeAnalyticsProperties(properties),
  };
}

/** Coarse duration bucket so raw seconds never need to be sent. */
export function durationBucket(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 60) return 'under-1m';
  if (seconds < 300) return '1-5m';
  if (seconds < 900) return '5-15m';
  return '15m-plus';
}

/** Coarse score bucket so exact scores stay on the server record. */
export function scoreBucket(scorePercent: number | undefined): string | undefined {
  if (scorePercent === undefined || !Number.isFinite(scorePercent)) return undefined;
  if (scorePercent < 50) return 'under-50';
  if (scorePercent < 80) return '50-79';
  if (scorePercent < 100) return '80-99';
  return '100';
}

export type AnalyticsSender = (events: AnalyticsEvent[]) => Promise<void>;

export interface AnalyticsClientCoreOptions {
  send: AnalyticsSender;
  newEventId: () => string;
  /** Events per POST batch (default 20). */
  batchSize?: number;
  /** Queue cap; oldest events drop first (default 100). */
  maxQueue?: number;
}

/**
 * Consent-gated in-memory queue. track() is a no-op without consent;
 * setConsent(false) discards everything queued. flush() sends batches
 * in order and never throws — a failed batch stays queued (bounded)
 * for the next flush so analytics can never break the UX.
 */
export class AnalyticsClientCore {
  private readonly send: AnalyticsSender;
  private readonly newEventId: () => string;
  private readonly batchSize: number;
  private readonly maxQueue: number;
  private queue: AnalyticsEvent[] = [];
  private consent = false;
  private flushing: Promise<{ sent: number; queued: number }> | null = null;

  constructor(options: AnalyticsClientCoreOptions) {
    this.send = options.send;
    this.newEventId = options.newEventId;
    this.batchSize = Math.max(1, options.batchSize ?? 20);
    this.maxQueue = Math.max(1, options.maxQueue ?? 100);
  }

  get consentEnabled(): boolean {
    return this.consent;
  }

  get queuedCount(): number {
    return this.queue.length;
  }

  /** Turning consent off drops the queue immediately (opt-out). */
  setConsent(enabled: boolean): void {
    this.consent = enabled;
    if (!enabled) this.queue = [];
  }

  /** Queue one event. Returns false when dropped (no consent / not allowlisted). */
  track(name: string, properties?: Record<string, unknown>): boolean {
    if (!this.consent) return false;
    const event = makeAnalyticsEvent(name, properties, this.newEventId());
    if (!event) return false;
    this.queue.push(event);
    if (this.queue.length > this.maxQueue) {
      this.queue.splice(0, this.queue.length - this.maxQueue);
    }
    return true;
  }

  /**
   * Send queued events in batches. Concurrent calls share one run.
   * On failure the unsent remainder stays queued; nothing throws.
   */
  flush(): Promise<{ sent: number; queued: number }> {
    if (this.flushing) return this.flushing;
    const run = (async () => {
      let sent = 0;
      while (this.consent && this.queue.length > 0) {
        const batch = this.queue.slice(0, this.batchSize);
        try {
          await this.send(batch);
        } catch {
          break; // keep the batch queued for a later flush
        }
        // Remove exactly the events that were sent; events tracked
        // while awaiting stay queued, and an opt-out during the send
        // already cleared the queue.
        const sentIds = new Set(batch.map((e) => e.eventId));
        this.queue = this.queue.filter((e) => !sentIds.has(e.eventId));
        sent += batch.length;
      }
      return { sent, queued: this.queue.length };
    })();
    this.flushing = run.finally(() => { this.flushing = null; });
    return this.flushing;
  }
}
