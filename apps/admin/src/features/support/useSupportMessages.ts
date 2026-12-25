import { useCallback, useEffect, useRef, useState } from "react";
import { supportApi } from "../../infrastructure/api/support";
import type { SupportMessage } from "../../domain/types";
import { useToast } from "../../shared/components/toast";
import { errMessage } from "../../shared/lib/format";

const keyOf = (m: SupportMessage) =>
  [m.createdAt ?? "", m.email ?? m.userId ?? "", m.message ?? ""].join("\n");

/** Daftar support: refresh selalu memuat ulang halaman pertama
 *  (bukan append — retry lama menempelkan halaman berikutnya dan
 *  daftar jadi basi/duplikat, audit 47 M9); "muat lebih lama"
 *  append dengan dedupe. Balas/ubah status belum ada endpoint
 *  backend, jadi halaman ini jujur read-only. */
export function useSupportMessages() {
  const toast = useToast();
  const [items, setItems] = useState<SupportMessage[]>([]);
  const [cursor, setCursor] = useState("");
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const cursorRef = useRef("");
  const startedRef = useRef(false);
  const inFlightRef = useRef(false);

  const fetchPage = useCallback(
    async (mode: "refresh" | "more") => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      const first = !startedRef.current;
      if (mode === "refresh") {
        if (first) {
          setLoading(true);
          setError(null);
        } else {
          setRefreshing(true);
        }
      } else {
        setLoadingMore(true);
      }
      try {
        const data = await supportApi.list(mode === "refresh" ? "" : cursorRef.current);
        const page = data?.items ?? [];
        setItems((prev) => {
          if (mode === "refresh") return page;
          const seen = new Set(prev.map(keyOf));
          return [...prev, ...page.filter((m) => !seen.has(keyOf(m)))];
        });
        cursorRef.current = data?.nextCursor ?? "";
        setCursor(cursorRef.current);
        startedRef.current = true;
        setStarted(true);
        setLoadedAt(new Date());
      } catch (err) {
        if (first && mode === "refresh") setError(err);
        else toast(errMessage(err), "err");
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [toast],
  );

  const refresh = useCallback(() => fetchPage("refresh"), [fetchPage]);
  const loadMore = useCallback(() => fetchPage("more"), [fetchPage]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    items, hasMore: Boolean(cursor), started, loading, refreshing,
    error, loadingMore, loadedAt, loadMore, refresh, retry: refresh,
  };
}
