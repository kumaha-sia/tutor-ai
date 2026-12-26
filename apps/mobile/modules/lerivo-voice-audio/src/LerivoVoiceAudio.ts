// TypeScript surface of the local native module (docs/bmad/12 §5.1).
// Android only. On web/iOS/Expo Go the native module is absent and
// every entry point reports that honestly instead of faking audio.
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface VoicePermissionResponse {
  status: 'granted' | 'denied' | 'undetermined';
  granted: boolean;
  canAskAgain: boolean;
  expires: string;
}

export interface VoiceAudioStartOptions {
  inputSampleRateHz?: 16000;
  outputSampleRateHz?: 24000;
  chunkMs?: number;
}

export interface VoiceAudioStartResult {
  inputSampleRateHz: number;
  outputSampleRateHz: number;
  echoCancelerAvailable: boolean;
  noiseSuppressorAvailable: boolean;
  automaticGainControlAvailable: boolean;
  route: 'speaker' | 'earpiece' | 'wired' | 'bluetooth' | 'unknown';
}

export interface MicChunkEvent {
  /** PCM16 little-endian mono 16 kHz, ~40 ms (1280 bytes). */
  data: Uint8Array;
  /** RMS level 0–1 for this chunk. */
  level: number;
}

export interface LevelEvent {
  input: number;
  output: number;
}

export interface InterruptionEvent {
  reason: 'focus_loss' | 'route_change' | 'noisy';
}

export interface PlaybackOverflowEvent {
  droppedMs: number;
}

export interface VoiceAudioErrorEvent {
  code: string;
  message: string;
}

export interface EventSubscription {
  remove: () => void;
}

/** Shape of the native module as registered in Kotlin. */
export interface LerivoVoiceAudioNativeModule {
  isAvailable: () => boolean;
  getPermissionsAsync: () => Promise<VoicePermissionResponse>;
  requestPermissionsAsync: () => Promise<VoicePermissionResponse>;
  startAsync: (options?: VoiceAudioStartOptions) => Promise<VoiceAudioStartResult>;
  stopAsync: () => Promise<void>;
  /** Playback-only (TTS): present in builds with the Kotlin method. */
  startPlaybackOnlyAsync?: () => Promise<void>;
  stopPlaybackOnlyAsync?: () => Promise<void>;
  setMuted: (muted: boolean) => void;
  enqueuePlayback: (pcm: Uint8Array) => void;
  flushPlayback: () => void;
  addListener: (eventName: string, listener: (event: never) => void) => EventSubscription;
}

const nativeModule =
  requireOptionalNativeModule<LerivoVoiceAudioNativeModule>('LerivoVoiceAudio');

/** True only when the native Android module is in this build. */
export function isAvailable(): boolean {
  try {
    return nativeModule?.isAvailable() === true;
  } catch {
    return false;
  }
}

function requireModule(): LerivoVoiceAudioNativeModule {
  if (!nativeModule) {
    throw new Error(
      'LerivoVoiceAudio native module is not in this build (Android dev/preview build required; Expo Go cannot run it).',
    );
  }
  return nativeModule;
}

export function getPermissionsAsync(): Promise<VoicePermissionResponse> {
  return requireModule().getPermissionsAsync();
}

export function requestPermissionsAsync(): Promise<VoicePermissionResponse> {
  return requireModule().requestPermissionsAsync();
}

export function startAsync(
  options?: VoiceAudioStartOptions,
): Promise<VoiceAudioStartResult> {
  return requireModule().startAsync(options);
}

export function stopAsync(): Promise<void> {
  return nativeModule ? nativeModule.stopAsync() : Promise.resolve();
}

/**
 * Playback-only start for TTS listening: no microphone permission is
 * checked or requested. Throws when this build's native module lacks
 * the method, so the caller can say so honestly instead of falling
 * back to a mic prompt.
 */
export function startPlaybackOnlyAsync(): Promise<void> {
  const mod = requireModule();
  if (typeof mod.startPlaybackOnlyAsync !== 'function') {
    throw new Error('Playback-only audio is not in this build (update the app).');
  }
  return mod.startPlaybackOnlyAsync();
}

export function stopPlaybackOnlyAsync(): Promise<void> {
  return nativeModule?.stopPlaybackOnlyAsync
    ? nativeModule.stopPlaybackOnlyAsync()
    : Promise.resolve();
}

export function setMuted(muted: boolean): void {
  nativeModule?.setMuted(muted);
}

export function enqueuePlayback(pcm: Uint8Array): void {
  nativeModule?.enqueuePlayback(pcm);
}

export function flushPlayback(): void {
  nativeModule?.flushPlayback();
}

export function addMicChunkListener(
  listener: (event: MicChunkEvent) => void,
): EventSubscription {
  return requireModule().addListener('onMicChunk', listener as (event: never) => void);
}

export function addLevelListener(
  listener: (event: LevelEvent) => void,
): EventSubscription {
  return requireModule().addListener('onLevel', listener as (event: never) => void);
}

export function addInterruptionListener(
  listener: (event: InterruptionEvent) => void,
): EventSubscription {
  return requireModule().addListener('onInterruption', listener as (event: never) => void);
}

export function addPlaybackOverflowListener(
  listener: (event: PlaybackOverflowEvent) => void,
): EventSubscription {
  return requireModule().addListener(
    'onPlaybackOverflow',
    listener as (event: never) => void,
  );
}

export function addErrorListener(
  listener: (event: VoiceAudioErrorEvent) => void,
): EventSubscription {
  return requireModule().addListener('onError', listener as (event: never) => void);
}
