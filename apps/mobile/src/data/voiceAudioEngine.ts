// Audio engines behind the live-voice protocol client
// (docs/bmad/13 §9.1: one protocol client, two audio engines).
//
// VoiceLiveClient owns the WebSocket, event parsing and framing; an
// engine owns only microphone capture and tutor playback for its
// platform:
//  - WebVoiceAudioEngine: getUserMedia + WebAudio (the proven path).
//  - NativeVoiceAudioEngine: the local Kotlin module
//    modules/lerivo-voice-audio (Android; docs/bmad/12).
//
// This file has no react-native import so its logic (chunk framing,
// PCM byte conversions, native-engine state) is unit-testable in Node
// with a fake native module. Platform selection lives in voiceLive.ts.
import { decodePcm16, newResamplerState, resampleToPcm16, ResamplerState } from './pcm';
import type {
  EventSubscription,
  InterruptionEvent,
  LevelEvent,
  MicChunkEvent,
  VoiceAudioErrorEvent,
  VoiceAudioStartResult,
  VoicePermissionResponse,
} from '../../modules/lerivo-voice-audio/src/LerivoVoiceAudio';

export const VOICE_INPUT_SAMPLE_RATE = 16000;
export const VOICE_OUTPUT_SAMPLE_RATE = 24000;
/** Uplink frame on the wire: 1600 samples = 3200 bytes = 100 ms. */
export const UPLINK_FRAME_BYTES = 3200;

export type VoiceAudioErrorCode =
  | 'mic-denied'
  | 'mic-unavailable'
  | 'unsupported'
  // dispose() raced an in-flight acquire(); everything acquired so
  // far has already been released again (no live mic track left).
  | 'cancelled';

export class VoiceAudioError extends Error {
  code: VoiceAudioErrorCode;
  constructor(code: VoiceAudioErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface VoiceAudioEngine {
  /**
   * Permission + device preparation. Called BEFORE the session is
   * created, so a denial never reserves quota.
   * Throws VoiceAudioError.
   */
  acquire(): Promise<void>;
  /**
   * Start capture; the client calls this only after session_active.
   * onPcm receives PCM16-LE mono 16 kHz in free-sized chunks — the
   * client frames it into exact 3200-byte WebSocket frames.
   */
  startCapture(onPcm: (pcm16k: ArrayBuffer) => void): void;
  stopCapture(): void;
  /** True = produce no frames at all (not silence) + drop leftovers. */
  setMuted(muted: boolean): void;
  /** One downlink frame as-is: PCM16-LE mono 24 kHz, variable size. */
  play(pcm24k: ArrayBuffer): void;
  /** Barge-in/dispose: stop what is playing + drop every queue. */
  flushPlayback(): void;
  /** Release mic/device; idempotent; engine is dead afterwards. */
  dispose(): void;
  /** Optional RMS levels 0–1 for the session screen indicator. */
  onLevel?: (level: { input: number; output: number }) => void;
  /** Optional native interruption (focus loss, route change, noisy). */
  onInterruption?: (reason: InterruptionEvent['reason']) => void;
}

// ---------------------------------------------------------------------
// PCM byte helpers (pure, unit-tested)
// ---------------------------------------------------------------------

/** Copy a Uint8Array view into a standalone ArrayBuffer of its bytes. */
export function pcmBytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** View an ArrayBuffer as bytes without copying. */
export function arrayBufferToPcmBytes(buffer: ArrayBuffer): Uint8Array {
  return new Uint8Array(buffer);
}

/**
 * Accumulates free-sized PCM chunks and emits exact-size frames.
 * This is what makes the wire format identical on web and native:
 * whatever chunk size the engine produces, the server only ever sees
 * 3200-byte / 100 ms frames (docs/bmad/13 §5.1).
 */
export class PcmFrameAccumulator {
  private pending = new Uint8Array(0);
  private readonly frameBytes: number;

  constructor(frameBytes: number = UPLINK_FRAME_BYTES) {
    this.frameBytes = frameBytes;
  }

  /** Feed a chunk; returns every complete frame now available. */
  push(chunk: ArrayBuffer): ArrayBuffer[] {
    const incoming = new Uint8Array(chunk);
    if (incoming.byteLength === 0) return [];
    const merged = new Uint8Array(this.pending.byteLength + incoming.byteLength);
    merged.set(this.pending, 0);
    merged.set(incoming, this.pending.byteLength);
    const frames: ArrayBuffer[] = [];
    let offset = 0;
    while (merged.byteLength - offset >= this.frameBytes) {
      frames.push(
        pcmBytesToArrayBuffer(merged.subarray(offset, offset + this.frameBytes)),
      );
      offset += this.frameBytes;
    }
    this.pending = merged.slice(offset);
    return frames;
  }

  /** Drop the partial frame (mute/dispose: leftover audio is stale). */
  clear(): void {
    this.pending = new Uint8Array(0);
  }

  get pendingBytes(): number {
    return this.pending.byteLength;
  }
}

/** RMS level 0–1 of a PCM16-LE buffer (web level indicator). */
export function pcmRmsLevel(data: ArrayBuffer): number {
  const samples = decodePcm16(data);
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return Math.min(1, Math.sqrt(sum / samples.length));
}

// ---------------------------------------------------------------------
// Web engine (moved from VoiceLiveClient unchanged in behaviour)
// ---------------------------------------------------------------------

export class WebVoiceAudioEngine implements VoiceAudioEngine {
  onLevel?: VoiceAudioEngine['onLevel'];
  onInterruption?: VoiceAudioEngine['onInterruption'];

  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muted = false;
  private disposed = false;
  private resampler: ResamplerState = newResamplerState();
  private onPcm: ((pcm16k: ArrayBuffer) => void) | null = null;
  // Playback scheduling.
  private nextPlayAt = 0;
  private playing = new Set<AudioBufferSourceNode>();

  async acquire(): Promise<void> {
    if (this.disposed) {
      throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
    }
    const nav = (globalThis as { navigator?: Navigator }).navigator;
    if (typeof nav?.mediaDevices?.getUserMedia !== 'function') {
      throw new VoiceAudioError(
        'unsupported',
        'This browser cannot capture microphone audio for live voice. '
          + 'Try a current Chrome/Edge/Safari over HTTPS, or use text conversation.',
      );
    }
    let stream: MediaStream;
    try {
      stream = await nav.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      if (this.disposed) {
        throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
      }
      const name = (e as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new VoiceAudioError(
          'mic-denied',
          'Microphone permission was denied, so the voice session did not start and no minutes were used. '
            + 'Allow microphone access in your browser, or use text conversation.',
        );
      }
      throw new VoiceAudioError(
        'mic-unavailable',
        'No usable microphone was found, so the voice session did not start and no minutes were used.',
      );
    }
    // dispose() may have run while the permission prompt was open:
    // the stream arrived after disposal, so stop its tracks here —
    // otherwise the mic stays live with nobody owning it.
    if (this.disposed) {
      stream.getTracks().forEach((track) => track.stop());
      throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
    }
    this.stream = stream;
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext
      ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      this.releaseStream();
      throw new VoiceAudioError('unsupported', 'WebAudio is not available in this browser.');
    }
    this.ctx = new Ctor();
    await this.ctx.resume().catch(() => undefined);
    if (this.disposed) {
      // dispose() already closed/nulled ctx and stopped the stream;
      // close again defensively in case resume revived it.
      const ctx = this.ctx;
      this.ctx = null;
      this.releaseStream();
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
      throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
    }
    if (this.ctx.state !== 'running') {
      // Autoplay policy kept the context suspended: capture/playback
      // would be silent while the session clock runs. Fail honestly
      // before any quota is reserved, and release the mic.
      const state = this.ctx.state;
      const ctx = this.ctx;
      this.ctx = null;
      this.releaseStream();
      void ctx.close().catch(() => undefined);
      throw new VoiceAudioError(
        'mic-unavailable',
        `The browser kept audio blocked (AudioContext ${state}), so the voice session did not start and no minutes were used. `
          + 'Tap Start again, or check the browser autoplay/microphone settings. Text conversation stays available.',
      );
    }
  }

  private releaseStream(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  startCapture(onPcm: (pcm16k: ArrayBuffer) => void): void {
    if (this.disposed || !this.ctx || !this.stream || this.processor) return;
    this.onPcm = onPcm;
    this.source = this.ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor is deprecated but universally available and needs no
    // separate worklet module for Metro web to serve; buffer ~85 ms at 48k.
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
    this.processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (this.muted || this.disposed || !this.onPcm) return;
      const input = event.inputBuffer.getChannelData(0);
      const pcm = resampleToPcm16(
        this.resampler,
        input,
        this.ctx?.sampleRate ?? VOICE_INPUT_SAMPLE_RATE,
        VOICE_INPUT_SAMPLE_RATE,
      );
      if (pcm.length === 0) return;
      // Int16Array bytes are little-endian on every target platform;
      // copy so the buffer outlives the resampler's array.
      const frame = pcmBytesToArrayBuffer(
        new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength),
      );
      this.onLevel?.({ input: pcmRmsLevel(frame), output: 0 });
      this.onPcm(frame);
    };
    this.source.connect(this.processor);
    // ScriptProcessor only runs while connected to the destination; route
    // through a muted gain so the learner never hears themselves.
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.processor.connect(sink);
    sink.connect(this.ctx.destination);
  }

  stopCapture(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    this.onPcm = null;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.stream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    if (muted) this.onLevel?.({ input: 0, output: 0 });
  }

  play(data: ArrayBuffer): void {
    if (!this.ctx || this.disposed) return;
    const decoded = decodePcm16(data);
    if (decoded.length === 0) return;
    const buffer = this.ctx.createBuffer(1, decoded.length, VOICE_OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(decoded);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);
    const startAt = Math.max(this.ctx.currentTime + 0.02, this.nextPlayAt);
    source.start(startAt);
    this.nextPlayAt = startAt + buffer.duration;
    this.playing.add(source);
    source.onended = () => { this.playing.delete(source); };
    this.onLevel?.({ input: 0, output: pcmRmsLevel(data) });
  }

  flushPlayback(): void {
    this.playing.forEach((source) => {
      try { source.stop(); } catch { /* already ended */ }
    });
    this.playing.clear();
    this.nextPlayAt = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.stopCapture();
    this.flushPlayback();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => undefined);
    }
    this.ctx = null;
  }
}

// ---------------------------------------------------------------------
// Native engine (Android Kotlin module)
// ---------------------------------------------------------------------

/**
 * The native-module surface the engine needs. The real implementation
 * is modules/lerivo-voice-audio; unit tests inject a fake with this
 * exact shape (labelled test double, never shipped as a feature).
 */
export interface NativeVoiceAudioModule {
  isAvailable: () => boolean;
  getPermissionsAsync: () => Promise<VoicePermissionResponse>;
  requestPermissionsAsync: () => Promise<VoicePermissionResponse>;
  startAsync: (options?: {
    inputSampleRateHz?: 16000;
    outputSampleRateHz?: 24000;
    chunkMs?: number;
  }) => Promise<VoiceAudioStartResult>;
  stopAsync: () => Promise<void>;
  setMuted: (muted: boolean) => void;
  enqueuePlayback: (pcm: Uint8Array) => void;
  flushPlayback: () => void;
  addMicChunkListener: (listener: (event: MicChunkEvent) => void) => EventSubscription;
  addLevelListener: (listener: (event: LevelEvent) => void) => EventSubscription;
  addInterruptionListener: (
    listener: (event: InterruptionEvent) => void,
  ) => EventSubscription;
  addPlaybackOverflowListener: (
    listener: (event: { droppedMs: number }) => void,
  ) => EventSubscription;
  addErrorListener: (
    listener: (event: VoiceAudioErrorEvent) => void,
  ) => EventSubscription;
}

export class NativeVoiceAudioEngine implements VoiceAudioEngine {
  onLevel?: VoiceAudioEngine['onLevel'];
  onInterruption?: VoiceAudioEngine['onInterruption'];
  /** What the device actually offered at start (AEC etc.), for QA/UI honesty. */
  startResult: VoiceAudioStartResult | null = null;
  /** Last native error event, if any (capture/playback failure). */
  lastError: VoiceAudioErrorEvent | null = null;
  /** Total tutor audio dropped by the bounded native queue, ms. */
  overflowDroppedMs = 0;

  private readonly native: NativeVoiceAudioModule;
  private subscriptions: EventSubscription[] = [];
  private onPcm: ((pcm16k: ArrayBuffer) => void) | null = null;
  private muted = false;
  private started = false;
  private disposed = false;

  constructor(nativeModule: NativeVoiceAudioModule) {
    this.native = nativeModule;
  }

  async acquire(): Promise<void> {
    if (!this.native.isAvailable()) {
      throw new VoiceAudioError(
        'unsupported',
        'Live voice is not supported on this device yet: the native audio module '
          + 'is not in this build. Use text conversation here, or open LERIVO on '
          + 'the web for voice practice.',
      );
    }
    if (this.disposed) {
      throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
    }
    // Permission prompt happens here, before any session/quota exists.
    let permission = await this.native.getPermissionsAsync();
    if (this.disposed) {
      throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
    }
    if (!permission.granted) {
      permission = await this.native.requestPermissionsAsync();
    }
    if (this.disposed) {
      throw new VoiceAudioError('cancelled', 'Voice session start was cancelled.');
    }
    if (!permission.granted) {
      throw new VoiceAudioError(
        'mic-denied',
        'Microphone permission was denied, so the voice session did not start and '
          + 'no minutes were used. Allow microphone access for LERIVO in your '
          + 'phone settings, or use text conversation.',
      );
    }
  }

  startCapture(onPcm: (pcm16k: ArrayBuffer) => void): void {
    if (this.disposed || this.started) return;
    this.onPcm = onPcm;
    this.started = true;
    this.subscriptions.push(
      this.native.addMicChunkListener((event) => {
        if (this.disposed || this.muted || !this.onPcm) return;
        this.onPcm(pcmBytesToArrayBuffer(event.data));
      }),
      this.native.addLevelListener((event) => {
        if (!this.disposed) {
          this.onLevel?.({ input: this.muted ? 0 : event.input, output: event.output });
        }
      }),
      this.native.addInterruptionListener((event) => {
        if (!this.disposed) this.onInterruption?.(event.reason);
      }),
      this.native.addPlaybackOverflowListener((event) => {
        this.overflowDroppedMs += event.droppedMs;
      }),
      this.native.addErrorListener((event) => {
        this.lastError = event;
      }),
    );
    // Native start is async; capture chunks simply begin when it is
    // ready. A start failure is surfaced via lastError + interruption
    // so the session layer can end honestly instead of hanging silent.
    this.native
      .startAsync({
        inputSampleRateHz: VOICE_INPUT_SAMPLE_RATE,
        outputSampleRateHz: VOICE_OUTPUT_SAMPLE_RATE,
        chunkMs: 40,
      })
      .then((result) => {
        this.startResult = result;
        if (this.disposed) {
          // dispose() raced the native start: stop the device again
          // so no capture runs ownerless.
          void this.native.stopAsync().catch(() => undefined);
          return;
        }
        if (this.muted) this.native.setMuted(true);
      })
      .catch((e: unknown) => {
        const code = (e as { code?: string })?.code ?? 'start_failed';
        this.lastError = {
          code,
          message: e instanceof Error ? e.message : 'Native audio failed to start.',
        };
        if (!this.disposed) this.onInterruption?.('focus_loss');
      });
  }

  stopCapture(): void {
    this.onPcm = null;
    if (this.started) {
      this.started = false;
      void this.native.stopAsync().catch(() => undefined);
    }
    this.subscriptions.forEach((sub) => sub.remove());
    this.subscriptions = [];
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.native.setMuted(muted);
    if (muted) this.onLevel?.({ input: 0, output: 0 });
  }

  play(pcm24k: ArrayBuffer): void {
    if (this.disposed) return;
    // Copy: the WebSocket buffer must not be mutated by native later.
    this.native.enqueuePlayback(new Uint8Array(pcmBytesToArrayBuffer(arrayBufferToPcmBytes(pcm24k))));
  }

  flushPlayback(): void {
    this.native.flushPlayback();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopCapture();
    this.native.flushPlayback();
  }
}
