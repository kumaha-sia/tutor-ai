import { useCallback, useEffect, useRef, useState } from "react";
import { mfaApi } from "../../infrastructure/api/mfa";
import type { MfaStatus } from "../../domain/types";

/* Status MFA dari server (sumber kebenaran switch & detail halaman
   Keamanan); reload dipanggil sesudah setiap aksi berhasil. */
export function useMfaStatus() {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const data = await mfaApi.status();
      if (my === seq.current) setStatus(data);
    } catch (err) {
      if (my === seq.current) setError(err);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { status, loading, error, reload };
}
