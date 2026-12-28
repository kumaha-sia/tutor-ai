/* Pemetaan murni respons overview -> model tampilan (tanpa fetch/DOM).
   Pendapatan nyata dari payment_orders (net refund) di revenue*Minor;
   KPI Premium aktif tetap jumlah pengguna, bukan pendapatan. */
import type { AdminAlert, AdminUser, DailyPoint, Overview } from "../../domain/types.ts";
import { pick, pickNested } from "../../shared/lib/format.ts";

export interface OverviewModel {
  daily: DailyPoint[];
  active7: unknown;
  activeToday: unknown;
  voice7: unknown;
  costTodayMicro: unknown;
  premiumUsers: unknown;
  trialUsers: unknown;
  totalUsers: unknown;
  revenue7Minor: unknown;
  revenueTodayMinor: unknown;
  recentUsers: AdminUser[];
  alerts: AdminAlert[];
}

export function normalizeDaily(overview: Overview): DailyPoint[] {
  const raw = pickNested(overview, ["daily", "series", "days"]) ?? [];
  if (!Array.isArray(raw)) return [];
  return raw.map((d) => {
    const voiceSeconds = pick(d, ["voiceSeconds"]);
    const cost = pick(d, [
      "estimatedCostMicroUsd", "estCostMicroUsd", "costMicroUsd", "estimatedApiCostMicroUsd",
    ]);
    return {
      date: String(pick(d, ["date", "day", "spendDate"]) ?? ""),
      voiceMinutes:
        Number(
          pick(d, ["voiceMinutes", "voice_minutes"]) ??
            (voiceSeconds !== undefined ? Number(voiceSeconds) / 60 : 0),
        ) || 0,
      activeUsers: Number(pick(d, ["activeUsers", "active_users", "users"]) ?? 0) || 0,
      costMicro: cost === undefined ? undefined : Number(cost),
    };
  });
}

export function toOverviewModel(overview: Overview): OverviewModel {
  const recent = pickNested(overview, ["recentUsers", "latestUsers"]) ?? [];
  return {
    daily: normalizeDaily(overview),
    active7: pickNested(overview, [
      "activeUsers7d", "activeUsersLast7Days", "activeUsers7Days", "weeklyActiveUsers", "activeUsers",
    ]),
    activeToday: pickNested(overview, ["activeUsersToday", "todayActiveUsers"]),
    voice7: pickNested(overview, [
      "voiceMinutes7d", "voiceMinutesLast7Days", "voiceMinutes7Days", "voiceMinutes",
    ]),
    costTodayMicro: pickNested(overview, [
      "estCostTodayMicroUsd", "estimatedCostTodayMicroUsd", "estApiCostTodayMicroUsd",
      "estimatedApiCostTodayMicroUsd", "apiCostTodayMicroUsd", "costTodayMicroUsd",
      "estimatedCostMicroUsd",
    ]),
    premiumUsers: pickNested(overview, ["premiumUsers", "premiumUserCount", "premiumCount"]),
    /* Trial aktif (belum berbayar) terpisah dari Premium berbayar. */
    trialUsers: pickNested(overview, ["trialUsers", "trialUserCount", "trialCount"]),
    totalUsers: pickNested(overview, ["totalUsers", "usersTotal"]),
    revenue7Minor: pickNested(overview, ["revenue7dMinor"]),
    revenueTodayMinor: pickNested(overview, ["revenueTodayMinor"]),
    recentUsers: Array.isArray(recent) ? (recent as AdminUser[]) : [],
    alerts: normalizeAlerts(overview.alerts),
  };
}

/* Alert server diteruskan apa adanya (critical dulu); entri rusak
   dibuang, bukan dikarang. Overview lama tanpa alerts = kosong. */
export function normalizeAlerts(raw: unknown): AdminAlert[] {
  if (!Array.isArray(raw)) return [];
  const alerts = raw.filter(
    (a): a is AdminAlert =>
      typeof a === "object" && a !== null &&
      typeof (a as AdminAlert).code === "string" &&
      typeof (a as AdminAlert).message === "string" &&
      ((a as AdminAlert).severity === "critical" ||
        (a as AdminAlert).severity === "warning"),
  );
  return [...alerts].sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1,
  );
}
