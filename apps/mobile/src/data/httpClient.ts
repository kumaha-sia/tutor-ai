// HTTP client for the LERIVO API (docs/bmad/04-api-contract.md).
// - Bearer access token held in memory only; refresh token persisted via
//   tokenStore (secure storage on native, localStorage on web).
// - On 401 UNAUTHENTICATED, one shared refresh is attempted and the
//   original request retried once (contract §3).
// - Error envelope {error:{code,message,details,requestId}} maps to
//   RepositoryError. Transport failures are distinguished honestly:
//   NETWORK_OFFLINE (unreachable), NETWORK_TIMEOUT (our abort fired —
//   a paused host may still be waking), SERVER_WAKING (gateway
//   502/503/504 with no API envelope). Nothing here ever substitutes
//   seed/mock data.
// - Idempotent GETs retry twice with backoff on those transport /
//   gateway failures (a sleeping host often answers on retry);
//   mutations never auto-retry. warmUpApi() pings /health once on web
//   load so the cold start is paid before the first real request.
import { API_BASE_URL } from './config';
import { RepositoryError } from './repository';
import { loadRefreshToken, saveRefreshToken } from './tokenStore';
import { t } from '../i18n/strings';

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
}

let accessToken: string | null = null;
let accessTokenExpiresAt: string | null = null;
let refreshToken: string | null = null;
let appLanguage: 'en' | 'id' = 'en';
/** L9: Accept-Language follows the chosen app language. */
export function setAppLanguage(lang: 'en' | 'id'): void { appLanguage = lang; }
export function getAppLanguage(): 'en' | 'id' { return appLanguage; }
let refreshInFlight: Promise<boolean> | null = null;
let sessionExpiredHandler: (() => void) | null = null;
let connectivityHandler: ((online: boolean) => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null) {
  sessionExpiredHandler = handler;
}

/** Transport reachability for the offline banner (audit S8): called
 *  false on unreachable/timeout/gateway-waking, true on any HTTP
 *  response from the API (even 4xx proves reachability). */
export function setConnectivityHandler(handler: ((online: boolean) => void) | null) {
  connectivityHandler = handler;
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

const offlineMessage = () => t('errNetworkOffline');
const TIMEOUT_MESSAGE =
  'The LERIVO server took too long to respond. It may still be waking up — wait a moment and try again.';
const WAKING_MESSAGE =
  'The LERIVO server is waking up and is not ready yet. Wait a few seconds and try again.';
const REQUEST_TIMEOUT_MS = 20000;
/** Data export can be a large bundle; give it longer than a normal call. */
const DOWNLOAD_TIMEOUT_MS = 60000;
/** Backoff before GET retry 1 and 2 (sleeping-host friendly). */
const GET_RETRY_DELAYS_MS = [700, 1800];

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Transport/gateway failures a GET may retry (never a mutation). */
function isRetryableTransportError(e: unknown): boolean {
  if (!(e instanceof RepositoryError)) return false;
  return e.code === 'NETWORK_OFFLINE'
    || e.code === 'NETWORK_TIMEOUT'
    || e.code === 'SERVER_WAKING'
    || e.status === 502 || e.status === 503 || e.status === 504;
}
const NOT_CONFIGURED_MESSAGE =
  'The LERIVO API is not configured in this build (EXPO_PUBLIC_API_URL is not set). No sample data is shown instead.';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Send Authorization header when a token exists (default true). */
  auth?: boolean;
  idempotencyKey?: string;
  /**
   * Per-request timeout override. Speech endpoints (pronunciation
   * assessment / TTS synthesis) call an upstream provider and may
   * legitimately take longer than the default 20 s; they pass >30 s
   * so a slow-but-working provider is not aborted client-side.
   */
  timeoutMs?: number;
  /** Internal: prevents refresh loops. */
  isRetry?: boolean;
  /**
   * Internal: when false, this request never drives the offline
   * banner. Only the fire-and-forget warm-up ping sets it (doc 80):
   * its result is intentionally ignored, and a ping that completes
   * after a successful bootstrap must not light a stale banner.
   */
  reportConnectivity?: boolean;
}

async function rawRequest<T>(path: string, opts: RequestOptions): Promise<T> {
  if (!API_BASE_URL) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', NOT_CONFIGURED_MESSAGE);
  }
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Language': appLanguage,
    'X-Request-Id': newIdempotencyKey(),
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(
    () => { timedOut = true; controller.abort(); },
    opts.timeoutMs ?? REQUEST_TIMEOUT_MS,
  );
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    if (opts.reportConnectivity !== false) connectivityHandler?.(false);
    // Our own abort = timeout (host slow/waking), anything else =
    // unreachable. The copy must not blame the user's connection for
    // a server that simply did not answer in time.
    throw timedOut
      ? new RepositoryError('NETWORK_TIMEOUT', TIMEOUT_MESSAGE)
      : new RepositoryError('NETWORK_OFFLINE', offlineMessage());
  } finally {
    clearTimeout(timer);
  }

  // Gateway 502/503/504 without envelope is handled below as waking;
  // any other HTTP response means the API itself answered.
  if (!(response.status >= 502 && response.status <= 504)
    && opts.reportConnectivity !== false) connectivityHandler?.(true);
  if (response.status === 204) return undefined as T;
  const text = await response.text().catch(() => '');
  let parsed: unknown = null;
  if (text) {
    try { parsed = JSON.parse(text); } catch { parsed = null; }
  }
  if (!response.ok) {
    const envelope = (parsed as { error?: { code?: string; message?: string; details?: Record<string, unknown>; requestId?: string } } | null)?.error;
    // Gateway 502/503/504 without the API envelope = the host/proxy
    // answered, not the API (paused machine still waking). That is a
    // different, retryable state from an API-level SERVICE_UNAVAILABLE
    // (e.g. provider not configured), which always carries an envelope.
    const gatewayWaking = !envelope
      && (response.status === 502 || response.status === 503 || response.status === 504);
    if (opts.reportConnectivity !== false) connectivityHandler?.(!gatewayWaking);
    throw new RepositoryError(
      envelope?.code ?? (gatewayWaking ? 'SERVER_WAKING'
        : response.status === 404 ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE'),
      envelope?.message ?? (gatewayWaking ? WAKING_MESSAGE
        : `The server returned an error (${response.status}). Please try again.`),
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
        return false;
      }
      // QA32 S3: a transport failure is NOT a signed-out session.
      // Swallowing it here dumped signed-in learners on Welcome
      // after an offline reload; propagate so callers can show the
      // honest offline state (and restore last-loaded data).
      throw e;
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

async function apiRequestOnce<T>(path: string, opts: RequestOptions): Promise<T> {
  try {
    return await rawRequest<T>(path, opts);
  } catch (e) {
    const isAuthError = e instanceof RepositoryError && e.status === 401 && e.code === 'UNAUTHENTICATED';
    const refreshableAuth = path.startsWith('/auth/verify-email') || path.startsWith('/auth/sessions') || path === '/auth/logout';
    if (isAuthError && !opts.isRetry && opts.auth !== false && (!path.startsWith('/auth/') || refreshableAuth)) {
      let refreshed = false;
      try {
        refreshed = await refreshSession();
      } catch (refreshError) {
        // Offline during refresh: surface the transport error, not
        // a misleading 401 (QA32 S3).
        throw refreshError;
      }
      if (refreshed) return rawRequest<T>(path, { ...opts, isRetry: true });
    }
    throw e;
  }
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const isGet = (opts.method ?? 'GET') === 'GET';
  // GETs are idempotent: retry transport/gateway failures twice with
  // backoff so a waking host gets a chance to answer. Mutations are
  // never replayed automatically (a timed-out POST may have landed).
  const maxAttempts = isGet ? GET_RETRY_DELAYS_MS.length + 1 : 1;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await apiRequestOnce<T>(path, opts);
    } catch (e) {
      lastError = e;
      if (attempt >= maxAttempts - 1 || !isRetryableTransportError(e)) throw e;
      await sleep(GET_RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastError;
}

let warmUpStarted = false;
/**
 * Fire-and-forget health ping (web load): wakes a paused API host
 * early. Uses apiRequest so it inherits the GET retry/backoff; the
 * result is intentionally ignored — bootstrap surfaces real errors.
 * It must not drive the offline banner either (doc 80): a ping that
 * started before the host woke can finish failing after bootstrap
 * already succeeded, which lit a stale banner on Welcome.
 */
export function warmUpApi(): void {
  if (warmUpStarted || !API_BASE_URL) return;
  // R9: do not fire a request we know will fail offline (browser
  // network console noise with no benefit).
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  warmUpStarted = true;
  void apiRequest('/health', { auth: false, reportConnectivity: false })
    .catch(() => undefined);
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
  // Bounded wait, but never auto-retried: the export token is
  // one-time, so a blind replay could burn it. Timeout copy is
  // distinguished from unreachable, same as rawRequest.
  const doFetch = async (): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, DOWNLOAD_TIMEOUT_MS);
    try {
      return await fetch(`${API_BASE_URL}${path}`, {
        headers: {
          Accept: 'application/json',
          // Doc 54: every request, downloads included, carries the
          // active UI language (pre-login included via rawRequest).
          'Accept-Language': appLanguage,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        signal: controller.signal,
      });
    } catch {
      connectivityHandler?.(false);
      throw timedOut
        ? new RepositoryError('NETWORK_TIMEOUT', TIMEOUT_MESSAGE)
        : new RepositoryError('NETWORK_OFFLINE', offlineMessage());
    } finally {
      clearTimeout(timer);
    }
  };
  let response = await doFetch();
  if (response.status === 401 && (await refreshSession())) {
    response = await doFetch();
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
