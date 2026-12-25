/* Resolusi API base admin — logika murni (tanpa window/DOM) agar teruji.
 *
 * Keamanan (doc 40 #15, doc 41 Tahap 0): override `?api=` adalah vektor
 * phishing kredensial admin — tautan jahat bisa mengarahkan login admin ke
 * server penyerang. Karena itu override HANYA hidup di build dev
 * (`import.meta.env.DEV`, diteruskan client.ts sebagai `overrideAllowed`).
 * Build produksi selalu same-origin: `?api=` diabaikan dan override lama di
 * sessionStorage dibuang (clearStored), apa pun isinya. Di dev pun target
 * override dibatasi localhost agar kebiasaan dev tidak menormalkan
 * pengiriman kredensial ke origin asing. */

export function normalizeApiBase(raw: string | null | undefined): string | null {
  if (!raw) return "";
  const v = String(raw).trim().replace(/\/+$/, "");
  if (!v) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    // Kredensial/query/fragment di URL tidak pernah sah untuk API base.
    if (u.username || u.password || u.search || u.hash) return null;
    return (u.origin + u.pathname).replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1" || h === "::1";
}

/** Target override yang boleh dipakai: kosong (same-origin) atau localhost. */
export function isAllowedOverrideTarget(normalized: string): boolean {
  if (normalized === "") return true;
  try {
    return isLocalHostname(new URL(normalized).hostname);
  } catch {
    return false;
  }
}

export interface ApiBaseResolution {
  /** API base efektif; "" berarti same-origin. */
  base: string;
  /** Nilai yang harus ditulis ke sessionStorage, atau null bila tidak menulis. */
  store: string | null;
  /** True bila override tersimpan harus dibuang. */
  clearStored: boolean;
}

export function resolveApiBase(opts: {
  overrideAllowed: boolean;
  /** Nilai mentah parameter `?api=`, null bila tidak ada. */
  fromQuery: string | null;
  /** Nilai mentah override tersimpan di sessionStorage. */
  stored: string | null;
}): ApiBaseResolution {
  if (!opts.overrideAllowed) {
    // Produksi: abaikan query, buang sisa override dari sesi/build lama.
    return { base: "", store: null, clearStored: opts.stored !== null };
  }
  if (opts.fromQuery !== null) {
    const n = normalizeApiBase(opts.fromQuery);
    if (n !== null && isAllowedOverrideTarget(n)) {
      return { base: n, store: n, clearStored: false };
    }
    // Override dev yang tidak sah (non-localhost / URL rusak) tidak dipakai
    // dan tidak menimpa nilai tersimpan yang sah.
  }
  const stored = normalizeApiBase(opts.stored);
  if (stored !== null && isAllowedOverrideTarget(stored)) {
    return { base: stored, store: null, clearStored: false };
  }
  return { base: "", store: null, clearStored: opts.stored !== null };
}
