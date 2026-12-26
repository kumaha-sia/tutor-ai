import { useCallback, useEffect, useState } from "react";
import { providersApi } from "../../infrastructure/api/providers";
import type { CapabilityGroup, UpdateProviderBody } from "../../domain/types";
import { providerLabel } from "../../domain/providers";
import { useToast } from "../../shared/components/toast";

/* Urutan capability yang dikenal dulu, sisanya apa adanya dari API. */
const CAP_ORDER = [
  "realtime_conversation", "pronunciation_assessment", "pronunciation",
  "tts_material", "tts", "text_generation", "push_notifications",
];

export function useProviders() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [capabilities, setCapabilities] = useState<CapabilityGroup[]>([]);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    providersApi
      .list()
      .then((data) => {
        if (!alive) return;
        const caps = [...(data?.capabilities ?? [])].sort((a, b) => {
          const ia = CAP_ORDER.indexOf(a.capability);
          const ib = CAP_ORDER.indexOf(b.capability);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        });
        setCapabilities(caps);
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
  }, [nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const saveProvider = useCallback(
    async (capability: string, providerKey: string, body: UpdateProviderBody) => {
      const out = await providersApi.update(capability, providerKey, body);
      const killed = out?.killedActiveSessions;
      toast(
        `${providerLabel(providerKey)} tersimpan.` +
          (killed ? ` ${killed} sesi aktif diputus kill switch.` : ""),
        "ok",
      );
      reload();
    },
    [reload, toast],
  );

  const setApiKey = useCallback(
    async (capability: string, providerKey: string, apiKey: string) => {
      const out = await providersApi.setApiKey(capability, providerKey, apiKey);
      toast(`API key ${providerLabel(providerKey)} tersimpan (${out?.apiKeyMasked || "masked"}).`, "ok");
      reload();
    },
    [reload, toast],
  );

  return { loading, error, capabilities, reload, saveProvider, setApiKey };
}
