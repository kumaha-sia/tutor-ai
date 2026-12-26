// Native push wrapper (docs/bmad/63 + 65): expo-notifications +
// expo-constants behind the pure rules in pushCore.ts.
//
// Ground rules:
// - The OS permission prompt only ever fires from
//   requestPushPermission(), which callers invoke solely when the user
//   turns reminders on (Notifications settings / onboarding choice).
//   Reading status, token refresh, and deep-link listening never prompt.
// - Web and demo builds never touch the native module functions; the
//   UI reports their honest status instead.
// - The Expo token itself is never persisted. Only the server device
//   id is kept locally so logout can revoke exactly this device.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { deviceTimezone, userApi } from './api';
import { DEMO_MODE } from './config';
import { clearDraft, readDraft, writeDraft } from './localDrafts';
import {
  buildPushRegistration, extractEasProjectId, parseNotificationPayload,
  ParsedNotificationPayload, PushPermission,
} from './pushCore';

const PUSH_DEVICE_ID_KEY = 'lerivo.push.deviceId';

export const isNativePushPlatform = (): boolean =>
  Platform.OS === 'ios' || Platform.OS === 'android';

/** EAS projectId from the build config; null until EAS is set up. */
export const easProjectId = (): string | null => extractEasProjectId(Constants);

let handlerInstalled = false;
/** Foreground presentation: show the alert, no sound/badge surprises. */
function installNotificationHandler(): void {
  if (handlerInstalled || !isNativePushPlatform()) return;
  handlerInstalled = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function toPermission(status: string, granted: boolean): PushPermission {
  if (granted || status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}

/** Current OS permission without prompting. */
export async function getPushPermission(): Promise<PushPermission> {
  if (!isNativePushPlatform()) return 'unsupported';
  try {
    const result = await Notifications.getPermissionsAsync();
    return toPermission(result.status, result.granted);
  } catch {
    return 'undetermined';
  }
}

/**
 * Ask the OS for notification permission. Call ONLY from an explicit
 * user action (enabling reminders). iOS provisional/alarm options are
 * not requested; a plain alert/badge/sound ask is the honest one.
 */
export async function requestPushPermission(): Promise<PushPermission> {
  if (!isNativePushPlatform()) return 'unsupported';
  installNotificationHandler();
  const result = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return toPermission(result.status, result.granted);
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'LERIVO',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/**
 * Fetch this device's Expo push token. Requires a granted permission
 * and a real EAS projectId; throws otherwise (callers surface the
 * honest status instead of retrying/nagging).
 */
export async function fetchExpoPushToken(projectId: string): Promise<string> {
  installNotificationHandler();
  await ensureAndroidChannel();
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  return token.data;
}

// Token obtained during onboarding (before an account exists) is kept
// in memory only and registered right after sign-in; it is never
// written to storage.
let pendingToken: string | null = null;
export const setPendingPushToken = (token: string | null): void => { pendingToken = token; };
export const takePendingPushToken = (): string | null => {
  const token = pendingToken;
  pendingToken = null;
  return token;
};

/**
 * Register (or refresh) this device's token with the backend and
 * remember the server device id for logout revocation. Returns the
 * device id when known.
 */
export async function registerPushDevice(token: string, locale: string): Promise<string | null> {
  const payload = buildPushRegistration({
    token,
    platform: Platform.OS,
    deviceName: Constants.deviceName ?? undefined,
    appVersion: Constants.expoConfig?.version ?? undefined,
    locale,
    timezone: deviceTimezone(),
  });
  if (!payload) return null;
  let deviceId = await userApi.registerPushDevice(payload);
  if (!deviceId) {
    // The PUT response carried no id: adopt the most recently seen
    // device for this platform from push-status (the one just
    // registered) so logout can still revoke it.
    const status = await userApi.pushStatus().catch(() => null);
    const mine = (status?.devices ?? [])
      .filter((d) => d.platform === Platform.OS)
      .sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''));
    deviceId = mine[0]?.id ?? null;
  }
  if (deviceId) writeDraft(PUSH_DEVICE_ID_KEY, deviceId);
  return deviceId;
}

export const storedPushDeviceId = (): Promise<string | null> => readDraft(PUSH_DEVICE_ID_KEY);

/** Revoke this device's registration (logout). Best-effort by caller. */
export async function revokePushDevice(): Promise<boolean> {
  const deviceId = await storedPushDeviceId();
  if (!deviceId) return false;
  await userApi.deletePushDevice(deviceId);
  clearDraft(PUSH_DEVICE_ID_KEY);
  return true;
}

/**
 * Token rotation listener. Fires only on native; the callback
 * re-registers when signed in with reminders on. Never prompts.
 */
export function addPushTokenRefreshListener(
  onToken: (token: string) => void,
): () => void {
  if (!isNativePushPlatform() || DEMO_MODE) return () => undefined;
  installNotificationHandler();
  const subscription = Notifications.addPushTokenListener((token) => {
    if (token?.data) onToken(String(token.data));
  });
  return () => subscription.remove();
}

/**
 * Notification-tap listener with the deep-link allowlist applied;
 * payloads outside the allowlist are ignored entirely.
 */
export function addNotificationTapListener(
  onTap: (payload: ParsedNotificationPayload) => void,
): () => void {
  if (!isNativePushPlatform() || DEMO_MODE) return () => undefined;
  installNotificationHandler();
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const parsed = parseNotificationPayload(
      response.notification.request.content.data,
    );
    if (parsed) onTap(parsed);
  });
  return () => subscription.remove();
}

/** The tap that cold-started the app, if any (allowlist applied). */
export async function lastNotificationTap(): Promise<ParsedNotificationPayload | null> {
  if (!isNativePushPlatform() || DEMO_MODE) return null;
  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    if (!response) return null;
    return parseNotificationPayload(response.notification.request.content.data);
  } catch {
    return null;
  }
}
