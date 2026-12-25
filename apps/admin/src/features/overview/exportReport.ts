import { overviewApi } from "../../infrastructure/api/overview";
import type { Overview } from "../../domain/types";

/** Unduh overview sebagai JSON: pakai cache dashboard bila rentang sama,
    selain itu fetch ulang dari API. */
export async function exportOverviewReport(
  days: number,
  cached: { data: Overview; days: number } | null,
): Promise<void> {
  const data = cached && cached.days === days ? cached.data : await overviewApi.get(days);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lerivo-overview-${days}d-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
