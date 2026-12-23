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

export async function loadRefreshToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(REFRESH_KEY) : null;
    }
    return await SecureStore.getItemAsync(REFRESH_KEY);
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
