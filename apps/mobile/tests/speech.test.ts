// Unit tests for pronunciation/TTS wiring: base64 PCM codec, TTS
// text splitting, local TTS cache (memory + persistent), response
// parsing, honest error mapping (consent/quota/rate-limit/503),
// finite recording accumulation, native staged playback respecting
// the 2 s queue, and playback-only never asking for the microphone.
// Run: npm run test:speech
// The fake native module is a TEST DOUBLE only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  base64ToPcm,
  normalizeTtsText,
  parsePronunciationResponse,
  parseTtsResponse,
  pcmToBase64,
  speechErrorInfo,
  splitTtsText,
  TtsAudioCache,
  ttsCacheKey,
} from '../src/data/speechCore';
import {
  FinitePcmAccumulator,
  FiniteSpeechRecorder,
  NativeVoiceAudioEngine,
  NativeVoiceAudioModule,
  PRONUNCIATION_MAX_BYTES,
  VoiceAudioEngine,
  WebVoiceAudioEngine,
} from '../src/data/voiceAudioEngine';
import { RepositoryError } from '../src/data/repository';
import { setCurrentLanguage } from '../src/i18n/strings';

test('base64 PCM round-trips odd lengths and rejects garbage', () => {
  for (const length of [0, 1, 2, 3, 4, 5, 3200, 960000]) {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) bytes[i] = (i * 37 + 11) % 256;
    const encoded = pcmToBase64(bytes);
    assert.deepEqual(base64ToPcm(encoded), bytes, `length ${length}`);
    if (length === 3200) {
      // Matches the platform encoder for the same bytes.
      assert.equal(encoded, Buffer.from(bytes).toString('base64'));
    }
  }
  assert.throws(() => base64ToPcm('not!base64'));
  assert.throws(() => base64ToPcm('abc')); // not multiple of 4
});

test('splitTtsText keeps chunks server-legal and lossless-ish', () => {
  assert.deepEqual(splitTtsText('  Hello   world. '), ['Hello world.']);
  assert.deepEqual(splitTtsText('   '), []);
  const sentence = 'The quick brown fox jumps over the lazy dog. ';
  const long = sentence.repeat(60).trim(); // ~2700 chars
  const chunks = splitTtsText(long);
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) assert.ok([...chunk].length <= 1000, `chunk ${chunk.length}`);
  assert.equal(normalizeTtsText(chunks.join(' ')), normalizeTtsText(long));
  // No spaces at all: hard cut still respects the bound.
  const solid = splitTtsText('a'.repeat(2500));
  assert.deepEqual(solid.map((c) => c.length), [1000, 1000, 500]);
});

test('TTS cache: memory hit, persistent hit, LRU eviction, collision guard', async () => {
  const storeData = new Map<string, string>();
  const store = {
    get: async (key: string) => storeData.get(key) ?? null,
    set: (key: string, value: string) => { storeData.set(key, value); },
  };
  const audio = { pcm: new Uint8Array([1, 0, 2, 0]), sampleRateHz: 24000, durationMs: 1 };
  const cache = new TtsAudioCache({ store, maxEntries: 2 });
  assert.equal(await cache.get('hello'), null);
  cache.put('  hello ', audio);
  assert.deepEqual((await cache.get('hello'))?.pcm, audio.pcm);
  // Persistent: a fresh cache (app restart) serves without network.
  const restarted = new TtsAudioCache({ store });
  assert.deepEqual((await restarted.get('hello'))?.pcm, audio.pcm);
  assert.ok(storeData.has(ttsCacheKey('hello')));
  // Collision/corruption guard: stored text mismatch = miss.
  storeData.set(ttsCacheKey('world'), JSON.stringify({
    text: 'something else', audioBase64: pcmToBase64(audio.pcm),
    sampleRateHz: 24000, durationMs: 1,
  }));
  assert.equal(await restarted.get('world'), null);
  storeData.set(ttsCacheKey('broken'), '{nope');
  assert.equal(await restarted.get('broken'), null);
  // LRU: third entry evicts the least recently used.
  cache.put('one', audio);
  await cache.get('hello'); // touch
  cache.put('two', audio);
  assert.equal(cache.size, 2);
});

test('parsePronunciationResponse validates scores and words', () => {
  const parsed = parsePronunciationResponse({
    referenceText: 'Hello world',
    result: {
      accuracyScore: 88.5, fluencyScore: 90, completenessScore: 100,
      prosodyScore: 77, pronScore: 89, recognizedText: 'hello world',
      words: [
        { word: 'hello', accuracyScore: 95, errorType: 'None' },
        { word: 'world', accuracyScore: 40, errorType: 'Mispronunciation' },
        { bogus: true },
      ],
    },
  });
  assert.equal(parsed.pronScore, 89);
  assert.equal(parsed.prosodyScore, 77);
  assert.equal(parsed.words.length, 2);
  assert.equal(parsed.words[1].errorType, 'Mispronunciation');
  assert.throws(() => parsePronunciationResponse({ referenceText: 'x', result: {} }));
  assert.throws(() => parsePronunciationResponse(null));
});

test('parseTtsResponse decodes audio and rejects empty payloads', () => {
  const pcm = new Uint8Array(4800); // 100 ms at 24 kHz
  const parsed = parseTtsResponse({
    audioBase64: pcmToBase64(pcm),
    audio: { sampleRateHz: 24000, encoding: 'pcm_s16le', channels: 1, durationMs: 100 },
  });
  assert.equal(parsed.pcm.byteLength, 4800);
  assert.equal(parsed.durationMs, 100);
  assert.throws(() => parseTtsResponse({ audioBase64: '' }));
  assert.throws(() => parseTtsResponse({ audioBase64: '%%%' }));
});

test('speechErrorInfo maps consent, quota, rate limit, 503 honestly', () => {
  try {
    setCurrentLanguage('en');
    const consent = speechErrorInfo(new RepositoryError('CONSENT_REQUIRED', 'x', {
      status: 403,
      details: { kind: 'recording', policyVersion: 'recording-v1', policyText: 'policy' },
    }), 'pronunciation');
    assert.equal(consent.kind, 'consent');
    assert.equal(consent.consent?.kind, 'recording');
    assert.equal(consent.consent?.policyVersion, 'recording-v1');

    const quota = speechErrorInfo(new RepositoryError('QUOTA_EXHAUSTED', 'x', {
      status: 403,
      details: { feature: 'tts_material', limit: 30, used: 30, resetDate: '2026-12-27' },
    }), 'tts');
    assert.equal(quota.kind, 'quota');
    assert.match(quota.message, /30 of 30/);
    assert.match(quota.message, /2026-12-27/);
    assert.match(quota.message, /free/); // cached replay stays free

    const limited = speechErrorInfo(new RepositoryError('RATE_LIMITED', 'x', {
      status: 429, details: { retryAfterSeconds: 60 },
    }), 'tts');
    assert.equal(limited.kind, 'rate-limited');
    assert.match(limited.message, /60 seconds/);

    const unavailable = speechErrorInfo(new RepositoryError('SERVICE_UNAVAILABLE', 'x', {
      status: 503,
    }), 'pronunciation');
    assert.equal(unavailable.kind, 'unavailable');
    assert.match(unavailable.message, /not configured yet/);
    assert.match(unavailable.message, /not scored/);

    setCurrentLanguage('id');
    const idUnavailable = speechErrorInfo(new RepositoryError('SERVICE_UNAVAILABLE', 'x', {
      status: 503,
    }), 'tts');
    assert.match(idUnavailable.message, /belum dikonfigurasi/);
    const idQuota = speechErrorInfo(new RepositoryError('QUOTA_EXHAUSTED', 'x', {
      status: 403,
      details: { feature: 'pronunciation_assessment', limit: 20, used: 20, resetDate: '2026-12-27' },
    }), 'pronunciation');
    assert.match(idQuota.message, /Kuota penilaian pelafalan/);
  } finally {
    setCurrentLanguage('en');
  }
});

test('FinitePcmAccumulator caps at 30 s and flags truncation', () => {
  const acc = new FinitePcmAccumulator(32000); // 1 s cap for the test
  assert.equal(acc.push(new ArrayBuffer(16000)), false);
  assert.equal(acc.durationMs, 500);
  assert.equal(acc.longEnough, true);
  assert.equal(acc.push(new ArrayBuffer(20000)), true); // crosses cap
  assert.equal(acc.byteLength, 32000);
  assert.equal(acc.truncated, true);
  assert.equal(acc.toBytes().byteLength, 32000);
  const tiny = new FinitePcmAccumulator();
  tiny.push(new ArrayBuffer(1600)); // 50 ms < server minimum
  assert.equal(tiny.longEnough, false);
  assert.equal(PRONUNCIATION_MAX_BYTES, 960000);
});

function fakeNative(overrides?: Partial<NativeVoiceAudioModule>) {
  const calls: string[] = [];
  const enqueued: number[] = [];
  const mod: NativeVoiceAudioModule = {
    isAvailable: () => true,
    getPermissionsAsync: async () => {
      calls.push('getPermissions');
      return { status: 'denied', granted: false, canAskAgain: true, expires: 'never' };
    },
    requestPermissionsAsync: async () => {
      calls.push('requestPermissions');
      return { status: 'denied', granted: false, canAskAgain: true, expires: 'never' };
    },
    startAsync: async () => {
      calls.push('start');
      return {
        inputSampleRateHz: 16000, outputSampleRateHz: 24000,
        echoCancelerAvailable: false, noiseSuppressorAvailable: false,
        automaticGainControlAvailable: false, route: 'speaker' as const,
      };
    },
    stopAsync: async () => { calls.push('stop'); },
    startPlaybackOnlyAsync: async () => { calls.push('startPlaybackOnly'); },
    stopPlaybackOnlyAsync: async () => { calls.push('stopPlaybackOnly'); },
    setMuted: () => undefined,
    enqueuePlayback: (pcm) => { enqueued.push(pcm.byteLength); },
    flushPlayback: () => { calls.push('flush'); },
    addMicChunkListener: () => ({ remove: () => undefined }),
    addLevelListener: () => ({ remove: () => undefined }),
    addInterruptionListener: () => ({ remove: () => undefined }),
    addPlaybackOverflowListener: () => ({ remove: () => undefined }),
    addErrorListener: () => ({ remove: () => undefined }),
    ...overrides,
  };
  return { mod, calls, enqueued };
}

test('native playback-only never checks or requests mic permission', async () => {
  const { mod, calls } = fakeNative();
  const engine = new NativeVoiceAudioEngine(mod);
  await engine.acquirePlaybackOnly();
  assert.deepEqual(calls, ['startPlaybackOnly']);
  engine.dispose();
  assert.ok(calls.includes('stopPlaybackOnly'));
  assert.ok(!calls.includes('getPermissions'));
  assert.ok(!calls.includes('requestPermissions'));
});

test('native playback-only on an old build fails honestly, no mic fallback', async () => {
  const { mod, calls } = fakeNative({
    startPlaybackOnlyAsync: undefined,
    stopPlaybackOnlyAsync: undefined,
  });
  const engine = new NativeVoiceAudioEngine(mod);
  await assert.rejects(engine.acquirePlaybackOnly(), /cannot play audio without the microphone/);
  assert.deepEqual(calls, []);
});

test('playStaged feeds the 2 s native queue gradually', async () => {
  const { mod, enqueued } = fakeNative();
  const engine = new NativeVoiceAudioEngine(mod);
  await engine.acquirePlaybackOnly();
  // 5 s of PCM24k = 240000 bytes; fake scheduler runs timers manually.
  const timers: { fn: () => void; ms: number }[] = [];
  const schedule = (fn: () => void, ms: number) => { timers.push({ fn, ms }); };
  let settled: boolean | null = null;
  const done = engine.playStaged(new Uint8Array(240000), schedule)
    .then((v) => { settled = v; });
  // Initially at most ~1.5 s queued ahead (3 x 0.5 s chunks), never
  // the whole 5 s that would overflow the 2 s native queue.
  assert.deepEqual(enqueued, [24000, 24000, 24000]);
  let guard = 0;
  while (settled === null && guard < 50) {
    guard += 1;
    const timer = timers.shift();
    assert.ok(timer, 'expected a scheduled drain step');
    timer.fn();
    await Promise.resolve();
    const queued = enqueued.reduce((a, b) => a + b, 0);
    assert.ok(queued <= 240000);
  }
  await done;
  assert.equal(settled, true);
  assert.equal(enqueued.reduce((a, b) => a + b, 0), 240000);
  engine.dispose();
});

test('playStaged stops feeding after flush', async () => {
  const { mod, enqueued } = fakeNative();
  const engine = new NativeVoiceAudioEngine(mod);
  await engine.acquirePlaybackOnly();
  const timers: { fn: () => void; ms: number }[] = [];
  const done = engine.playStaged(
    new Uint8Array(240000),
    (fn, ms) => { timers.push({ fn, ms }); },
  );
  const before = enqueued.length;
  engine.flushPlayback();
  timers.shift()?.fn();
  assert.equal(await done, false);
  assert.equal(enqueued.length, before);
  engine.dispose();
});

test('web playback-only opens AudioContext without getUserMedia', async () => {
  const g = globalThis as Record<string, unknown>;
  const previousNav = g.navigator;
  const previousCtx = g.AudioContext;
  let micAsked = false;
  class FakeAudioContext {
    state = 'running';
    sampleRate = 48000;
    currentTime = 0;
    destination = {};
    async resume() { /* running */ }
    async close() { this.state = 'closed'; }
    createBuffer(_channels: number, length: number) {
      return { duration: length / 24000, getChannelData: () => new Float32Array(length) };
    }
    createBufferSource() {
      return { buffer: null, connect: () => undefined, start: () => undefined, stop: () => undefined, onended: null };
    }
  }
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => { micAsked = true; throw new Error('should not be called'); },
      },
    },
  });
  Object.defineProperty(g, 'AudioContext', { configurable: true, value: FakeAudioContext });
  try {
    const engine = new WebVoiceAudioEngine();
    await engine.acquirePlaybackOnly();
    assert.equal(micAsked, false);
    engine.play(new ArrayBuffer(4800));
    engine.dispose();
  } finally {
    Object.defineProperty(g, 'navigator', { configurable: true, value: previousNav });
    Object.defineProperty(g, 'AudioContext', { configurable: true, value: previousCtx });
  }
});

test('FiniteSpeechRecorder accumulates, caps and releases the engine', async () => {
  let disposed = false;
  let emit: ((pcm: ArrayBuffer) => void) | null = null;
  const engine: VoiceAudioEngine = {
    acquire: async () => undefined,
    startCapture: (onPcm) => { emit = onPcm; },
    stopCapture: () => undefined,
    setMuted: () => undefined,
    play: () => undefined,
    flushPlayback: () => undefined,
    dispose: () => { disposed = true; },
  };
  const recorder = new FiniteSpeechRecorder(engine);
  let capped: number | null = null;
  recorder.onCapReached = (rec) => { capped = rec.durationMs; };
  await recorder.start();
  assert.ok(emit);
  (emit as (pcm: ArrayBuffer) => void)(new ArrayBuffer(32000)); // 1 s
  const stopped = recorder.stop();
  assert.equal(stopped.durationMs, 1000);
  assert.equal(stopped.longEnough, true);
  assert.equal(stopped.truncated, false);
  assert.equal(disposed, true);
  assert.equal(capped, null);
});
