// Live voice session client (docs/bmad/08–10, OpenAPI /v1/voice/*).
//
// API mode only. Flow: recording consent -> create session (atomic quota
// reservation server-side, Idempotency-Key) -> single-use stream token ->
// WebSocket with subprotocols ['lerivo-stream', 'vst_…'] -> binary PCM16
// frames (16 kHz up, 24 kHz down) + JSON control events. The provider
// key/model never reach the client; quota, cutoff and settle are decided
// by the server, this module only transports audio and surfaces events.
//
// Audio capture/playback sits behind VoiceAudioEngine
// (voiceAudioEngine.ts, docs/bmad/13 §9): web uses getUserMedia +
// WebAudio, Android uses the local Kotlin module
// modules/lerivo-voice-audio (docs/bmad/12). iOS has no native module
// yet and voiceLiveSupport() says so honestly.
import { Platform } from 'react-native';
import { apiRequest, newIdempotencyKey } from './httpClient';
import { RepositoryError } from './repository';
import {
  NativeVoiceAudioEngine,
  PcmFrameAccumulator,
  VoiceAudioEngine,
  VoiceAudioError,
  WebVoiceAudioEngine,
} from './voiceAudioEngine';
import * as LerivoVoiceAudio from '../../modules/lerivo-voice-audio/src/LerivoVoiceAudio';

export {
  VOICE_INPUT_SAMPLE_RATE,
  VOICE_OUTPUT_SAMPLE_RATE,
} from './voiceAudioEngine';
/** Server minimum reservation (quota.go minSessionSeconds). */
export const VOICE_MIN_SESSION_SECONDS = 60;
/** Max wait for session_active after opening the stream socket. */
export const VOICE_CONNECT_TIMEOUT_MS = 15000;

export interface RecordingConsent {
  granted: boolean;
  policyVersion: string;
  policyText: string;
}

interface ConsentsResponse {
  consents?: { kind: string; granted: boolean; policyVersion: string }[];
  recordingPolicy?: { version: string; text: string };
}

const RECORDING_POLICY_EN = 'Session audio is sent directly to the AI provider for processing and is not stored. '
  + 'The conversation transcript is stored with your account as the session result until you delete it. '
  + 'Sessions use voice quota based on the active duration measured by the server.';

function toRecordingConsent(raw: ConsentsResponse): RecordingConsent {
  const recording = (raw.consents ?? []).find((c) => c.kind === 'recording');
  const version = raw.recordingPolicy?.version ?? recording?.policyVersion ?? '';
  return {
    granted: recording?.granted ?? false,
    policyVersion: version,
    policyText: version === 'recording-v1' ? RECORDING_POLICY_EN : (raw.recordingPolicy?.text ?? ''),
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

export interface VoiceAvailability {
  available: boolean;
  reason: 'ready' | 'not_configured' | 'budget_exhausted' | string;
}

/** PF08-S2: could a live session start right now (provider configured
 *  and within daily budget)? Checked on the Ready screen so it never
 *  claims Leri is ready and only fails after Start. */
export async function getVoiceAvailability(): Promise<VoiceAvailability> {
  const raw = await apiRequest<{ available?: boolean; reason?: string }>('/voice/availability');
  return { available: raw.available === true, reason: raw.reason ?? 'not_configured' };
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
  /** Chosen setup: stored server-side, enters the prompt + title. */
  modeId?: string;
  scenarioId?: string;
  /** PF08-S1: style/persona/accent really enter the tutor instruction. */
  style?: 'guided' | 'free-flow';
  voicePersona?: string;
  accent?: string;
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
      ...(params.modeId ? { modeId: params.modeId } : {}),
      ...(params.scenarioId ? { scenarioId: params.scenarioId } : {}),
      ...(params.style ? { style: params.style } : {}),
      ...(params.voicePersona ? { voicePersona: params.voicePersona } : {}),
      ...(params.accent ? { accent: params.accent } : {}),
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
  xpEarned: number;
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
    xpEarned?: number;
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
    xpEarned: typeof raw.xpEarned === 'number' ? raw.xpEarned : 0,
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
      case 'NETWORK_TIMEOUT':
        return 'The LERIVO server took too long to respond — it may still be waking up. Wait a moment and try again.';
      case 'SERVER_WAKING':
        return 'The LERIVO server is waking up and is not ready yet. Wait a few seconds and try again.';
      default:
        return error.message;
    }
  }
  if (error instanceof VoiceLiveError) return error.message;
  return 'Something went wrong starting the voice session. Please try again.';
}

export class VoiceLiveError extends Error {
  code: 'mic-denied' | 'mic-unavailable' | 'unsupported' | 'cancelled' | 'connect-failed' | 'provider-unavailable';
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
  if (Platform.OS === 'android') {
    if (LerivoVoiceAudio.isAvailable()) {
      return { supported: true, reason: null };
    }
    return {
      supported: false,
      reason: 'Live voice needs the LERIVO Android app build with the native audio '
        + 'module; it is not available in Expo Go or this build. '
        + 'Use text conversation here, or open LERIVO on the web for voice practice.',
    };
  }
  if (Platform.OS !== 'web') {
    return {
      supported: false,
      reason: 'Live voice is not supported on this device yet: the native audio '
        + 'module exists for Android only so far. '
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

/** Engine for this platform; the only platform branch in the client. */
function createVoiceAudioEngine(): VoiceAudioEngine {
  if (Platform.OS === 'android') {
    return new NativeVoiceAudioEngine(LerivoVoiceAudio);
  }
  return new WebVoiceAudioEngine();
}

export interface VoiceLiveHandlers {
  onEvent: (event: VoiceStreamEvent) => void;
  /** Socket closed. `ended` is true when session_ended arrived first. */
  onClose: (info: { ended: boolean }) => void;
  /** Optional RMS levels 0–1 (mic/tutor) for the session indicator. */
  onLevel?: (level: { input: number; output: number }) => void;
  /**
   * Optional native interruption (phone call / focus loss / route
   * change). The client already flushes playback; the screen decides
   * copy. focus_loss also ends the session politely via end().
   */
  onInterruption?: (reason: 'focus_loss' | 'route_change' | 'noisy') => void;
}

/**
 * One live session: protocol client shared by web and native.
 * Owns the WebSocket, event parsing, 3200-byte uplink framing and the
 * control channel (mute/unmute/end); capture/playback belong to the
 * platform VoiceAudioEngine (docs/bmad/13 §9). Construct after
 * voiceLiveSupport() passes.
 */
export class VoiceLiveClient {
  private handlers: VoiceLiveHandlers;
  private engine: VoiceAudioEngine;
  private ws: WebSocket | null = null;
  private muted = false;
  private ended = false;
  private disposed = false;
  private capturing = false;
  private uplink = new PcmFrameAccumulator();

  constructor(handlers: VoiceLiveHandlers, engine?: VoiceAudioEngine) {
    this.handlers = handlers;
    this.engine = engine ?? createVoiceAudioEngine();
    this.engine.onLevel = (level) => {
      if (!this.disposed) this.handlers.onLevel?.(level);
    };
    this.engine.onInterruption = (reason) => {
      if (this.disposed) return;
      this.engine.flushPlayback();
      this.handlers.onInterruption?.(reason);
      // A phone call / focus loss must not leave a session running
      // unattended: end politely; the server settles elapsed time.
      if (reason === 'focus_loss' && !this.ended) this.end();
    };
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
      await this.engine.acquire();
    } catch (e) {
      if (e instanceof VoiceAudioError) throw new VoiceLiveError(e.code, e.message);
      throw e;
    }
  }

  /**
   * Open the stream socket and start capture. Resolves on
   * `session_active`; rejects if the server errors/closes before that
   * (e.g. provider unavailable — settled 0 by the server).
   */
  connect(created: VoiceSessionCreated): Promise<void> {
    if (this.disposed) {
      return Promise.reject(new VoiceLiveError('cancelled', 'Voice session start was cancelled.'));
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(created.streamUrl, ['lerivo-stream', created.streamToken]);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      // A socket stuck in CONNECTING (paused host, dead route) must
      // not hang the starting screen forever: fail, close it, and
      // let the learner retry. The reservation expires server-side.
      const connectTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* already closing */ }
        reject(new VoiceLiveError(
          'connect-failed',
          'Connecting to the voice session timed out. The server may still be waking up; '
            + 'wait a moment and try again. If a reservation was made it is released automatically.',
        ));
      }, VOICE_CONNECT_TIMEOUT_MS);
      const settle = () => { clearTimeout(connectTimer); };
      ws.onmessage = (msg: MessageEvent) => {
        if (typeof msg.data === 'string') {
          const event = parseStreamEvent(msg.data);
          if (!event) return;
          if (event.type === 'interrupted') this.engine.flushPlayback();
          if (event.type === 'session_ended') this.ended = true;
          this.handlers.onEvent(event);
          if (!settled && event.type === 'session_active') {
            settled = true;
            settle();
            this.startCapture();
            resolve();
          } else if (!settled && event.type === 'error') {
            settled = true;
            settle();
            reject(new VoiceLiveError(
              'provider-unavailable',
              'The voice tutor is unavailable right now. The session did not start and no minutes were used.',
            ));
          }
        } else if (msg.data instanceof ArrayBuffer) {
          this.engine.play(msg.data);
        }
      };
      ws.onerror = () => {
        if (!settled) {
          settled = true;
          settle();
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
          settle();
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
    this.engine.setMuted(muted);
    if (muted) this.uplink.clear();
    this.sendControl(muted ? 'mute' : 'unmute');
  }

  /** Ask the server to end; it replies session_ended with the settle. */
  end(): void {
    this.sendControl('end');
  }

  dispose(): void {
    this.disposed = true;
    this.stopCapture();
    this.engine.dispose();
    // Close CONNECTING sockets too: disposing while the session is
    // still starting must not leave a socket that later opens and
    // starts capture ownerless. onclose still rejects a pending
    // connect() promise.
    if (this.ws
      && (this.ws.readyState === WebSocket.OPEN
        || this.ws.readyState === WebSocket.CONNECTING)) {
      try { this.ws.close(); } catch { /* already closing */ }
    }
    this.ws = null;
  }

  private sendControl(type: 'end' | 'mute' | 'unmute'): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type }));
    }
  }

  private startCapture(): void {
    if (this.capturing || this.disposed) return;
    this.capturing = true;
    this.engine.startCapture((pcm16k) => {
      if (this.muted || this.ended || this.disposed) return;
      // Exact 3200-byte / 100 ms frames on the wire, whatever chunk
      // size the engine produced (docs/bmad/13 §5.1).
      for (const frame of this.uplink.push(pcm16k)) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(frame);
        }
      }
    });
  }

  private stopCapture(): void {
    this.capturing = false;
    this.uplink.clear();
    this.engine.stopCapture();
  }
}

export { newIdempotencyKey };
