import { useCallback, useEffect, useRef, useState } from "react";
import { overviewApi } from "../../infrastructure/api/overview";
import { providersApi } from "../../infrastructure/api/providers";
import type { Overview, ProvidersResponse } from "../../domain/types";
import { toOverviewModel, type OverviewModel } from "./overviewModel";

export interface OverviewState {
  loading: boolean;
  error: unknown;
  model: OverviewModel | null;
  providers: ProvidersResponse | null;
  providersError: unknown;
  reload: () => void;
}

/** Fetch overview + provider health paralel; kegagalan provider tidak
    menjatuhkan seluruh dashboard (panel health menampilkan error sendiri). */
export function useOverview(
  days: number,
  onOverview?: (data: Overview, days: number) => void,
): OverviewState {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [model, setModel] = useState<OverviewModel | null>(null);
  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  const [providersError, setProvidersError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const onOverviewRef = useRef(onOverview);
  onOverviewRef.current = onOverview;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    void (async () => {
      let provErr: unknown = null;
      try {
        const [overview, providersData] = await Promise.all([
          overviewApi.get(days),
          providersApi.list().catch((e: unknown) => {
            provErr = e;
            return null;
          }),
        ]);
        if (!alive) return;
        onOverviewRef.current?.(overview, days);
        setModel(toOverviewModel(overview));
        setProviders(providersData);
        setProvidersError(provErr);
      } catch (err) {
        if (alive) setError(err);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [days, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { loading, error, model, providers, providersError, reload };
}
