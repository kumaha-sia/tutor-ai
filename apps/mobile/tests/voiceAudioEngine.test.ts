// Unit tests for the voice audio seam (docs/bmad/13 §9, 14).
// Run: npm run test:voice  (tsc -> /tmp, then node --test)
// The fake native module below is a TEST DOUBLE only: it records calls
// so engine state transitions can be asserted without a phone. It is
// never imported by app code and must not be presented as the feature.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  arrayBufferToPcmBytes,
  NativeVoiceAudioEngine,
  NativeVoiceAudioModule,
  PcmFrameAccumulator,
  pcmBytesToArrayBuffer,
  pcmRmsLevel,
  UPLINK_FRAME_BYTES,
  VoiceAudioError,
  WebVoiceAudioEngine,
} from '../src/data/voiceAudioEngine';
import { decodePcm16 } from '../src/data/pcm';

function bytes(length: number, fill: number): ArrayBuffer {
  return new Uint8Array(length).fill(fill).buffer;
}

test('accumulator frames free-sized chunks into exact 3200-byte frames', () => {
  const acc = new PcmFrameAccumulator();
  // Native 40 ms chunks: 1280 bytes each; 2.5 chunks = one frame.
  assert.equal(acc.push(bytes(1280, 1)).length, 0);
  assert.equal(acc.push(bytes(1280, 2)).length, 0);
  const frames = acc.push(bytes(1280, 3));
  assert.equal(frames.length, 1);
  assert.equal(frames[0].byteLength, UPLINK_FRAME_BYTES);
  assert.equal(acc.pendingBytes, 640);
  // Byte order preserved across chunk boundaries.
  const view = new Uint8Array(frames[0]);
  assert.equal(view[0], 1);
  assert.equal(view[1280], 2);
  assert.equal(view[2560], 3);
});

test('accumulator emits multiple frames and clear() drops the partial', () => {
  const acc = new PcmFrameAccumulator(100);
  const frames = acc.push(bytes(350, 7));
  assert.equal(frames.length, 3);
  assert.equal(acc.pendingBytes, 50);
  acc.clear();
  assert.equal(acc.pendingBytes, 0);
  assert.equal(acc.push(bytes(0, 0)).length, 0);
});

test('PCM byte <-> ArrayBuffer conversions copy views correctly', () => {
  const backing = new Uint8Array([9, 9, 1, 0, 255, 127, 9]);
  const view = backing.subarray(2, 6); // samples: 1, 32767 (LE)
  const buffer = pcmBytesToArrayBuffer(view);
  assert.equal(buffer.byteLength, 4);
  backing[2] = 42; // mutating source must not change the copy
  assert.deepEqual([...arrayBufferToPcmBytes(buffer)], [1, 0, 255, 127]);
  const samples = decodePcm16(buffer);
  assert.equal(samples.length, 2);
  assert.ok(Math.abs(samples[1] - 32767 / 32768) < 1e-9);
});

test('rms level: silence 0, full-scale near 1', () => {
  assert.equal(pcmRmsLevel(bytes(3200, 0)), 0);
  const loud = new Int16Array(1600).fill(32767);
  const level = pcmRmsLevel(loud.buffer as ArrayBuffer);
  assert.ok(level > 0.99 && level <= 1);
});

// --- Fake native module (test double) --------------------------------

class FakeNativeModule implements NativeVoiceAudioModule {
  available = true;
  granted = false;
  canAskAgain = true;
  calls: string[] = [];
  listeners = new Map<string, ((event: never) => void)[]>();
  startShouldFail = false;

  isAvailable = () => this.available;
  getPermissionsAsync = async () => {
    this.calls.push('getPermissions');
    return {
      status: this.granted ? ('granted' as const) : ('undetermined' as const),
      granted: this.granted,
      canAskAgain: this.canAskAgain,
      expires: 'never',
    };
  };
  requestPermissionsAsync = async () => {
    this.calls.push('requestPermissions');
    return {
      status: this.granted ? ('granted' as const) : ('denied' as const),
      granted: this.granted,
      canAskAgain: this.canAskAgain,
      expires: 'never',
    };
  };
  startAsync = async () => {
    this.calls.push('start');
    if (this.startShouldFail) {
      const e = new Error('mic busy') as Error & { code: string };
      e.code = 'input_unavailable';
      throw e;
    }
    return {
      inputSampleRateHz: 16000,
      outputSampleRateHz: 24000,
      echoCancelerAvailable: true,
      noiseSuppressorAvailable: false,
      automaticGainControlAvailable: true,
      route: 'speaker' as const,
    };
  };
  stopAsync = async () => { this.calls.push('stop'); };
  setMuted = (muted: boolean) => { this.calls.push(`setMuted:${muted}`); };
  enqueuePlayback = (pcm: Uint8Array) => {
    this.calls.push(`enqueue:${pcm.byteLength}`);
  };
  flushPlayback = () => { this.calls.push('flush'); };

  private add = (name: string) => (listener: (event: never) => void) => {
    const list = this.listeners.get(name) ?? [];
    list.push(listener);
    this.listeners.set(name, list);
    return {
      remove: () => {
        this.listeners.set(name, list.filter((l) => l !== listener));
      },
    };
  };
  addMicChunkListener = this.add('onMicChunk');
  addLevelListener = this.add('onLevel');
  addInterruptionListener = this.add('onInterruption');
  addPlaybackOverflowListener = this.add('onPlaybackOverflow');
  addErrorListener = this.add('onError');

  emit(name: string, event: unknown): void {
    (this.listeners.get(name) ?? []).forEach((l) =>
      (l as (e: unknown) => void)(event),
    );
  }
}

test('native engine: denied permission rejects before any start', async () => {
  const fake = new FakeNativeModule();
  fake.granted = false;
  const engine = new NativeVoiceAudioEngine(fake);
  await assert.rejects(engine.acquire(), (e: unknown) => {
    assert.ok(e instanceof VoiceAudioError);
    assert.equal(e.code, 'mic-denied');
    return true;
  });
  assert.deepEqual(fake.calls, ['getPermissions', 'requestPermissions']);
});

test('native engine: unavailable module is honestly unsupported', async () => {
  const fake = new FakeNativeModule();
  fake.available = false;
  const engine = new NativeVoiceAudioEngine(fake);
  await assert.rejects(engine.acquire(), (e: unknown) => {
    assert.ok(e instanceof VoiceAudioError);
    assert.equal(e.code, 'unsupported');
    return true;
  });
});

test('native engine: capture, mute drops frames, flush, dispose idempotent', async () => {
  const fake = new FakeNativeModule();
  fake.granted = true;
  const engine = new NativeVoiceAudioEngine(fake);
  await engine.acquire();

  const received: ArrayBuffer[] = [];
  engine.startCapture((pcm) => received.push(pcm));
  await new Promise((r) => setTimeout(r, 0)); // let startAsync resolve
  assert.equal(engine.startResult?.echoCancelerAvailable, true);
  assert.equal(engine.startResult?.noiseSuppressorAvailable, false);

  fake.emit('onMicChunk', { data: new Uint8Array(1280).fill(5), level: 0.5 });
  assert.equal(received.length, 1);
  assert.equal(received[0].byteLength, 1280);

  engine.setMuted(true);
  fake.emit('onMicChunk', { data: new Uint8Array(1280), level: 0.5 });
  assert.equal(received.length, 1, 'muted chunk must not reach the client');
  engine.setMuted(false);

  engine.play(bytes(4800, 3));
  engine.flushPlayback();
  assert.ok(fake.calls.includes('enqueue:4800'));
  assert.ok(fake.calls.includes('flush'));
  assert.ok(fake.calls.includes('setMuted:true'));

  fake.emit('onPlaybackOverflow', { droppedMs: 120 });
  assert.equal(engine.overflowDroppedMs, 120);

  const interruptions: string[] = [];
  engine.onInterruption = (reason) => interruptions.push(reason);
  fake.emit('onInterruption', { reason: 'focus_loss' });
  assert.deepEqual(interruptions, ['focus_loss']);

  engine.dispose();
  engine.dispose(); // idempotent
  assert.equal(fake.calls.filter((c) => c === 'stop').length, 1);
  fake.emit('onMicChunk', { data: new Uint8Array(1280), level: 0.5 });
  assert.equal(received.length, 1, 'no frames after dispose');
});

test('native engine: start failure surfaces as interruption + lastError', async () => {
  const fake = new FakeNativeModule();
  fake.granted = true;
  fake.startShouldFail = true;
  const engine = new NativeVoiceAudioEngine(fake);
  await engine.acquire();
  const interruptions: string[] = [];
  engine.onInterruption = (reason) => interruptions.push(reason);
  engine.startCapture(() => undefined);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(engine.lastError?.code, 'input_unavailable');
  assert.deepEqual(interruptions, ['focus_loss']);
  engine.dispose();
});

// --- Web engine dispose races (audit: no live mic track left) -------

class FakeTrack { stopped = false; enabled = true; stop() { this.stopped = true; } }
class FakeStream {
  tracks = [new FakeTrack()];
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks; }
}
class FakeAudioContext {
  static nextState = 'running';
  state = FakeAudioContext.nextState;
  sampleRate = 48000;
  currentTime = 0;
  destination = {};
  async resume() { /* stays in nextState */ }
  async close() { this.state = 'closed'; }
}

function installWebFakes(getUserMedia: () => Promise<FakeStream>) {
  const g = globalThis as Record<string, unknown>;
  const prevNav = g.navigator;
  const prevCtx = g.AudioContext;
  Object.defineProperty(g, 'navigator', {
    value: { mediaDevices: { getUserMedia } }, configurable: true,
  });
  g.AudioContext = FakeAudioContext;
  return () => {
    Object.defineProperty(g, 'navigator', { value: prevNav, configurable: true });
    g.AudioContext = prevCtx;
  };
}

test('web engine: dispose during getUserMedia stops the late stream tracks', async () => {
  const stream = new FakeStream();
  let resolveMic: (s: FakeStream) => void = () => undefined;
  const restore = installWebFakes(
    () => new Promise<FakeStream>((r) => { resolveMic = r; }),
  );
  try {
    const engine = new WebVoiceAudioEngine();
    const acquiring = engine.acquire();
    engine.dispose(); // user backed out while permission prompt open
    resolveMic(stream);
    await assert.rejects(acquiring, (e: unknown) => {
      assert.ok(e instanceof VoiceAudioError);
      assert.equal(e.code, 'cancelled');
      return true;
    });
    assert.equal(stream.tracks[0].stopped, true, 'mic track must not stay live');
  } finally { restore(); }
});

test('web engine: suspended AudioContext fails honestly and releases mic', async () => {
  FakeAudioContext.nextState = 'suspended';
  const stream = new FakeStream();
  const restore = installWebFakes(async () => stream);
  try {
    const engine = new WebVoiceAudioEngine();
    await assert.rejects(engine.acquire(), (e: unknown) => {
      assert.ok(e instanceof VoiceAudioError);
      assert.equal(e.code, 'mic-unavailable');
      assert.match(e.message, /audio blocked/);
      assert.match(e.message, /no minutes were used/);
      return true;
    });
    assert.equal(stream.tracks[0].stopped, true);
  } finally {
    FakeAudioContext.nextState = 'running';
    restore();
  }
});

test('native engine: dispose during permission request cancels acquire', async () => {
  const fake = new FakeNativeModule();
  fake.granted = true;
  let resolvePerm: () => void = () => undefined;
  const original = fake.getPermissionsAsync;
  fake.getPermissionsAsync = () => new Promise((r) => {
    resolvePerm = () => { void original().then(r); };
  });
  const engine = new NativeVoiceAudioEngine(fake);
  const acquiring = engine.acquire();
  engine.dispose();
  resolvePerm();
  await assert.rejects(acquiring, (e: unknown) => {
    assert.ok(e instanceof VoiceAudioError);
    assert.equal(e.code, 'cancelled');
    return true;
  });
});
