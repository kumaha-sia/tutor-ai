/* Model murni halaman Analytics (docs/bmad/63, 66): pemetaan respons
   GET /v1/admin/analytics -> tampilan, tanpa fetch/DOM.
   Kejujuran denominator adalah intinya:
   - konversi hanya dihitung bila denominator > 0; selain itu null
     (tampil "—"), tidak pernah NaN/Infinity/0% karangan;
   - rate retensi yang suppressed tidak pernah diteruskan ke UI,
     walau server ikut mengirim angkanya;
   - hari yang tidak dikirim server tidak dikarang jadi baris nol;
   - nilai negatif/NaN dari server dinormalisasi ke 0 untuk hitungan
     (hitungan orang/event tidak bisa negatif), bukan ditampilkan
     apa adanya seolah masuk akal. */
import type {
  AnalyticsDaily,
  AnalyticsEventCount,
  AnalyticsFunnel,
  AnalyticsRegistrationSource,
  AnalyticsResponse,
  AnalyticsRetentionBucket,
} from "./types";

/** Hitungan aman: finite & >= 0, selain itu 0. */
export const safeCount = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Rasio jujur: null bila denominator 0/tidak valid. Boleh > 1 bila
    data historis memang begitu (mis. tahap lanjut > tahap awal);
    pemanggil menampilkan apa adanya, bar visual yang di-clamp. */
export function ratio(numerator: number, denominator: number): number | null {
  const d = safeCount(denominator);
  if (d <= 0) return null;
  return safeCount(numerator) / d;
}

/** "42,5%" (id-ID); null -> "—" (tidak ada denominator). */
export function pctText(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return "—";
  const pct = rate * 100;
  const rounded = Math.round(pct * 10) / 10;
  return (
    rounded.toLocaleString("id-ID", {
      minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
      maximumFractionDigits: 1,
    }) + "%"
  );
}

/* ---------- funnel ---------- */

export interface FunnelStage {
  key: keyof AnalyticsFunnel;
  label: string;
  hint: string;
  count: number;
  /** Konversi dari tahap sebelumnya; null di tahap pertama / denom 0. */
  fromPrev: number | null;
  /** Bagian dari registered; null bila registered 0. */
  ofRegistered: number | null;
  /** Lebar bar 0..100 relatif tahap terbesar (visual saja). */
  barPct: number;
}

const FUNNEL_DEFS: { key: keyof AnalyticsFunnel; label: string; hint: string }[] = [
  { key: "registered", label: "Terdaftar", hint: "Akun dibuat dalam rentang" },
  { key: "onboardingCompleted", label: "Onboarding selesai", hint: "Menyelesaikan onboarding" },
  { key: "lessonCompleted", label: "Pelajaran selesai", hint: "Minimal 1 pelajaran tuntas" },
  { key: "voiceCompleted", label: "Sesi voice selesai", hint: "Minimal 1 sesi voice tuntas" },
  { key: "premiumPaid", label: "Premium terbayar", hint: "Pembayaran premium berhasil" },
  { key: "premiumActive", label: "Premium aktif", hint: "Entitlement premium masih aktif" },
];

export function funnelStages(funnel: AnalyticsFunnel | null | undefined): FunnelStage[] {
  const counts = FUNNEL_DEFS.map((d) => safeCount(funnel?.[d.key]));
  const max = Math.max(...counts, 0);
  const registered = counts[0] ?? 0;
  return FUNNEL_DEFS.map((d, i) => ({
    ...d,
    count: counts[i] ?? 0,
    fromPrev: i === 0 ? null : ratio(counts[i] ?? 0, counts[i - 1] ?? 0),
    ofRegistered: ratio(counts[i] ?? 0, registered),
    barPct: max > 0 ? Math.min(100, ((counts[i] ?? 0) / max) * 100) : 0,
  }));
}

/* ---------- retensi ---------- */

export type RetentionState = "ok" | "suppressed" | "empty";

export interface RetentionDisplay {
  key: "d1" | "d7" | "d30";
  label: string;
  state: RetentionState;
  eligible: number;
  retained: number;
  /** Hanya terisi pada state ok; suppressed/empty selalu null. */
  rate: number | null;
  note: string;
}

const RETENTION_DEFS: { key: "d1" | "d7" | "d30"; label: string }[] = [
  { key: "d1", label: "D1" },
  { key: "d7", label: "D7" },
  { key: "d30", label: "D30" },
];

export function retentionDisplay(
  retention: AnalyticsResponse["retention"] | null | undefined,
): RetentionDisplay[] {
  return RETENTION_DEFS.map(({ key, label }) => {
    const b: AnalyticsRetentionBucket | undefined = retention?.[key];
    const eligible = safeCount(b?.eligible);
    const retained = safeCount(b?.retained);
    if (b?.suppressed) {
      return {
        key, label, state: "suppressed" as const, eligible, retained, rate: null,
        note: "Kohort terlalu kecil — rate disembunyikan agar tidak menyesatkan / mengidentifikasi pengguna.",
      };
    }
    if (eligible <= 0) {
      return {
        key, label, state: "empty" as const, eligible, retained, rate: null,
        note: "Belum ada pengguna yang cukup umur untuk kohort ini.",
      };
    }
    /* Rate server dipakai bila valid; bila absen, hitung dari
       retained/eligible yang sama-sama dikirim server. */
    const serverRate =
      b?.rate !== null && b?.rate !== undefined && Number.isFinite(Number(b.rate))
        ? Number(b.rate)
        : null;
    return {
      key, label, state: "ok" as const, eligible, retained,
      rate: serverRate ?? ratio(retained, eligible),
      note: `${retained.toLocaleString("id-ID")} dari ${eligible.toLocaleString("id-ID")} pengguna eligible kembali aktif.`,
    };
  });
}

/* ---------- event counts ---------- */

export interface EventRow {
  eventName: string;
  count: number;
  users: number;
  /** Bagian dari total semua event; null bila total 0. */
  share: number | null;
  barPct: number;
}

export function eventRows(events: AnalyticsEventCount[] | null | undefined): EventRow[] {
  const rows = (Array.isArray(events) ? events : [])
    .filter((e) => e && typeof e.eventName === "string" && e.eventName !== "")
    .map((e) => ({
      eventName: e.eventName,
      count: safeCount(e.count),
      users: safeCount(e.users),
    }))
    .sort((a, b) => b.count - a.count || a.eventName.localeCompare(b.eventName));
  const total = rows.reduce((s, r) => s + r.count, 0);
  const max = rows[0]?.count ?? 0;
  return rows.map((r) => ({
    ...r,
    share: ratio(r.count, total),
    barPct: max > 0 ? Math.min(100, (r.count / max) * 100) : 0,
  }));
}

/* ---------- daily ---------- */

export const DAILY_SERIES = [
  { key: "registered", label: "Terdaftar" },
  { key: "activeUsers", label: "Pengguna aktif" },
  { key: "lessonCompleted", label: "Pelajaran selesai" },
  { key: "voiceCompleted", label: "Sesi voice selesai" },
  { key: "premiumPaid", label: "Premium terbayar" },
] as const;

export type DailySeriesKey = (typeof DAILY_SERIES)[number]["key"];

export interface DailyModel {
  /** Baris valid terurut naik per tanggal; duplikat tanggal digabung
      dengan menjumlah (server seharusnya tidak mengirim duplikat). */
  rows: AnalyticsDaily[];
  totals: Record<DailySeriesKey, number>;
  max: Record<DailySeriesKey, number>;
  /** True bila tidak ada baris, atau semua nilai semua seri 0. */
  allZero: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

export function normalizeDaily(daily: AnalyticsDaily[] | null | undefined): DailyModel {
  const byDate = new Map<string, AnalyticsDaily>();
  for (const raw of Array.isArray(daily) ? daily : []) {
    const date = typeof raw?.date === "string" ? raw.date.slice(0, 10) : "";
    if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) continue;
    const prev = byDate.get(date);
    const row: AnalyticsDaily = {
      date,
      registered: safeCount(raw.registered),
      activeUsers: safeCount(raw.activeUsers),
      lessonCompleted: safeCount(raw.lessonCompleted),
      voiceCompleted: safeCount(raw.voiceCompleted),
      premiumPaid: safeCount(raw.premiumPaid),
    };
    if (prev) {
      for (const s of DAILY_SERIES) prev[s.key] += row[s.key];
    } else {
      byDate.set(date, row);
    }
  }
  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const totals = {} as Record<DailySeriesKey, number>;
  const max = {} as Record<DailySeriesKey, number>;
  for (const s of DAILY_SERIES) {
    totals[s.key] = rows.reduce((sum, r) => sum + r[s.key], 0);
    max[s.key] = rows.reduce((m, r) => Math.max(m, r[s.key]), 0);
  }
  return {
    rows,
    totals,
    max,
    allZero: rows.length === 0 || DAILY_SERIES.every((s) => totals[s.key] === 0),
  };
}

/* ---------- push aggregates ---------- */

export interface CountRow {
  key: string;
  label: string;
  count: number;
  share: number | null;
}

const PUSH_STATUS_LABELS: Record<string, string> = {
  queued: "Antre",
  pending: "Menunggu",
  claimed: "Diproses",
  sending: "Mengirim",
  sent: "Terkirim ke penyedia",
  delivered: "Terkirim",
  failed: "Gagal",
  skipped: "Dilewati",
  not_configured: "Penyedia belum dikonfigurasi",
  invalid_token: "Token tidak valid",
  opted_out: "Menolak (opt-out)",
};

const PUSH_KIND_LABELS: Record<string, string> = {
  daily_reminder: "Pengingat harian",
  reminder: "Pengingat",
  streak_at_risk: "Streak terancam",
  review_due: "Review jatuh tempo",
  payment: "Pembayaran",
  subscription: "Langganan",
  product_update: "Info produk",
  product_updates: "Info produk",
};

/** Entri map hitungan -> baris terurut desc; label dikenal diterjemahkan,
    kunci tak dikenal tampil apa adanya (tidak dikarang artinya). */
export function countRows(
  map: Record<string, number> | null | undefined,
  labels: Record<string, string>,
): CountRow[] {
  const entries = Object.entries(map ?? {})
    .map(([key, v]) => ({ key, label: labels[key] ?? key, count: safeCount(v) }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const total = entries.reduce((s, r) => s + r.count, 0);
  return entries.map((r) => ({ ...r, share: ratio(r.count, total) }));
}

export const pushStatusRows = (
  map: Record<string, number> | null | undefined,
): CountRow[] => countRows(map, PUSH_STATUS_LABELS);

export const pushKindRows = (
  map: Record<string, number> | null | undefined,
): CountRow[] => countRows(map, PUSH_KIND_LABELS);

/* ---------- pendaftaran per source UTM (doc 84) ---------- */

/** Baris pendaftaran per source/medium/campaign dari data nyata
    server. Source kosong dilabeli "Langsung / tanpa UTM" (bukan
    nama source karangan); share dari total pendaftaran jendela. */
export function registrationSourceRows(
  rows: AnalyticsRegistrationSource[] | null | undefined,
): CountRow[] {
  const entries = (rows ?? []).map((r) => {
    const source = (r.source ?? "").trim();
    const medium = (r.medium ?? "").trim();
    const campaign = (r.campaign ?? "").trim();
    const key = [source, medium, campaign].join(" / ");
    const label = source
      ? [source, medium, campaign].filter(Boolean).join(" / ")
      : "Langsung / tanpa UTM";
    return { key, label, count: safeCount(r.registrations) };
  });
  entries.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const total = entries.reduce((s, r) => s + r.count, 0);
  return entries.map((r) => ({ ...r, share: ratio(r.count, total) }));
}

/* ---------- keseluruhan ---------- */

/** True bila respons ada tapi semuanya nol/kosong: tampilkan banner
    kosong jujur di atas panel (panel tetap menampilkan nol nyata). */
export function isAnalyticsEmpty(data: AnalyticsResponse | null | undefined): boolean {
  if (!data) return true;
  const funnelAllZero = FUNNEL_DEFS.every((d) => safeCount(data.funnel?.[d.key]) === 0);
  const noEvents = eventRows(data.events).every((r) => r.count === 0);
  const dailyZero = normalizeDaily(data.daily).allZero;
  const pushZero =
    safeCount(data.push?.devices) === 0 &&
    pushStatusRows(data.push?.deliveriesByStatus).every((r) => r.count === 0) &&
    pushKindRows(data.push?.byKind).every((r) => r.count === 0);
  return funnelAllZero && noEvents && dailyZero && pushZero;
}
