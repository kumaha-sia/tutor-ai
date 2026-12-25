/* Pemetaan murni respons overview -> model tampilan (tanpa fetch/DOM).
   KPI Premium aktif, BUKAN pendapatan — tidak ada field revenue di sini. */
import type { AdminUser, DailyPoint, Overview } from "../../domain/types";
import { pick, pickNested } from "../../shared/lib/format";

export interface OverviewModel {
  daily: DailyPoint[];
  active7: unknown;
  activeToday: unknown;
  voice7: unknown;
  costTodayMicro: unknown;
  premiumUsers: unknown;
  totalUsers: unknown;
  recentUsers: AdminUser[];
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
    totalUsers: pickNested(overview, ["totalUsers", "usersTotal"]),
    recentUsers: Array.isArray(recent) ? (recent as AdminUser[]) : [],
  };
}
