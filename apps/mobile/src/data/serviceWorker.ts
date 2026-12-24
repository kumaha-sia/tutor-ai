// Registers the web shell service worker (public/sw.js, QA29 S7)
// so an offline reload renders the app's honest offline state
// instead of the browser error page. Web only; failures are silent
// (the app still works online without it).
import { Platform } from 'react-native';

export function registerServiceWorker(): void {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  try {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  } catch { /* unsupported: online behaviour unchanged */ }
}
