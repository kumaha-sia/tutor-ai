// Pure push-notification core (docs/bmad/63 + 65): permission/config
// status resolution, Expo token + registration payload validation,
// server push-status parsing, and notification deep-link allowlist.
// No React Native / Expo imports here so every rule is unit-testable
// in plain Node (tests/pushAnalytics.test.ts). The native wrapper
// lives in push.ts; this module never prompts and never sends.

export type PushPlatform = 'ios' | 'android';

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

/**
 * Honest UI status for push on this device. Every non-registered kind
 * is a real, explainable state — the settings screen renders copy for
 * exactly this kind and never claims delivery it cannot prove.
 */
export type PushUiKind =
  | 'unknown' // not checked yet (or server status not loaded)
  | 'demo' // demo build: no account, no backend
  | 'web-unsupported' // web build: native push does not exist here
  | 'no-project-id' // EAS projectId missing from the build config
  | 'permission-denied' // OS permission refused by the user
  | 'permission-undetermined' // OS permission not asked yet
  | 'not-configured' // server has no push provider configured
  | 'ready' // permission + server OK, device not registered yet
  | 'registered' // device registered and server configured
  | 'error'; // status check / registration failed

export interface PushDeviceSummary {
  id: string;
  provider: string;
  platform: string;
  deviceName?: string;
  appVersion?: string;
  lastSeenAt?: string;
}

export interface PushServerStatus {
  configured: boolean;
  providers: string[];
  devices: PushDeviceSummary[];
}

export interface PushUiState {
  kind: PushUiKind;
  /** null until GET /v1/me/push-status has answered. */
  serverConfigured: boolean | null;
  /** True when this device has a registration the server knows. */
  deviceRegistered: boolean;
  permission: PushPermission;
}

export const initialPushUiState = (): PushUiState => ({
  kind: 'unknown',
  serverConfigured: null,
  deviceRegistered: false,
  permission: 'undetermined',
});

export interface PushStatusInputs {
  demo: boolean;
  /** React Native Platform.OS value ('ios' | 'android' | 'web' | …). */
  platform: string;
  projectId: string | null;
  permission: PushPermission;
  serverConfigured: boolean | null;
  deviceRegistered: boolean;
}

/**
 * Resolve the single honest status to show. Order matters: a missing
 * projectId is reported before any OS prompt would be wasted, and a
 * denied permission is reported before server configuration because
 * the user can act on it.
 */
export function resolvePushUiKind(input: PushStatusInputs): PushUiKind {
  if (input.demo) return 'demo';
  if (input.platform !== 'ios' && input.platform !== 'android') return 'web-unsupported';
  if (!input.projectId) return 'no-project-id';
  if (input.permission === 'denied') return 'permission-denied';
  if (input.permission === 'undetermined' || input.permission === 'unsupported') {
    return 'permission-undetermined';
  }
  if (input.serverConfigured === null) return 'unknown';
  if (!input.serverConfigured) return 'not-configured';
  return input.deviceRegistered ? 'registered' : 'ready';
}

/** i18n keys for each status; defined in i18n/strings.ts (ID + EN). */
export type PushCopyKey =
  | 'pushStatusChecking'
  | 'pushStatusDemo'
  | 'pushStatusWeb'
  | 'pushStatusNoProjectId'
  | 'pushStatusPermissionDenied'
  | 'pushStatusPermissionUndetermined'
  | 'pushStatusNotConfigured'
  | 'pushStatusNotConfiguredRegistered'
  | 'pushStatusReady'
  | 'pushStatusRegistered'
  | 'pushStatusError';

export function pushCopyKey(kind: PushUiKind, deviceRegistered: boolean): PushCopyKey {
  switch (kind) {
    case 'demo': return 'pushStatusDemo';
    case 'web-unsupported': return 'pushStatusWeb';
    case 'no-project-id': return 'pushStatusNoProjectId';
    case 'permission-denied': return 'pushStatusPermissionDenied';
    case 'permission-undetermined': return 'pushStatusPermissionUndetermined';
    case 'not-configured':
      return deviceRegistered ? 'pushStatusNotConfiguredRegistered' : 'pushStatusNotConfigured';
    case 'ready': return 'pushStatusReady';
    case 'registered': return 'pushStatusRegistered';
    case 'error': return 'pushStatusError';
    case 'unknown':
    default: return 'pushStatusChecking';
  }
}

/** Expo push tokens look like ExponentPushToken[xxxx] (or ExpoPushToken[…]). */
export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && /^Expo(?:nent)?PushToken\[[^\]\s]{4,256}\]$/.test(token.trim());
}

const shortString = (value: unknown, max: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
};

/**
 * Read the EAS projectId out of Expo Constants shapes without importing
 * expo-constants: Constants.expoConfig.extra.eas.projectId, falling
 * back to Constants.easConfig.projectId. Empty/missing stays null so
 * the UI can say the build is not push-ready instead of prompting.
 */
export function extractEasProjectId(constantsLike: unknown): string | null {
  if (!constantsLike || typeof constantsLike !== 'object') return null;
  const c = constantsLike as {
    expoConfig?: { extra?: { eas?: { projectId?: unknown } } } | null;
    easConfig?: { projectId?: unknown } | null;
  };
  const fromExtra = shortString(c.expoConfig?.extra?.eas?.projectId, 128);
  if (fromExtra) return fromExtra;
  return shortString(c.easConfig?.projectId, 128) ?? null;
}

export interface PushRegistrationPayload {
  provider: 'expo';
  token: string;
  platform: PushPlatform;
  deviceName?: string;
  appVersion?: string;
  locale?: string;
  timezone?: string;
}

/**
 * Build the PUT /v1/me/push-devices body, or null when the token or
 * platform cannot be registered (web, malformed token). Optional
 * fields are trimmed, length-capped, and omitted when empty.
 */
export function buildPushRegistration(input: {
  token: unknown;
  platform: string;
  deviceName?: string;
  appVersion?: string;
  locale?: string;
  timezone?: string;
}): PushRegistrationPayload | null {
  if (!isExpoPushToken(input.token)) return null;
  if (input.platform !== 'ios' && input.platform !== 'android') return null;
  const payload: PushRegistrationPayload = {
    provider: 'expo',
    token: input.token.trim(),
    platform: input.platform,
  };
  const deviceName = shortString(input.deviceName, 80);
  if (deviceName) payload.deviceName = deviceName;
  const appVersion = shortString(input.appVersion, 32);
  if (appVersion) payload.appVersion = appVersion;
  const locale = shortString(input.locale, 16);
  if (locale) payload.locale = locale;
  const timezone = shortString(input.timezone, 64);
  if (timezone) payload.timezone = timezone;
  return payload;
}

/** Parse GET /v1/me/push-status; null when the shape is unusable. */
export function parsePushServerStatus(raw: unknown): PushServerStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { configured?: unknown; providers?: unknown; devices?: unknown };
  if (typeof r.configured !== 'boolean') return null;
  const providers = Array.isArray(r.providers)
    ? r.providers.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p) => p.trim().slice(0, 32))
    : [];
  const devices: PushDeviceSummary[] = [];
  if (Array.isArray(r.devices)) {
    for (const item of r.devices) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      const id = shortString(d.id ?? d.deviceId, 128);
      if (!id) continue;
      devices.push({
        id,
        provider: shortString(d.provider, 32) ?? '',
        platform: shortString(d.platform, 16) ?? '',
        deviceName: shortString(d.deviceName, 80),
        appVersion: shortString(d.appVersion, 32),
        lastSeenAt: shortString(d.lastSeenAt ?? d.updatedAt ?? d.createdAt, 64),
      });
    }
  }
  return { configured: r.configured, providers, devices };
}

/** Device id out of a PUT /v1/me/push-devices response, if present. */
export function parsePushDeviceId(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { id?: unknown; deviceId?: unknown; device?: unknown };
  const direct = shortString(r.id ?? r.deviceId, 128);
  if (direct) return direct;
  if (r.device && typeof r.device === 'object') {
    const nested = r.device as { id?: unknown; deviceId?: unknown };
    return shortString(nested.id ?? nested.deviceId, 128) ?? null;
  }
  return null;
}

/* ---------------- notification deep links (allowlist) ---------------- */

export type PushDeepLink = 'inbox' | 'review' | 'subscription' | 'home';

export interface ParsedNotificationPayload {
  deepLink: PushDeepLink;
  kind?: string;
  notificationId?: string;
}

const DEEP_LINK_ALIASES: Record<string, PushDeepLink> = {
  inbox: 'inbox',
  notifications: 'inbox',
  notification: 'inbox',
  review: 'review',
  'vocabulary-review': 'review',
  vocabularyreview: 'review',
  subscription: 'subscription',
  plan: 'subscription',
  plans: 'subscription',
  home: 'home',
};

const NOTIFICATION_KINDS = new Set([
  'reminder', 'streak', 'review', 'recommendation', 'subscription',
  'payment', 'product', 'system',
]);

/**
 * Parse a notification's data payload. Only allowlisted destinations
 * survive — an unknown target returns null and the tap is ignored
 * rather than navigating somewhere arbitrary from a push payload.
 */
export function parseNotificationPayload(data: unknown): ParsedNotificationPayload | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const candidate = d.deepLink ?? d.target ?? d.route ?? d.screen;
  if (typeof candidate !== 'string') return null;
  const normalized = candidate.trim().toLowerCase()
    .replace(/^lerivo:\/\//, '')
    .replace(/^\/+/, '')
    .split(/[?#]/)[0];
  const deepLink = DEEP_LINK_ALIASES[normalized];
  if (!deepLink) return null;
  const parsed: ParsedNotificationPayload = { deepLink };
  const kind = shortString(d.kind, 32)?.toLowerCase();
  if (kind && NOTIFICATION_KINDS.has(kind)) parsed.kind = kind;
  const notificationId = shortString(d.notificationId ?? d.id, 64);
  if (notificationId && /^[A-Za-z0-9._-]+$/.test(notificationId)) {
    parsed.notificationId = notificationId;
  }
  return parsed;
}

/** Where an allowlisted deep link lands in the tab/stack shell. */
export function routeForDeepLink(link: PushDeepLink): {
  tab: 'home' | 'learn' | 'profile';
  routeName: 'Home' | 'VocabularyReview' | 'SubscriptionManage' | 'Notifications';
} {
  switch (link) {
    case 'review': return { tab: 'learn', routeName: 'VocabularyReview' };
    case 'subscription': return { tab: 'profile', routeName: 'SubscriptionManage' };
    case 'inbox': return { tab: 'profile', routeName: 'Notifications' };
    case 'home':
    default: return { tab: 'home', routeName: 'Home' };
  }
}
