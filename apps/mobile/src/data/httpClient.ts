// HTTP client for the LERIVO API (docs/bmad/04-api-contract.md).
// - Bearer access token held in memory only; refresh token persisted via
//   tokenStore (secure storage on native, localStorage on web).
// - On 401 UNAUTHENTICATED, one shared refresh is attempted and the
//   original request retried once (contract §3).
// - Error envelope {error:{code,message,details,requestId}} maps to
//   RepositoryError; network failure maps to NETWORK_OFFLINE. Nothing
//   here ever substitutes seed/mock data.
import { API_BASE_URL } from './config';
import { RepositoryError } from './repository';
import { loadRefreshToken, saveRefreshToken } from './tokenStore';

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
}

let accessToken: string | null = null;
let accessTokenExpiresAt: string | null = null;
let refreshToken: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null) {
  sessionExpiredHandler = handler;
}

export function getAccessTokenExpiresAt(): string | null {
  return accessTokenExpiresAt;
}

export async function setSessionTokens(tokens: SessionTokens | null): Promise<void> {
  accessToken = tokens?.accessToken ?? null;
  accessTokenExpiresAt = tokens?.accessTokenExpiresAt ?? null;
  refreshToken = tokens?.refreshToken ?? null;
  await saveRefreshToken(refreshToken);
}

export async function hasStoredSession(): Promise<boolean> {
  if (refreshToken) return true;
  refreshToken = await loadRefreshToken();
  return Boolean(refreshToken);
}

export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const OFFLINE_MESSAGE = 'Cannot reach the LERIVO server. Check your connection and try again.';
const NOT_CONFIGURED_MESSAGE =
  'The LERIVO API is not configured in this build (EXPO_PUBLIC_API_URL is not set). No sample data is shown instead.';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Send Authorization header when a token exists (default true). */
  auth?: boolean;
  idempotencyKey?: string;
  /** Internal: prevents refresh loops. */
  isRetry?: boolean;
}

async function rawRequest<T>(path: string, opts: RequestOptions): Promise<T> {
  if (!API_BASE_URL) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', NOT_CONFIGURED_MESSAGE);
  }
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': 'id',
    'X-Request-Id': newIdempotencyKey(),
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new RepositoryError('NETWORK_OFFLINE', OFFLINE_MESSAGE);
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text().catch(() => '');
  let parsed: unknown = null;
  if (text) {
    try { parsed = JSON.parse(text); } catch { parsed = null; }
  }
  if (!response.ok) {
    const envelope = (parsed as { error?: { code?: string; message?: string; details?: Record<string, unknown>; requestId?: string } } | null)?.error;
    throw new RepositoryError(
      envelope?.code ?? (response.status === 404 ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE'),
      envelope?.message ?? `The server returned an error (${response.status}). Please try again.`,
      {
        status: response.status,
        details: {
          ...(envelope?.details ?? {}),
          // 429 lockouts carry Retry-After; surface it for the UI timer.
          ...(response.headers.get('Retry-After')
            ? { retryAfterSeconds: Number(response.headers.get('Retry-After')) }
            : {}),
        },
        requestId: envelope?.requestId ?? response.headers.get('X-Request-Id') ?? undefined,
      },
    );
  }
  return parsed as T;
}

/** Refresh the session once, shared by concurrent 401s. Returns success. */
export function refreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      if (!refreshToken) refreshToken = await loadRefreshToken();
      if (!refreshToken) return false;
      const session = await rawRequest<SessionTokens & Record<string, unknown>>('/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
        auth: false,
      });
      await setSessionTokens({
        accessToken: session.accessToken,
        accessTokenExpiresAt: session.accessTokenExpiresAt,
        refreshToken: session.refreshToken,
      });
      // Keep the full session payload for callers that bootstrap from it.
      lastRefreshedSession = session;
      return true;
    } catch (e) {
      if (e instanceof RepositoryError && e.status === 401) {
        // Refresh token rejected/reused: session is gone for good.
        await setSessionTokens(null);
        sessionExpiredHandler?.();
      }
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

let lastRefreshedSession: (SessionTokens & Record<string, unknown>) | null = null;
export function takeLastRefreshedSession() {
  const session = lastRefreshedSession;
  lastRefreshedSession = null;
  return session;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  try {
    return await rawRequest<T>(path, opts);
  } catch (e) {
    const isAuthError = e instanceof RepositoryError && e.status === 401 && e.code === 'UNAUTHENTICATED';
    if (isAuthError && !opts.isRetry && opts.auth !== false && !path.startsWith('/auth/')) {
      const refreshed = await refreshSession();
      if (refreshed) return rawRequest<T>(path, { ...opts, isRetry: true });
    }
    throw e;
  }
}

/** Unwrap a cursor-paginated list, following nextCursor (bounded). */
export async function apiList<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const url: string = `${path}${separator}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const result: { items?: T[]; nextCursor?: string | null } | T[] = await apiRequest<{ items?: T[]; nextCursor?: string | null } | T[]>(url);
    if (Array.isArray(result)) return result;
    items.push(...(result.items ?? []));
    cursor = result.nextCursor ?? null;
    if (!cursor) break;
  }
  return items;
}

/**
 * Download a text/JSON attachment with the bearer token (data export).
 * Returns the raw body; the caller decides how to save/share it.
 */
export async function apiDownloadText(path: string): Promise<string> {
  if (!API_BASE_URL) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', NOT_CONFIGURED_MESSAGE);
  }
  const doFetch = () => fetch(`${API_BASE_URL}${path}`, {
    headers: {
      Accept: 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
  });
  let response = await doFetch().catch(() => {
    throw new RepositoryError('NETWORK_OFFLINE', OFFLINE_MESSAGE);
  });
  if (response.status === 401 && (await refreshSession())) {
    response = await doFetch().catch(() => {
      throw new RepositoryError('NETWORK_OFFLINE', OFFLINE_MESSAGE);
    });
  }
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    let envelope: { code?: string; message?: string } | undefined;
    try { envelope = (JSON.parse(text) as { error?: typeof envelope }).error; } catch { /* keep undefined */ }
    throw new RepositoryError(
      envelope?.code ?? 'SERVICE_UNAVAILABLE',
      envelope?.message ?? `The server returned an error (${response.status}). Please try again.`,
      { status: response.status },
    );
  }
  return text;
}
