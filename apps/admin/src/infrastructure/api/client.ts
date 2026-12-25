/* API client typed LERIVO Admin.
   - Token hanya di sessionStorage (hilang saat tab ditutup).
   - API base runtime: ?api= override -> sessionStorage -> same-origin.
     (Proxy dev /v1 via VITE_API_BASE ada di vite.config.ts, bukan di sini.)
   - 401 -> satu kali refresh rotasi single-flight, lalu ulang request;
     gagal -> sesi dibersihkan + callback onSessionExpired. */
import type { AuthSession } from "../../domain/types";

const SS = window.sessionStorage;
const K_ACCESS = "lerivo-admin-access";
const K_REFRESH = "lerivo-admin-refresh";
const K_API = "lerivo-admin-api";

/* ---------------- API base ---------------- */

export function normalizeApiBase(raw: string | null | undefined): string | null {
  if (!raw) return "";
  const v = String(raw).trim().replace(/\/+$/, "");
  if (!v) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return (u.origin + u.pathname).replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function resolveApiBase(): string {
  const fromQuery = new URLSearchParams(window.location.search).get("api");
  if (fromQuery !== null) {
    const n = normalizeApiBase(fromQuery);
    if (n !== null) {
      SS.setItem(K_API, n);
      return n;
    }
  }
  return normalizeApiBase(SS.getItem(K_API)) || "";
}

let apiBase = resolveApiBase();
export const getApiBase = (): string => apiBase;
export const apiBaseLabel = (): string =>
  apiBase || window.location.origin + " (same-origin)";
export function setApiBase(next: string): void {
  apiBase = next;
  SS.setItem(K_API, next);
}

/* ---------------- token ---------------- */

export const hasAccessToken = (): boolean => Boolean(SS.getItem(K_ACCESS));
export function storeTokens(sess: AuthSession): void {
  SS.setItem(K_ACCESS, sess.accessToken);
  if (sess.refreshToken) SS.setItem(K_REFRESH, sess.refreshToken);
}
export function clearTokens(): void {
  SS.removeItem(K_ACCESS);
  SS.removeItem(K_REFRESH);
}

/* ---------------- error + session-expired hook ---------------- */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, message: string, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let onSessionExpired: (() => void) | null = null;
export function setSessionExpiredHandler(fn: (() => void) | null): void {
  onSessionExpired = fn;
}

async function parseError(res: Response): Promise<ApiError> {
  let msg = `Permintaan gagal (HTTP ${res.status})`;
  let code = "";
  try {
    const body = (await res.json()) as {
      error?: { message?: string; code?: string; details?: Record<string, unknown> };
    };
    const e = body?.error;
    if (e?.message) msg = e.message;
    if (e?.code) code = e.code;
    if (e?.details && typeof e.details === "object") {
      const parts = Object.entries(e.details).map(([k, v]) => `${k}: ${String(v)}`);
      if (parts.length) msg += " (" + parts.join("; ") + ")";
    }
  } catch {
    /* body bukan JSON */
  }
  return new ApiError(res.status, msg, code);
}

/* ---------------- refresh rotasi single-flight ---------------- */

let refreshPromise: Promise<boolean> | null = null;
function tryRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  const rt = SS.getItem(K_REFRESH);
  if (!rt) return Promise.resolve(false);
  refreshPromise = (async () => {
    try {
      const res = await fetch(apiBase + "/v1/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as Partial<AuthSession>;
      if (!data.accessToken) return false;
      SS.setItem(K_ACCESS, data.accessToken);
      if (data.refreshToken) SS.setItem(K_REFRESH, data.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

function sessionExpired(): void {
  clearTokens();
  onSessionExpired?.();
}

/* ---------------- core request ---------------- */

interface RequestOptions {
  method?: string;
  body?: unknown;
  noAuth?: boolean;
  headers?: Record<string, string>;
}

export async function api<T>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  const token = SS.getItem(K_ACCESS);
  if (token && !opts.noAuth) headers.Authorization = "Bearer " + token;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(apiBase + path, {
      method: opts.method ?? "GET",
      headers,
      ...(body !== undefined ? { body } : {}),
    });
  } catch {
    throw new ApiError(0, `Tidak bisa terhubung ke API di ${apiBaseLabel()}. Periksa server / API base.`);
  }
  if (res.status === 401 && !opts.noAuth && !retried) {
    if (await tryRefresh()) return api<T>(path, opts, true);
    sessionExpired();
    throw new ApiError(401, "Sesi berakhir. Silakan masuk lagi.");
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return null as T;
  const text = await res.text();
  if (!text) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}
