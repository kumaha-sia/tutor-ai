// Local draft persistence (onboarding / assessment / lesson answers).
// Web: localStorage (synchronous, so a refresh restores before first
// paint of the form). Native: expo-secure-store (async). Drafts are
// keyed by user id where an account exists so one account's answers
// are never restored into another account on the same device.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export const onboardingDraftKey = 'lerivo.draft.onboarding';
export const registerDraftKey = 'lerivo.draft.register';
export const appLanguageKey = 'lerivo.appLanguage';
/** Last voice/conversation setup for one-tap speaking (doc 75). */
export const lastVoiceSetupKey = 'lerivo.lastVoiceSetup';
/** Explicit in-app reduced-motion choice ('1'/'0'); absent = follow OS. */
export const reducedMotionKey = 'lerivo.reducedMotion';
/** QA32 S3: last-loaded bootstrap for honest offline restore. */
export const bootstrapSnapshotKey = 'lerivo.bootstrap.snapshot.v1';
export const assessmentDraftKey = (userId: string, typeId: string) =>
  `lerivo.draft.assessment.${userId}.${typeId}`;
export const lessonDraftKey = (userId: string, lessonId: string) =>
  `lerivo.draft.lesson.${userId}.${lessonId}`;

const isWeb = () => Platform.OS === 'web' && typeof localStorage !== 'undefined';

/** Synchronous read on web (refresh restore); null on native. */
export function readDraftSync(key: string): string | null {
  try { return isWeb() ? localStorage.getItem(key) : null; } catch { return null; }
}

export async function readDraft(key: string): Promise<string | null> {
  const sync = readDraftSync(key);
  if (sync !== null || isWeb()) return sync;
  try { return await SecureStore.getItemAsync(key); } catch { return null; }
}

export function writeDraft(key: string, value: string): void {
  try {
    if (isWeb()) { localStorage.setItem(key, value); return; }
    void SecureStore.setItemAsync(key, value).catch(() => undefined);
  } catch { /* storage full/blocked: draft stays in memory only */ }
}

export function clearDraft(key: string): void {
  try {
    if (isWeb()) { localStorage.removeItem(key); return; }
    void SecureStore.deleteItemAsync(key).catch(() => undefined);
  } catch { /* ignore */ }
}
