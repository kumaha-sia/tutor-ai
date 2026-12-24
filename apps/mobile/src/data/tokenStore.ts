// Refresh-token persistence.
//
// Native (iOS/Android): expo-secure-store (Keychain / Keystore-backed
// encrypted storage) — the secure option Expo provides.
// Web limitation: expo-secure-store has no web implementation, so on web
// the refresh token falls back to localStorage, which is readable by any
// script running on the origin (XSS-exposed) and is NOT equivalent to
// secure storage. The web build is a preview surface; treat a web
// session as lower-assurance and prefer short refresh lifetimes there.
// The access token is never persisted — it lives in memory only
// (see httpClient.ts).
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const REFRESH_KEY = 'lerivo.refreshToken';

/** Secure storage must never hang startup: race it against a limit. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      setTimeout(() => reject(new Error('secure storage timed out')), ms);
    }),
  ]);
}

export async function loadRefreshToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(REFRESH_KEY) : null;
    }
    return await withTimeout(SecureStore.getItemAsync(REFRESH_KEY), 5000);
  } catch {
    return null;
  }
}

export async function saveRefreshToken(token: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return;
      if (token) localStorage.setItem(REFRESH_KEY, token);
      else localStorage.removeItem(REFRESH_KEY);
      return;
    }
    if (token) await SecureStore.setItemAsync(REFRESH_KEY, token);
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  } catch {
    // Storage failure must not crash auth; the session simply will not
    // survive a restart and the user signs in again.
  }
}
