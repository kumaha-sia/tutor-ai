// Speech API + playback/recording wiring (pronunciation assessment
// and TTS material). Precedent: voiceLive.ts — one module owns the
// HTTP contract, consent grant and platform audio selection; screens
// only render state. Pure helpers live in speechCore.ts.
//
// Playback never asks for the microphone: web opens an AudioContext
// only, Android uses the native playback-only AudioTrack (no
// AudioRecord, no RECORD_AUDIO prompt). Recording reuses the live
// voice engines finite-style (accumulate PCM16 16 kHz, 30 s cap).
// iOS / Expo Go have no native module and say so honestly.
import { Platform } from 'react-native';
import { apiRequest, newIdempotencyKey } from './httpClient';
import { DEMO_MODE } from './config';
import { readDraft, writeDraft } from './localDrafts';
import {
  FiniteSpeechRecorder,
  NativeVoiceAudioEngine,
  VoiceAudioEngine,
  VoiceAudioError,
  WebVoiceAudioEngine,
} from './voiceAudioEngine';
import * as LerivoVoiceAudio from '../../modules/lerivo-voice-audio/src/LerivoVoiceAudio';
import {
  normalizeTtsText,
  parsePronunciationResponse,
  parseTtsResponse,
  pcmToBase64,
  SPEECH_TIMEOUT_MS,
  splitTtsText,
  TtsAudio,
  TtsAudioCache,
  PronunciationResult,
} from './speechCore';
import { RepositoryError } from './repository';
import { t } from '../i18n/strings';

export type { PronunciationResult, PronunciationWord, TtsAudio } from './speechCore';
export { speechErrorInfo } from './speechCore';
export type { SpeechConsentInfo, SpeechErrorInfo, SpeechFeature } from './speechCore';

// ---------------------------------------------------------------------
// Support (honest per platform)
// ---------------------------------------------------------------------

export interface SpeechSupport {
  /** Can TTS audio play here (without any mic permission)? */
  playback: boolean;
  /** Can a pronunciation recording be captured here? */
  recording: boolean;
  /** Honest reason when something is unsupported. */
  reason: string | null;
}

export function speechSupport(): SpeechSupport {
  if (DEMO_MODE) {
    return { playback: false, recording: false, reason: t('speechDemoUnavailable') };
  }
  if (Platform.OS === 'android') {
    if (LerivoVoiceAudio.isAvailable()) {
      return { playback: true, recording: true, reason: null };
    }
    return { playback: false, recording: false, reason: t('speechUnsupportedAndroid') };
  }
  if (Platform.OS !== 'web') {
    // iOS has no native audio module yet (same honesty as live voice).
    return { playback: false, recording: false, reason: t('speechUnsupportedDevice') };
  }
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  const hasMic = typeof nav?.mediaDevices?.getUserMedia === 'function';
  const hasAudio = typeof (globalThis as { AudioContext?: unknown }).AudioContext === 'function'
    || typeof (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext === 'function';
  if (!hasAudio) {
    return { playback: false, recording: false, reason: t('speechUnsupportedBrowser') };
  }
  return {
    playback: true,
    recording: hasMic,
    reason: hasMic ? null : t('speechUnsupportedBrowserMic'),
  };
}

function createEngine(): VoiceAudioEngine {
  if (Platform.OS === 'android') return new NativeVoiceAudioEngine(LerivoVoiceAudio);
  return new WebVoiceAudioEngine();
}

function assertNotDemo(): void {
  if (DEMO_MODE) throw new RepositoryError('SERVICE_UNAVAILABLE', t('speechDemoUnavailable'));
}

// ---------------------------------------------------------------------
// Consent grant (POST /v1/me/consents; kind from the 403 details:
// ai_processing first, then recording for assessment)
// ---------------------------------------------------------------------

export async function grantSpeechConsent(kind: string, policyVersion: string): Promise<void> {
  assertNotDemo();
  await apiRequest('/me/consents', {
    method: 'POST',
    body: policyVersion ? { kind, granted: true, policyVersion } : { kind, granted: true },
  });
}

// ---------------------------------------------------------------------
// Pronunciation assessment
// ---------------------------------------------------------------------

export async function assessPronunciation(params: {
  /** Server phrase slug when the phrase came from the phrase bank. */
  phraseId?: string;
  referenceText: string;
  /** PCM16-LE mono 16 kHz, 0.1–30 s. */
  pcm: Uint8Array;
}): Promise<PronunciationResult> {
  assertNotDemo();
  const raw = await apiRequest<unknown>('/pronunciation/assess', {
    method: 'POST',
    // Fresh key per learner action: a deliberate re-record is a new
    // assessment; the key only dedupes transport-level replays.
    idempotencyKey: newIdempotencyKey(),
    timeoutMs: SPEECH_TIMEOUT_MS,
    body: {
      ...(params.phraseId ? { phraseId: params.phraseId } : {}),
      referenceText: params.referenceText,
      audioBase64: pcmToBase64(params.pcm),
    },
  });
  return parsePronunciationResponse(raw);
}

/** Finite recorder for this platform; throws honestly when unsupported. */
export function createSpeechRecorder(): FiniteSpeechRecorder {
  const support = speechSupport();
  if (!support.recording) {
    throw new VoiceAudioError('unsupported', support.reason ?? t('speechUnsupportedDevice'));
  }
  return new FiniteSpeechRecorder(createEngine());
}

// ---------------------------------------------------------------------
// TTS synthesis + local cache + playback
// ---------------------------------------------------------------------

const ttsCache = new TtsAudioCache({
  // Native persistence is SecureStore: keep entries small (a word,
  // example or phrase fits easily); web localStorage can hold more.
  // Longer audio still caches in memory for the session.
  maxPersistBytes: Platform.OS === 'web' ? 2 * 1024 * 1024 : 256 * 1024,
  store: {
    get: (key) => readDraft(key),
    set: (key, value) => writeDraft(key, value),
  },
});

/** One chunk: cache first (free replay), else synthesize + cache. */
async function synthesizeChunk(text: string): Promise<TtsAudio> {
  const cached = await ttsCache.get(text);
  if (cached) return cached;
  const raw = await apiRequest<unknown>('/tts/synthesize', {
    method: 'POST',
    idempotencyKey: newIdempotencyKey(),
    timeoutMs: SPEECH_TIMEOUT_MS,
    body: { text: normalizeTtsText(text) },
  });
  const audio = parseTtsResponse(raw);
  ttsCache.put(text, audio);
  return audio;
}

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

// One shared player: starting a new listen stops the previous one so
// two TTS streams never overlap.
let activePlayer: { engine: VoiceAudioEngine; generation: number } | null = null;
let playerGeneration = 0;

export function stopSpeechPlayback(): void {
  playerGeneration += 1;
  if (activePlayer) {
    activePlayer.engine.flushPlayback();
    activePlayer.engine.dispose();
    activePlayer = null;
  }
}

export type SpeakPhase = 'loading' | 'playing' | 'done' | 'stopped';

/**
 * Speak English material text aloud via TTS. Long text is split into
 * <=1000-char chunks, synthesized (or served from the local cache)
 * and played in order. Playback preparation happens before any
 * network/quota use and never asks for microphone permission.
 * Resolves 'done' when finished, 'stopped' when superseded/stopped;
 * throws RepositoryError/VoiceAudioError for honest UI copy.
 */
export async function speakText(
  text: string,
  onPhase?: (phase: SpeakPhase) => void,
): Promise<'done' | 'stopped'> {
  assertNotDemo();
  const chunks = splitTtsText(text);
  if (chunks.length === 0) return 'done';
  const support = speechSupport();
  if (!support.playback) {
    throw new VoiceAudioError('unsupported', support.reason ?? t('speechUnsupportedDevice'));
  }
  stopSpeechPlayback();
  const generation = playerGeneration;
  const engine = createEngine();
  activePlayer = { engine, generation };
  const isCurrent = () => generation === playerGeneration && activePlayer?.engine === engine;
  try {
    // Playback-only acquire first: if audio cannot play here, no
    // synthesis quota is spent finding out.
    if (engine instanceof WebVoiceAudioEngine || engine instanceof NativeVoiceAudioEngine) {
      await engine.acquirePlaybackOnly();
    }
    if (!isCurrent()) return 'stopped';
    for (const chunk of chunks) {
      onPhase?.('loading');
      const audio = await synthesizeChunk(chunk);
      if (!isCurrent()) return 'stopped';
      onPhase?.('playing');
      if (engine instanceof NativeVoiceAudioEngine) {
        const completed = await engine.playStaged(audio.pcm);
        if (!completed || !isCurrent()) return 'stopped';
      } else {
        const buffer = new ArrayBuffer(audio.pcm.byteLength);
        new Uint8Array(buffer).set(audio.pcm);
        engine.play(buffer);
        // Sleep in slices so a stop/supersede is noticed promptly.
        let remaining = audio.durationMs;
        while (remaining > 0) {
          const slice = Math.min(200, remaining);
          await sleep(slice);
          remaining -= slice;
          if (!isCurrent()) return 'stopped';
        }
      }
    }
    onPhase?.('done');
    return 'done';
  } finally {
    if (activePlayer?.engine === engine) {
      activePlayer = null;
      engine.dispose();
    }
  }
}
