// Runtime configuration (Expo public env, inlined at bundle time).
//
// - EXPO_PUBLIC_API_URL: base URL of the LERIVO API, e.g.
//   "https://api.lerivo.example/v1" or "http://localhost:8080/v1".
//   A bare origin ("http://localhost:8080") is normalised to ".../v1".
// - EXPO_PUBLIC_DEMO_MODE: the ONLY way to get the mock/seed build.
//   Set to "1" or "true" explicitly. Without it the app talks to the
//   real API; if the API URL is missing or unreachable the app shows an
//   honest error/offline state — it never falls back to seed data.
const rawDemo = (process.env.EXPO_PUBLIC_DEMO_MODE ?? '').trim().toLowerCase();
export const DEMO_MODE = rawDemo === '1' || rawDemo === 'true';

function normaliseBaseUrl(raw: string | undefined): string | null {
  const value = (raw ?? '').trim().replace(/\/+$/, '');
  if (!value) return null;
  // Bare origin without a path -> append the contract version prefix.
  if (/^https?:\/\/[^/]+$/i.test(value)) return `${value}/v1`;
  return value;
}

export const API_BASE_URL: string | null = DEMO_MODE
  ? null
  : normaliseBaseUrl(process.env.EXPO_PUBLIC_API_URL);
