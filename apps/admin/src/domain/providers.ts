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
  gemini_text: "Gemini Text",
};

const CAP_LABELS: Record<string, string> = {
  realtime_conversation: "Realtime Conversation",
  pronunciation_assessment: "Pronunciation Assessment",
  pronunciation: "Pronunciation",
  tts_material: "TTS Material",
  tts: "TTS",
  text_generation: "Text Generation",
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
  if (!p.apiKeyConfigured) return { text: "API key belum diatur", cls: "warn" };
  return { text: "Belum siap", cls: "warn" };
}

export function flattenProviders(data: ProvidersResponse | null | undefined): FlatProvider[] {
  const out: FlatProvider[] = [];
  for (const c of data?.capabilities ?? [])
    for (const p of c.providers ?? []) out.push({ capability: c.capability, ...p });
  return out;
}
