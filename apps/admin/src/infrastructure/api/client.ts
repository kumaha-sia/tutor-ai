/* API client typed LERIVO Admin.
   - Token hanya di sessionStorage (hilang saat tab ditutup).
   - API base: produksi SELALU same-origin. Override ?api=/sessionStorage
     hanya hidup di build dev (import.meta.env.DEV) dan hanya ke localhost;
     build produksi mengabaikannya dan membuang sisa override lama
     (vektor phishing kredensial admin, doc 40 #15 / doc 41 Tahap 0).
     Logika murni + tes: apiBase.ts, tests/apiBase.test.ts.
     (Proxy dev /v1 via VITE_API_BASE ada di vite.config.ts, bukan di sini.)
   - 401 -> satu kali refresh rotasi single-flight, lalu ulang request;
     gagal -> sesi dibersihkan + callback onSessionExpired. Kecuali
     401 INVALID_CREDENTIALS/INVALID_MFA_CODE (kredensial MFA salah,
     bukan sesi mati) yang dilempar apa adanya.
   - 403 MFA_REQUIRED -> callback onMfaRequired (kembali ke layar
     kode MFA), error tetap dilempar ke pemanggil.
   - Semua fetch dibatasi timeout (audit 47 M9): request biasa 30 dtk,
     refresh 15 dtk, mencakup baca body; lewat batas -> ApiError
     status 0 code "timeout", bukan loading selamanya. */
import type { AuthSession } from "../../domain/types";
import { isAllowedOverrideTarget, normalizeApiBase, resolveApiBase } from "./apiBase";
import { FetchTimeoutError, withTimeout } from "./timeout";

export { normalizeApiBase };

const SS = window.sessionStorage;
const K_ACCESS = "lerivo-admin-access";
const K_REFRESH = "lerivo-admin-refresh";
const K_API = "lerivo-admin-api";

/* ---------------- API base ---------------- */

/** True hanya di build dev; di produksi Vite melipatnya jadi false dan
 *  cabang override terbuang dari bundle (dead-code elimination). */
export const apiOverrideAllowed = import.meta.env.DEV;

function initialApiBase(): string {
  if (!apiOverrideAllowed) {
    // Jangan bahkan membaca ?api= di produksi; buang override tersimpan.
    SS.removeItem(K_API);
    return "";
  }
  const r = resolveApiBase({
    overrideAllowed: true,
    fromQuery: new URLSearchParams(window.location.search).get("api"),
    stored: SS.getItem(K_API),
  });
  if (r.store !== null) SS.setItem(K_API, r.store);
  if (r.clearStored) SS.removeItem(K_API);
  return r.base;
}

let apiBase = initialApiBase();
export const getApiBase = (): string => apiBase;
export const apiBaseLabel = (): string =>
  apiBase || window.location.origin + " (same-origin)";
/** Ganti API base manual: hanya dev + target localhost; selain itu no-op. */
export function setApiBase(next: string): boolean {
  if (!apiOverrideAllowed) return false;
  const n = normalizeApiBase(next);
  if (n === null || !isAllowedOverrideTarget(n)) return false;
  apiBase = n;
  SS.setItem(K_API, n);
  return true;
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
  /** Detail terstruktur dari API (mis. details.issues impor
   *  kurikulum 422) agar halaman bisa menampilkannya apa adanya. */
  readonly details: Record<string, unknown> | undefined;
  constructor(
    status: number,
    message: string,
    code = "",
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let onSessionExpired: (() => void) | null = null;
export function setSessionExpiredHandler(fn: (() => void) | null): void {
  onSessionExpired = fn;
}

/* 403 MFA_REQUIRED dari endpoint admin mana pun: sesi valid tapi
   belum terverifikasi MFA -> UI kembali ke layar kode (useAuth).
   Request tetap dilempar sebagai ApiError ke pemanggilnya. */
let onMfaRequired: (() => void) | null = null;
export function setMfaRequiredHandler(fn: (() => void) | null): void {
  onMfaRequired = fn;
}

function parseErrorText(status: number, text: string): ApiError {
  let msg = `Permintaan gagal (HTTP ${status})`;
  let code = "";
  let details: Record<string, unknown> | undefined;
  try {
    const body = JSON.parse(text) as {
      error?: { message?: string; code?: string; details?: Record<string, unknown> };
    };
    const e = body?.error;
    if (e?.message) msg = e.message;
    if (e?.code) code = e.code;
    if (e?.details && typeof e.details === "object") {
      details = e.details;
      const parts = Object.entries(e.details)
        .filter(([, v]) => typeof v !== "object" || v === null)
        .map(([k, v]) => `${k}: ${String(v)}`);
      if (parts.length) msg += " (" + parts.join("; ") + ")";
    }
  } catch {
    /* body bukan JSON */
  }
  return new ApiError(status, msg, code, details);
}

/* ---------------- refresh rotasi single-flight ---------------- */

let refreshPromise: Promise<boolean> | null = null;
function tryRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  const rt = SS.getItem(K_REFRESH);
  if (!rt) return Promise.resolve(false);
  refreshPromise = (async () => {
    try {
      const data = await withTimeout(15_000, async (signal) => {
        const res = await fetch(apiBase + "/v1/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: rt }),
          signal,
        });
        if (!res.ok) return null;
        return (await res.json()) as Partial<AuthSession>;
      });
      if (!data) return false;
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
  let status: number;
  let text: string;
  try {
    ({ status, text } = await withTimeout(30_000, async (signal) => {
      const res = await fetch(apiBase + path, {
        method: opts.method ?? "GET",
        headers,
        signal,
        ...(body !== undefined ? { body } : {}),
      });
      return { status: res.status, text: res.status === 204 ? "" : await res.text() };
    }));
  } catch (err) {
    if (err instanceof FetchTimeoutError) {
      throw new ApiError(
        0,
        `API di ${apiBaseLabel()} tidak menjawab dalam 30 detik. Periksa server, lalu coba lagi.`,
        "timeout",
      );
    }
    throw new ApiError(0, `Tidak bisa terhubung ke API di ${apiBaseLabel()}. Periksa server / API base.`);
  }
  if (status === 401 && !opts.noAuth && !retried) {
    /* 401 kredensial MFA (kata sandi salah saat enroll/disable,
       kode TOTP/pemulihan salah saat verify) BUKAN sesi kedaluwarsa:
       jangan refresh, jangan buang token — lempar apa adanya agar
       modal/layar kode bisa menampilkan pesannya. */
    const peek = parseErrorText(status, text);
    if (peek.code === "INVALID_CREDENTIALS" || peek.code === "INVALID_MFA_CODE") {
      throw peek;
    }
    if (await tryRefresh()) return api<T>(path, opts, true);
    sessionExpired();
    throw new ApiError(401, "Sesi berakhir. Silakan masuk lagi.");
  }
  if (status < 200 || status >= 300) {
    const err = parseErrorText(status, text);
    if (status === 403 && err.code === "MFA_REQUIRED") onMfaRequired?.();
    throw err;
  }
  if (!text) return null as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}
