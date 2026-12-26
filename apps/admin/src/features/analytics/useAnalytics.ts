import { useCallback, useEffect, useState } from "react";
import { analyticsApi } from "../../infrastructure/api/analytics";
import type { AnalyticsResponse } from "../../domain/types";

export interface AnalyticsState {
  loading: boolean;
  error: unknown;
  data: AnalyticsResponse | null;
  /** Rentang yang datanya sedang tampil (bisa beda dari pilihan
      selama fetch rentang baru berjalan). */
  loadedDays: number | null;
  reload: () => void;
}

/** Fetch analitik per rentang. Data lama tetap tampil selama rentang
    baru dimuat (dengan penanda loading di halaman); error fetch baru
    tidak membuang data lama, tapi error awal tanpa data = ErrorView. */
export function useAnalytics(days: number): AnalyticsState {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loadedDays, setLoadedDays] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    analyticsApi
      .get(days)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setLoadedDays(days);
      })
      .catch((err: unknown) => {
        if (alive) setError(err);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [days, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { loading, error, data, loadedDays, reload };
}
