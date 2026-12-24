// Live voice session client (docs/bmad/08–10, OpenAPI /v1/voice/*).
//
// API mode only. Flow: recording consent -> create session (atomic quota
// reservation server-side, Idempotency-Key) -> single-use stream token ->
// WebSocket with subprotocols ['lerivo-stream', 'vst_…'] -> binary PCM16
// frames (16 kHz up, 24 kHz down) + JSON control events. The provider
// key/model never reach the client; quota, cutoff and settle are decided
// by the server, this module only transports audio and surfaces events.
//
// Audio capture/playback is implemented for web (getUserMedia + WebAudio).
// Native has no audio module in this build yet: voiceLiveSupport() says
// so honestly and the screens must not pretend otherwise.
import { Platform } from 'react-native';
import { apiRequest, newIdempotencyKey } from './httpClient';
import { RepositoryError } from './repository';
import { decodePcm16, newResamplerState, resampleToPcm16, ResamplerState } from './pcm';

export const VOICE_INPUT_SAMPLE_RATE = 16000;
export const VOICE_OUTPUT_SAMPLE_RATE = 24000;
/** Server minimum reservation (quota.go minSessionSeconds). */
export const VOICE_MIN_SESSION_SECONDS = 60;

export interface RecordingConsent {
  granted: boolean;
  policyVersion: string;
  policyText: string;
}

interface ConsentsResponse {
  consents?: { kind: string; granted: boolean; policyVersion: string }[];
  recordingPolicy?: { version: string; text: string };
}

function toRecordingConsent(raw: ConsentsResponse): RecordingConsent {
  const recording = (raw.consents ?? []).find((c) => c.kind === 'recording');
  return {
    granted: recording?.granted ?? false,
    policyVersion: raw.recordingPolicy?.version ?? recording?.policyVersion ?? '',
    policyText: raw.recordingPolicy?.text ?? '',
  };
}

export async function getRecordingConsent(): Promise<RecordingConsent> {
  return toRecordingConsent(await apiRequest<ConsentsResponse>('/me/consents'));
}

export async function grantRecordingConsent(policyVersion: string): Promise<RecordingConsent> {
  return toRecordingConsent(await apiRequest<ConsentsResponse>('/me/consents', {
    method: 'POST',
    body: { kind: 'recording', granted: true, policyVersion },
  }));
}

/** Server-reported voice seconds still available this period (null = unknown). */
export async function getVoiceQuotaAvailableSeconds(): Promise<number | null> {
  const raw = await apiRequest<{ quota?: { availableSeconds?: number } }>('/me/subscription');
  return typeof raw.quota?.availableSeconds === 'number' ? raw.quota.availableSeconds : null;
}

export interface VoiceSessionCreated {
  sessionId: string;
  streamUrl: string;
  streamToken: string;
  streamTokenExpiresAt: string;
  reservedSeconds: number;
  quotaAvailableSeconds: number | null;
}

export type VoiceCorrectionStyle = 'gentle' | 'balanced' | 'strict';

/** Setup uses 'detailed'; the voice API accepts gentle|balanced|strict. */
export function toVoiceCorrectionStyle(style: 'gentle' | 'balanced' | 'detailed'): VoiceCorrectionStyle {
  return style === 'detailed' ? 'strict' : style;
}

export async function createVoiceSession(params: {
  difficulty: string;
  correctionStyle: VoiceCorrectionStyle;
  requestedSeconds: number;
  idempotencyKey: string;
}): Promise<VoiceSessionCreated> {
  const raw = await apiRequest<{
    sessionId: string;
    streamUrl: string;
    streamToken?: string;
    streamTokenExpiresAt: string;
    reservedSeconds: number;
    quota?: { availableSeconds?: number };
  }>('/voice/sessions', {
    method: 'POST',
    idempotencyKey: params.idempotencyKey,
    body: {
      difficulty: params.difficulty,
      correctionStyle: params.correctionStyle,
      requestedSeconds: params.requestedSeconds,
    },
  });
  if (!raw.streamToken) {
    // Idempotent replay of a session that already connected/ended: there
    // is no fresh token to stream with. Surface it instead of hanging.
    throw new RepositoryError(
      'SESSION_ALREADY_ACTIVE',
      'This session was already started. Wait a moment, then start a new one.',
    );
  }
  return {
    sessionId: raw.sessionId,
    streamUrl: raw.streamUrl,
    streamToken: raw.streamToken,
    streamTokenExpiresAt: raw.streamTokenExpiresAt,
    reservedSeconds: raw.reservedSeconds,
    quotaAvailableSeconds:
      typeof raw.quota?.availableSeconds === 'number' ? raw.quota.availableSeconds : null,
  };
}

export interface VoiceTranscriptSegment {
  speaker: 'learner' | 'tutor' | string;
  text: string;
  startedOffsetMs: number;
  endedOffsetMs: number;
}

export interface VoiceSessionResult {
  sessionId: string;
  status: string; // reserved | active | ended | cutoff | failed | expired
  endReason: string;
  reservedSeconds: number;
  activeSeconds: number;
  settledSeconds: number | null;
  releasedSeconds: number | null;
  quotaAvailableSeconds: number | null;
  quotaResetDate: string | null;
  transcript: VoiceTranscriptSegment[];
}

export async function getVoiceSessionResult(sessionId: string): Promise<VoiceSessionResult> {
  const raw = await apiRequest<{
    sessionId: string;
    status: string;
    endReason?: string;
    reservedSeconds: number;
    activeSeconds?: number;
    settledSeconds?: number;
    releasedSeconds?: number;
    quota?: { availableSeconds?: number; resetDate?: string };
    transcript?: VoiceTranscriptSegment[];
  }>(`/voice/sessions/${encodeURIComponent(sessionId)}`);
  return {
    sessionId: raw.sessionId,
    status: raw.status,
    endReason: raw.endReason ?? '',
    reservedSeconds: raw.reservedSeconds,
    activeSeconds: raw.activeSeconds ?? 0,
    settledSeconds: typeof raw.settledSeconds === 'number' ? raw.settledSeconds : null,
    releasedSeconds: typeof raw.releasedSeconds === 'number' ? raw.releasedSeconds : null,
    quotaAvailableSeconds:
      typeof raw.quota?.availableSeconds === 'number' ? raw.quota.availableSeconds : null,
    quotaResetDate: raw.quota?.resetDate ?? null,
    transcript: raw.transcript ?? [],
  };
}

export function isTerminalVoiceStatus(status: string): boolean {
  return status === 'ended' || status === 'cutoff' || status === 'failed' || status === 'expired';
}

/** Honest, learner-readable explanation for a server end reason. */
export function voiceEndReasonLabel(reason: string): string {
  switch (reason) {
    case 'completed': return 'You ended the session.';
    case 'quota_exhausted': return 'Session ended by the server: the reserved voice minutes ran out.';
    case 'kill_switch': return 'Session ended by the server: voice was switched off by the operator.';
    case 'idle': return 'Session ended by the server after a period of silence.';
    case 'disconnected': return 'The connection dropped, so the server closed the session.';
    case 'provider_error':
    case 'provider_unavailable':
      return 'The voice tutor became unavailable. Any unused minutes were returned.';
    case 'expired': return 'The session expired before it started. No minutes were used.';
    case 'connect_failed': return 'The session could not connect. No minutes were used.';
    case 'heartbeat_expired': return 'The session was closed after the connection was lost.';
    default: return reason ? `Session ended (${reason}).` : 'Session ended.';
  }
}

/** Map API errors to honest learner copy; never invent a success. */
export function voiceErrorMessage(error: unknown): string {
  if (error instanceof RepositoryError) {
    const available = error.details?.availableSeconds;
    const resetDate = error.details?.resetDate;
    switch (error.code) {
      case 'CONSENT_REQUIRED':
        return 'Recording consent is required before your first voice session.';
      case 'QUOTA_EXHAUSTED':
        return `Not enough voice minutes left${typeof available === 'number' ? ` (${available} seconds available)` : ''}.`
          + `${typeof resetDate === 'string' && resetDate ? ` Minutes reset on ${resetDate}.` : ''}`
          + ' Text conversation stays available.';
      case 'SESSION_ALREADY_ACTIVE':
        return 'Another voice session is still active on your account. End it or wait for it to close, then try again.';
      case 'PROVIDER_BUDGET_EXHAUSTED':
        return 'Voice practice is paused for today (daily provider budget reached). Text conversation stays available.';
      case 'SERVICE_UNAVAILABLE':
        return 'The voice tutor is not available right now (not configured or switched off). Text conversation stays available.';
      case 'RATE_LIMITED':
        return 'Too many session attempts. Wait a minute, then try again.';
      case 'NETWORK_OFFLINE':
        return 'Cannot reach the LERIVO server. Check your connection and try again.';
      default:
        return error.message;
    }
  }
  if (error instanceof VoiceLiveError) return error.message;
  return 'Something went wrong starting the voice session. Please try again.';
}

export class VoiceLiveError extends Error {
  code: 'mic-denied' | 'mic-unavailable' | 'unsupported' | 'connect-failed' | 'provider-unavailable';
  constructor(code: VoiceLiveError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

export type VoiceStreamEvent =
  | { type: 'session_active'; sessionId: string; reservedSeconds: number; endsAt: string }
  | { type: 'transcript'; speaker: 'learner' | 'tutor'; text: string; final: boolean }
  | { type: 'tutor_speaking' }
  | { type: 'interrupted' }
  | { type: 'turn_complete' }
  | { type: 'wrap_up'; secondsLeft: number }
  | { type: 'idle_warning' }
  | { type: 'session_ended'; reason: string; settledSeconds: number; reservedSeconds: number; quotaAvailableSeconds: number | null }
  | { type: 'error'; code: string; message: string };

function parseStreamEvent(raw: string): VoiceStreamEvent | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (parsed.type) {
    case 'session_active':
      return {
        type: 'session_active',
        sessionId: String(parsed.sessionId ?? ''),
        reservedSeconds: Number(parsed.reservedSeconds ?? 0),
        endsAt: String(parsed.endsAt ?? ''),
      };
    case 'transcript':
      return {
        type: 'transcript',
        speaker: parsed.speaker === 'learner' ? 'learner' : 'tutor',
        text: String(parsed.text ?? ''),
        final: parsed.final === true,
      };
    case 'tutor_speaking': return { type: 'tutor_speaking' };
    case 'interrupted': return { type: 'interrupted' };
    case 'turn_complete': return { type: 'turn_complete' };
    case 'wrap_up': return { type: 'wrap_up', secondsLeft: Number(parsed.secondsLeft ?? 0) };
    case 'idle_warning': return { type: 'idle_warning' };
    case 'session_ended': {
      const quota = parsed.quota as { availableSeconds?: number } | undefined;
      return {
        type: 'session_ended',
        reason: String(parsed.reason ?? ''),
        settledSeconds: Number(parsed.settledSeconds ?? 0),
        reservedSeconds: Number(parsed.reservedSeconds ?? 0),
        quotaAvailableSeconds:
          typeof quota?.availableSeconds === 'number' ? quota.availableSeconds : null,
      };
    }
    case 'error':
      return { type: 'error', code: String(parsed.code ?? ''), message: String(parsed.message ?? '') };
    default:
      return null;
  }
}

export interface VoiceLiveSupport {
  supported: boolean;
  /** Honest reason when unsupported (native module missing, no mic API…). */
  reason: string | null;
}

export function voiceLiveSupport(): VoiceLiveSupport {
  if (Platform.OS !== 'web') {
    return {
      supported: false,
      reason: 'Live voice is not supported on this device yet: the native audio module has not been built. '
        + 'Use text conversation here, or open LERIVO on the web for voice practice.',
    };
  }
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  const hasMic = typeof nav?.mediaDevices?.getUserMedia === 'function';
  const hasAudio = typeof (globalThis as { AudioContext?: unknown }).AudioContext === 'function'
    || typeof (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext === 'function';
  const hasWs = typeof (globalThis as { WebSocket?: unknown }).WebSocket === 'function';
  if (!hasMic || !hasAudio || !hasWs) {
    return {
      supported: false,
      reason: 'This browser cannot capture microphone audio for live voice. '
        + 'Try a current Chrome/Edge/Safari over HTTPS, or use text conversation.',
    };
  }
  return { supported: true, reason: null };
}

export interface VoiceLiveHandlers {
  onEvent: (event: VoiceStreamEvent) => void;
  /** Socket closed. `ended` is true when session_ended arrived first. */
  onClose: (info: { ended: boolean }) => void;
}

/**
 * One live session: microphone capture (resampled to PCM16 16 kHz),
 * tutor playback (PCM16 24 kHz scheduled gaplessly, flushed on
 * barge-in `interrupted`), and the control channel (mute/unmute/end).
 * Web only — construct after voiceLiveSupport() passes.
 */
export class VoiceLiveClient {
  private handlers: VoiceLiveHandlers;
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muted = false;
  private ended = false;
  private disposed = false;
  private resampler: ResamplerState = newResamplerState();
  private pendingPcm: number[] = [];
  // Playback scheduling.
  private nextPlayAt = 0;
  private playing = new Set<AudioBufferSourceNode>();

  constructor(handlers: VoiceLiveHandlers) {
    this.handlers = handlers;
  }

  /**
   * Ask for the microphone BEFORE creating a session, so a denied
   * permission never reserves quota. Throws VoiceLiveError.
   */
  async acquireMicrophone(): Promise<void> {
    const support = voiceLiveSupport();
    if (!support.supported) {
      throw new VoiceLiveError('unsupported', support.reason ?? 'Live voice is not supported here.');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      const name = (e as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new VoiceLiveError(
          'mic-denied',
          'Microphone permission was denied, so the voice session did not start and no minutes were used. '
            + 'Allow microphone access in your browser, or use text conversation.',
        );
      }
      throw new VoiceLiveError(
        'mic-unavailable',
        'No usable microphone was found, so the voice session did not start and no minutes were used.',
      );
    }
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext
      ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new VoiceLiveError('unsupported', 'WebAudio is not available in this browser.');
    this.ctx = new Ctor();
    await this.ctx.resume().catch(() => undefined);
  }

  /**
   * Open the stream socket and start capture. Resolves on
   * `session_active`; rejects if the server errors/closes before that
   * (e.g. provider unavailable — settled 0 by the server).
   */
  connect(created: VoiceSessionCreated): Promise<void> {
    if (!this.ctx || !this.stream) {
      return Promise.reject(new VoiceLiveError('mic-unavailable', 'Microphone is not ready.'));
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(created.streamUrl, ['lerivo-stream', created.streamToken]);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      ws.onmessage = (msg: MessageEvent) => {
        if (typeof msg.data === 'string') {
          const event = parseStreamEvent(msg.data);
          if (!event) return;
          if (event.type === 'interrupted') this.flushPlayback();
          if (event.type === 'session_ended') this.ended = true;
          this.handlers.onEvent(event);
          if (!settled && event.type === 'session_active') {
            settled = true;
            this.startCapture();
            resolve();
          } else if (!settled && event.type === 'error') {
            settled = true;
            reject(new VoiceLiveError(
              'provider-unavailable',
              'The voice tutor is unavailable right now. The session did not start and no minutes were used.',
            ));
          }
        } else if (msg.data instanceof ArrayBuffer) {
          this.playPcm24k(msg.data);
        }
      };
      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new VoiceLiveError(
            'connect-failed',
            'Could not connect to the voice session. If a reservation was made it is released automatically; '
              + 'check your remaining minutes before retrying.',
          ));
        }
      };
      ws.onclose = () => {
        const ended = this.ended;
        this.stopCapture();
        if (!settled) {
          settled = true;
          reject(new VoiceLiveError(
            'connect-failed',
            'The voice connection closed before the session started. No tutor audio was received.',
          ));
        }
        if (!this.disposed) this.handlers.onClose({ ended });
      };
    });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.stream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    if (muted) this.pendingPcm = [];
    this.sendControl(muted ? 'mute' : 'unmute');
  }

  /** Ask the server to end; it replies session_ended with the settle. */
  end(): void {
    this.sendControl('end');
  }

  dispose(): void {
    this.disposed = true;
    this.stopCapture();
    this.flushPlayback();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
    this.ws = null;
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close().catch(() => undefined);
    this.ctx = null;
  }

  private sendControl(type: 'end' | 'mute' | 'unmute'): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type }));
    }
  }

  private startCapture(): void {
    if (!this.ctx || !this.stream || this.processor) return;
    this.source = this.ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor is deprecated but universally available and needs no
    // separate worklet module for Metro web to serve; buffer ~85 ms at 48k.
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
    this.processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (this.muted || this.ended || this.disposed) return;
      const input = event.inputBuffer.getChannelData(0);
      const pcm = resampleToPcm16(this.resampler, input, this.ctx?.sampleRate ?? VOICE_INPUT_SAMPLE_RATE, VOICE_INPUT_SAMPLE_RATE);
      for (let i = 0; i < pcm.length; i += 1) this.pendingPcm.push(pcm[i]);
      // Flush ~100 ms frames (1600 samples) — well under the server read limit.
      while (this.pendingPcm.length >= 1600) {
        const frame = Int16Array.from(this.pendingPcm.splice(0, 1600));
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(frame.buffer);
        }
      }
    };
    this.source.connect(this.processor);
    // ScriptProcessor only runs while connected to the destination; route
    // through a muted gain so the learner never hears themselves.
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.processor.connect(sink);
    sink.connect(this.ctx.destination);
  }

  private stopCapture(): void {
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    this.pendingPcm = [];
  }

  private playPcm24k(data: ArrayBuffer): void {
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
  }

  /** Barge-in: drop queued tutor audio immediately. */
  private flushPlayback(): void {
    this.playing.forEach((source) => {
      try { source.stop(); } catch { /* already ended */ }
    });
    this.playing.clear();
    this.nextPlayAt = 0;
  }
}

export { newIdempotencyKey };
