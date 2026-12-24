// Pure PCM helpers for live voice (no platform imports, unit-testable).
// Uplink: microphone float samples -> PCM16 little-endian at 16 kHz.
// Downlink: PCM16 little-endian at 24 kHz -> float samples for WebAudio.

export interface ResamplerState {
  carry: Float32Array;
  pos: number;
}

export function newResamplerState(): ResamplerState {
  return { carry: new Float32Array(0), pos: 0 };
}

/**
 * Streaming linear resample of float samples to PCM16 at targetRate.
 * State carries the fractional read position and leftover samples
 * across chunks so chunk boundaries do not click or drift.
 */
export function resampleToPcm16(
  state: ResamplerState,
  input: Float32Array,
  inputRate: number,
  targetRate: number,
): Int16Array {
  const merged = new Float32Array(state.carry.length + input.length);
  merged.set(state.carry, 0);
  merged.set(input, state.carry.length);
  const ratio = inputRate / targetRate;
  const out: number[] = [];
  let pos = state.pos;
  while (pos + 1 < merged.length) {
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const sample = merged[idx] * (1 - frac) + merged[idx + 1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out.push(clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff));
    pos += ratio;
  }
  const consumed = Math.floor(pos);
  state.carry = merged.slice(consumed);
  state.pos = pos - consumed;
  return Int16Array.from(out);
}

/** Decode a PCM16 little-endian frame to float samples in [-1, 1). */
export function decodePcm16(data: ArrayBuffer): Float32Array {
  const samples = Math.floor(data.byteLength / 2);
  const view = new DataView(data);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return out;
}
