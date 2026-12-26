// Pure speech (pronunciation assessment + TTS) helpers: base64 PCM
// codec, TTS text splitting, the local TTS audio cache, response
// parsing and honest error mapping. No react-native / platform
// imports so everything here is unit-testable in Node; platform
// wiring (HTTP, playback, recording, persistent storage) lives in
// speech.ts. Server contract: POST /v1/pronunciation/assess and
// POST /v1/tts/synthesize (services/api speech_providers.go).
import { RepositoryError } from './repository';
import { t } from '../i18n/strings';

/** TTS request text bound on the server (runes). */
export const TTS_MAX_CHARS = 1000;
/** Client timeout for speech endpoints: provider calls may exceed 30 s. */
export const SPEECH_TIMEOUT_MS = 45000;

// ---------------------------------------------------------------------
// Base64 PCM codec (manual: Hermes btoa/atob availability varies, and
// chunking avoids call-stack limits on ~1 MB recordings)
// ---------------------------------------------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64.length; i += 1) B64_LOOKUP[B64[i]] = i;

export function pcmToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

/** Decode base64 to bytes; throws on malformed input, never guesses. */
export function base64ToPcm(encoded: string): Uint8Array {
  const clean = encoded.replace(/\s+/g, '');
  if (clean.length % 4 !== 0) throw new Error('Invalid base64 audio from the server.');
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let pos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const values: number[] = [];
    for (let j = 0; j < 4; j += 1) {
      const ch = clean[i + j];
      if (ch === '=') values.push(0);
      else if (ch in B64_LOOKUP) values.push(B64_LOOKUP[ch]);
      else throw new Error('Invalid base64 audio from the server.');
    }
    const triple = (values[0] << 18) | (values[1] << 12) | (values[2] << 6) | values[3];
    if (pos < out.length) { out[pos] = (triple >> 16) & 255; pos += 1; }
    if (pos < out.length) { out[pos] = (triple >> 8) & 255; pos += 1; }
    if (pos < out.length) { out[pos] = triple & 255; pos += 1; }
  }
  return out;
}

// ---------------------------------------------------------------------
// TTS text handling
// ---------------------------------------------------------------------

/** Cache/request key form: trimmed, single-spaced. Material stays English. */
export function normalizeTtsText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * Split text into server-legal TTS chunks (<= maxChars runes),
 * preferring sentence, then word boundaries. A lesson transcript
 * longer than 1000 chars is synthesized chunk by chunk and played in
 * order; each chunk is cached separately.
 */
export function splitTtsText(text: string, maxChars: number = TTS_MAX_CHARS): string[] {
  const normalized = normalizeTtsText(text);
  if (!normalized) return [];
  if ([...normalized].length <= maxChars) return [normalized];
  const chunks: string[] = [];
  let rest = normalized;
  while ([...rest].length > maxChars) {
    const window = [...rest].slice(0, maxChars).join('');
    // Last sentence end inside the window, else last space, else hard cut.
    let cut = Math.max(
      window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '),
    );
    if (cut >= maxChars * 0.4) cut += 1; // keep the punctuation
    else cut = window.lastIndexOf(' ');
    if (cut <= 0) cut = window.length;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

// ---------------------------------------------------------------------
// Local TTS cache: memory LRU + optional persistent adapter.
// The server has no TTS cache and every synthesis counts against the
// daily quota, so re-listening to the same text must be free.
// ---------------------------------------------------------------------

export interface TtsAudio {
  /** PCM16-LE mono bytes. */
  pcm: Uint8Array;
  sampleRateHz: number;
  durationMs: number;
}

export interface TtsPersistentStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): void;
}

/** FNV-1a hash for the persistent key; the stored payload re-checks
 *  the exact text, so a hash collision can never play wrong audio. */
export function ttsCacheKey(text: string): string {
  const normalized = normalizeTtsText(text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `lerivo.tts.v1.${hash.toString(36)}.${normalized.length}`;
}

interface StoredTts {
  text: string;
  audioBase64: string;
  sampleRateHz: number;
  durationMs: number;
}

export class TtsAudioCache {
  private memory = new Map<string, TtsAudio>();
  private memoryBytes = 0;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly maxPersistBytes: number;
  private readonly store: TtsPersistentStore | null;

  constructor(opts?: {
    maxEntries?: number;
    maxBytes?: number;
    /** Skip persisting very large audio (storage quotas); memory still caches. */
    maxPersistBytes?: number;
    store?: TtsPersistentStore | null;
  }) {
    this.maxEntries = opts?.maxEntries ?? 40;
    this.maxBytes = opts?.maxBytes ?? 16 * 1024 * 1024;
    this.maxPersistBytes = opts?.maxPersistBytes ?? 2 * 1024 * 1024;
    this.store = opts?.store ?? null;
  }

  get size(): number {
    return this.memory.size;
  }

  /** Memory first, then persistent; a hit never touches the network. */
  async get(text: string): Promise<TtsAudio | null> {
    const key = normalizeTtsText(text);
    const hit = this.memory.get(key);
    if (hit) {
      // LRU touch.
      this.memory.delete(key);
      this.memory.set(key, hit);
      return hit;
    }
    if (!this.store) return null;
    try {
      const raw = await this.store.get(ttsCacheKey(key));
      if (!raw) return null;
      const stored = JSON.parse(raw) as StoredTts;
      if (stored.text !== key || typeof stored.audioBase64 !== 'string') return null;
      const audio: TtsAudio = {
        pcm: base64ToPcm(stored.audioBase64),
        sampleRateHz: stored.sampleRateHz || 24000,
        durationMs: stored.durationMs || 0,
      };
      if (audio.pcm.byteLength === 0) return null;
      this.putMemory(key, audio);
      return audio;
    } catch {
      return null; // corrupt entry = cache miss, never a crash
    }
  }

  put(text: string, audio: TtsAudio): void {
    const key = normalizeTtsText(text);
    this.putMemory(key, audio);
    if (this.store && audio.pcm.byteLength <= this.maxPersistBytes) {
      const stored: StoredTts = {
        text: key,
        audioBase64: pcmToBase64(audio.pcm),
        sampleRateHz: audio.sampleRateHz,
        durationMs: audio.durationMs,
      };
      try {
        this.store.set(ttsCacheKey(key), JSON.stringify(stored));
      } catch { /* storage full: memory cache still serves replays */ }
    }
  }

  private putMemory(key: string, audio: TtsAudio): void {
    const existing = this.memory.get(key);
    if (existing) {
      this.memoryBytes -= existing.pcm.byteLength;
      this.memory.delete(key);
    }
    this.memory.set(key, audio);
    this.memoryBytes += audio.pcm.byteLength;
    while (this.memory.size > this.maxEntries || this.memoryBytes > this.maxBytes) {
      const oldest = this.memory.keys().next().value as string | undefined;
      if (oldest === undefined || oldest === key) break;
      const evicted = this.memory.get(oldest);
      this.memory.delete(oldest);
      if (evicted) this.memoryBytes -= evicted.pcm.byteLength;
    }
  }
}

// ---------------------------------------------------------------------
// Response parsing (validate; a malformed payload is an error, never
// rendered as a score or played as noise)
// ---------------------------------------------------------------------

export interface PronunciationWord {
  word: string;
  accuracyScore: number;
  /** Azure error type: None | Omission | Insertion | Mispronunciation | … */
  errorType?: string;
}

export interface PronunciationResult {
  referenceText: string;
  accuracyScore: number;
  fluencyScore: number;
  completenessScore: number;
  prosodyScore?: number;
  pronScore: number;
  recognizedText: string;
  words: PronunciationWord[];
  /** Server-awarded XP (at most once per day, score >= 60). */
  xpEarned?: number;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parsePronunciationResponse(raw: unknown): PronunciationResult {
  const body = raw as { referenceText?: unknown; result?: Record<string, unknown>; xpEarned?: unknown } | null;
  const result = body?.result;
  if (!body || typeof body.referenceText !== 'string' || !result) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', t('speechBadResponse'));
  }
  const accuracy = num(result.accuracyScore);
  const fluency = num(result.fluencyScore);
  const completeness = num(result.completenessScore);
  const pron = num(result.pronScore);
  if (accuracy === null || fluency === null || completeness === null || pron === null) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', t('speechBadResponse'));
  }
  const wordsRaw = Array.isArray(result.words) ? result.words : [];
  const words: PronunciationWord[] = [];
  for (const entry of wordsRaw) {
    const w = entry as { word?: unknown; accuracyScore?: unknown; errorType?: unknown };
    if (typeof w?.word !== 'string') continue;
    words.push({
      word: w.word,
      accuracyScore: num(w.accuracyScore) ?? 0,
      ...(typeof w.errorType === 'string' && w.errorType ? { errorType: w.errorType } : {}),
    });
  }
  const prosody = num(result.prosodyScore);
  return {
    referenceText: body.referenceText,
    accuracyScore: accuracy,
    fluencyScore: fluency,
    completenessScore: completeness,
    ...(prosody !== null ? { prosodyScore: prosody } : {}),
    pronScore: pron,
    recognizedText: typeof result.recognizedText === 'string' ? result.recognizedText : '',
    words,
    ...(num(body.xpEarned) !== null ? { xpEarned: num(body.xpEarned) as number } : {}),
  };
}

export function parseTtsResponse(raw: unknown): TtsAudio {
  const body = raw as {
    audioBase64?: unknown;
    audio?: { sampleRateHz?: unknown; durationMs?: unknown };
  } | null;
  if (!body || typeof body.audioBase64 !== 'string' || !body.audioBase64) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', t('speechBadResponse'));
  }
  let pcm: Uint8Array;
  try {
    pcm = base64ToPcm(body.audioBase64);
  } catch {
    throw new RepositoryError('SERVICE_UNAVAILABLE', t('speechBadResponse'));
  }
  if (pcm.byteLength < 2) {
    throw new RepositoryError('SERVICE_UNAVAILABLE', t('speechBadResponse'));
  }
  const sampleRateHz = num(body.audio?.sampleRateHz) ?? 24000;
  const durationMs = num(body.audio?.durationMs)
    ?? Math.round((pcm.byteLength / 2 / sampleRateHz) * 1000);
  return { pcm, sampleRateHz, durationMs };
}

// ---------------------------------------------------------------------
// Error mapping: consent (ai_processing first, then recording),
// quota, rate limit, provider-not-configured/failed (503), transport.
// ---------------------------------------------------------------------

export type SpeechFeature = 'pronunciation' | 'tts';

export interface SpeechConsentInfo {
  kind: string; // 'ai_processing' | 'recording'
  policyVersion: string;
  policyText: string;
}

export interface SpeechErrorInfo {
  kind: 'consent' | 'quota' | 'rate-limited' | 'unavailable' | 'network' | 'other';
  /** Learner-readable copy in the app language. */
  message: string;
  consent?: SpeechConsentInfo;
  quota?: { feature: string; limit: number; used: number; resetDate: string };
}

export function speechErrorInfo(error: unknown, feature: SpeechFeature): SpeechErrorInfo {
  if (error instanceof RepositoryError) {
    const details = error.details ?? {};
    switch (error.code) {
      case 'CONSENT_REQUIRED': {
        const kind = typeof details.kind === 'string' ? details.kind : 'ai_processing';
        return {
          kind: 'consent',
          message: kind === 'recording'
            ? t('speechConsentRecordingNeeded')
            : t('speechConsentAiNeeded'),
          consent: {
            kind,
            policyVersion: typeof details.policyVersion === 'string' ? details.policyVersion : '',
            policyText: typeof details.policyText === 'string' ? details.policyText : '',
          },
        };
      }
      case 'QUOTA_EXHAUSTED': {
        const limit = num(details.limit) ?? 0;
        const used = num(details.used) ?? 0;
        const resetDate = typeof details.resetDate === 'string' ? details.resetDate : '';
        return {
          kind: 'quota',
          message: t(feature === 'tts' ? 'speechQuotaTts' : 'speechQuotaPronunciation', {
            v0: used, v1: limit, v2: resetDate,
          }),
          quota: {
            feature: typeof details.feature === 'string' ? details.feature : '',
            limit, used, resetDate,
          },
        };
      }
      case 'RATE_LIMITED': {
        const retry = num(details.retryAfterSeconds);
        return {
          kind: 'rate-limited',
          message: retry && retry > 0
            ? t('speechRateLimitedRetry', { v0: Math.ceil(retry) })
            : t('speechRateLimited'),
        };
      }
      case 'SERVICE_UNAVAILABLE':
      case 'PROVIDER_UNAVAILABLE':
      case 'PROVIDER_BUDGET_EXHAUSTED':
        // 503 = provider not configured yet or provider failed. The
        // server message is honest but English; local copy says the
        // same in the app language. Never a fake success.
        return {
          kind: 'unavailable',
          message: t(feature === 'tts' ? 'speechTtsUnavailable' : 'speechPronUnavailable'),
        };
      case 'NETWORK_OFFLINE':
        return { kind: 'network', message: t('errNetworkOffline') };
      case 'NETWORK_TIMEOUT':
        return { kind: 'network', message: t('speechTimeout') };
      case 'SERVER_WAKING':
        return { kind: 'network', message: t('errServerWaking') };
      case 'UNPROCESSABLE':
        return {
          kind: 'other',
          message: t(feature === 'tts' ? 'speechTtsUnprocessable' : 'speechPronUnprocessable'),
        };
      case 'NOT_FOUND':
        return { kind: 'other', message: t('speechPhraseNotFound') };
      case 'CONFLICT':
        return { kind: 'other', message: t('speechAlreadyInProgress') };
      default:
        return { kind: 'other', message: error.message };
    }
  }
  return {
    kind: 'other',
    message: error instanceof Error ? error.message : t('speechGenericError'),
  };
}
