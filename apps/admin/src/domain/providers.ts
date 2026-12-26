import type { FlatProvider, Provider, ProvidersResponse } from "./types";

/* Label jujur status provider — sama persis dengan versi vanilla.
   adapterRegistered=false (selain text_generation) wajib tampil
   "Adapter belum dibangun", tidak pernah "Operational".
   text_generation (gemini_text) dikecualikan: adapter teksnya memang
   ada di backend dan `ready` dari server yang menentukan; labelnya
   "Siap (teks)" agar tidak terbaca siap untuk suara/realtime (F4). */

const PROVIDER_LABELS: Record<string, string> = {
  gemini_live: "Gemini Live",
  openai_realtime_mini: "OpenAI Realtime Mini",
  azure_pronunciation: "Azure Speech",
  cartesia_tts: "Cartesia",
  deepgram_voice_agent: "Deepgram Voice Agent (testing)",
  gemini_text: "Gemini Text",
  expo_push: "Expo Push",
  fcm: "Firebase Cloud Messaging (FCM)",
};

const CAP_LABELS: Record<string, string> = {
  realtime_conversation: "Realtime Conversation",
  pronunciation_assessment: "Pronunciation Assessment",
  pronunciation: "Pronunciation",
  tts_material: "TTS Material",
  tts: "TTS",
  text_generation: "Text Generation",
  push_notifications: "Push Notifications",
};

export const providerLabel = (key: string): string => PROVIDER_LABELS[key] ?? key;
export const capLabel = (cap: string): string => CAP_LABELS[cap] ?? cap;

export interface ProviderStatus {
  text: string;
  cls: "ok" | "warn" | "bad";
}

export function providerStatus(cap: string, p: Provider): ProviderStatus {
  if (p.enabled === false) return { text: "Nonaktif / kill switch", cls: "bad" };
  if (p.ready)
    return { text: cap === "text_generation" ? "Siap (teks)" : "Siap", cls: "ok" };
  if (p.adapterRegistered === false && cap !== "text_generation")
    return { text: "Adapter belum dibangun", cls: "warn" };
  if (!p.apiKeyConfigured)
    return {
      text: cap === "push_notifications" ? "Kredensial belum diatur" : "API key belum diatur",
      cls: "warn",
    };
  return { text: "Belum siap", cls: "warn" };
}

export function flattenProviders(data: ProvidersResponse | null | undefined): FlatProvider[] {
  const out: FlatProvider[] = [];
  for (const c of data?.capabilities ?? [])
    for (const p of c.providers ?? []) out.push({ capability: c.capability, ...p });
  return out;
}

/* ---------- sinkronisasi form provider (audit 47 M9) ----------
   Form ProviderCard tidak boleh basi sesudah reload, tapi juga tidak
   boleh menimpa edit lokal yang belum disimpan. Keputusan murni di
   sini agar teruji tanpa render (tests/timeout.test.ts). */

export interface ProviderFormState {
  model: string;
  voice: string;
  priority: string;
  cost: string;
  budget: string;
  onBudget: string;
  enabled: boolean;
}

const microToUsd = (micro: unknown): string => {
  const n = Number(micro || 0) / 1e6;
  return String(Math.round(n * 1e6) / 1e6);
};

export function providerFormFrom(p: Provider): ProviderFormState {
  return {
    model: p.model || "",
    voice: p.voice || "",
    priority: String(p.priority ?? 1),
    cost: microToUsd(p.costPerMinuteMicroUsd),
    budget: microToUsd(p.dailyBudgetMicroUsd),
    onBudget: p.onBudgetExceeded === "reject" ? "reject" : "fallback",
    enabled: p.enabled !== false,
  };
}

export const providerFormEqual = (a: ProviderFormState, b: ProviderFormState): boolean =>
  a.model === b.model && a.voice === b.voice && a.priority === b.priority &&
  a.cost === b.cost && a.budget === b.budget && a.onBudget === b.onBudget &&
  a.enabled === b.enabled;

/** sync = ambil nilai server jadi form+baseline baru.
 *  keep-dirty-server-changed = pertahankan edit lokal, tampilkan
 *  peringatan bahwa server berubah di belakang form.
 *  keep = server tidak berubah dari baseline, tidak ada yang dilakukan. */
export function providerFormSyncDecision(args: {
  baseline: ProviderFormState;
  current: ProviderFormState;
  server: ProviderFormState;
}): "sync" | "keep-dirty-server-changed" | "keep" {
  const { baseline, current, server } = args;
  if (providerFormEqual(server, baseline)) return "keep";
  if (providerFormEqual(current, baseline)) return "sync";
  if (providerFormEqual(current, server)) return "sync";
  return "keep-dirty-server-changed";
}
