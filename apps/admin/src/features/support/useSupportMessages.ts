import { useCallback, useEffect, useRef, useState } from "react";
import { supportApi } from "../../infrastructure/api/support";
import type { SupportMessage } from "../../domain/types";
import { useToast } from "../../shared/components/toast";
import { errMessage } from "../../shared/lib/format";

/** Cursor pagination: halaman pertama + "muat pesan lebih lama" append. */
export function useSupportMessages() {
  const toast = useToast();
  const [items, setItems] = useState<SupportMessage[]>([]);
  const [cursor, setCursor] = useState("");
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const cursorRef = useRef("");
  const startedRef = useRef(false);

  const load = useCallback(async () => {
    const first = !startedRef.current;
    if (first) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const data = await supportApi.list(cursorRef.current);
      const page = data?.items ?? [];
      setItems((prev) => (first ? page : [...prev, ...page]));
      cursorRef.current = data?.nextCursor ?? "";
      setCursor(cursorRef.current);
      startedRef.current = true;
      setStarted(true);
    } catch (err) {
      if (first) setError(err);
      else toast(errMessage(err), "err");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { items, hasMore: Boolean(cursor), started, loading, error, loadingMore, loadMore: load, retry: load };
}
