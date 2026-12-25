/* Formatting + helper kontrak toleran-alias (sama seperti versi vanilla). */

const nf = new Intl.NumberFormat("id-ID");

export const fmtNum = (v: unknown): string =>
  v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : nf.format(Number(v));

export function fmtCompact(v: unknown): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const n = Number(v);
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (Math.abs(n) >= 10_000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
  return nf.format(Math.round(n * 10) / 10);
}

export function fmtUsdFromMicro(micro: unknown): string {
  if (micro === null || micro === undefined || Number.isNaN(Number(micro))) return "—";
  const usd = Number(micro) / 1e6;
  return (
    "$" +
    usd.toLocaleString("en-US", {
      minimumFractionDigits: usd !== 0 && Math.abs(usd) < 0.01 ? 4 : 2,
      maximumFractionDigits: 4,
    })
  );
}

export const microToUsdInput = (micro: unknown): string => {
  const n = Number(micro || 0) / 1e6;
  return String(Math.round(n * 1e6) / 1e6);
};

export function fmtDateTime(v: unknown): string {
  if (!v) return "—";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("id-ID", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function fmtDate(v: unknown): string {
  if (!v) return "—";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

export function initials(name?: string, email?: string): string {
  const src = String(name || email || "?").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || "")).toUpperCase();
}

/** Ambil field pertama yang ada (kontrak overview/users toleran alias). */
export function pick(obj: unknown, names: string[]): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  const rec = obj as Record<string, unknown>;
  for (const n of names) if (rec[n] !== undefined && rec[n] !== null) return rec[n];
  return undefined;
}

export function pickNested(root: unknown, names: string[]): unknown {
  const r = (root ?? {}) as Record<string, unknown>;
  const containers: unknown[] = [root, r.kpis, r.summary, r.totals, r.overview, r.stats];
  for (const c of containers) {
    const v = pick(c, names);
    if (v !== undefined) return v;
  }
  return undefined;
}

export const errMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);
