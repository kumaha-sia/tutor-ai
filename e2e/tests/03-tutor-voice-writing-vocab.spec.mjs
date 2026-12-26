// Tutor teks, voice, writing, vocabulary/SRS, pronunciation, TTS.
// Provider: Gemini text + Gemini Live diarahkan ke fake lokal
// (GEMINI_TEXT_BASE_URL / GEMINI_LIVE_WS_URL + cmd/fakegemini);
// Azure pronunciation + Cartesia TTS seed disabled tanpa key, jadi
// yang diuji adalah 503 jujur — bukan skor karangan.
import { test, expect } from '@playwright/test';
import { api, mustOk, learnerToken, fakeCalls, BASE } from '../helpers/api.mjs';
import { clickText, expectText, loginLearnerUI } from '../helpers/ui.mjs';

test('[API] consent ai_processing + recording dicatat', async () => {
  const token = await learnerToken();
  for (const kind of ['ai_processing', 'recording']) {
    mustOk(await api('POST', '/v1/me/consents', { token, body: { kind, granted: true } }), `consent ${kind}`);
  }
  const got = mustOk(await api('GET', '/v1/me/consents', { token }), 'GET consents');
  expect(JSON.stringify(got)).toContain('ai_processing');
});

test('[API] tutor teks: modes, scenarios, conversation, balasan fake Gemini', async () => {
  const token = await learnerToken();
  const modes = mustOk(await api('GET', '/v1/tutor/modes', { token }), 'GET tutor modes');
  expect((modes.items ?? modes).length).toBeGreaterThan(0);
  const scenarios = mustOk(await api('GET', '/v1/tutor/scenarios', { token }), 'GET tutor scenarios');
  const scenarioItems = scenarios.items ?? scenarios;
  expect(scenarioItems.length).toBeGreaterThan(0);
  const scenario = scenarioItems[0];

  const conv = mustOk(await api('POST', '/v1/conversations', {
    token, idem: true,
    body: { setup: { modeId: scenario.modeId, scenarioId: scenario.id } },
  }), 'create conversation');
  const convId = conv.id || conv.conversationId;
  expect(convId).toBeTruthy();

  const reply = mustOk(await api('POST', `/v1/conversations/${encodeURIComponent(convId)}/messages`, {
    token, idem: true, body: { text: 'Hello, I want to practise ordering coffee.' },
  }), 'send tutor message');
  expect(JSON.stringify(reply)).toContain('E2E-FAKE tutor reply');

  const calls = await fakeCalls();
  expect(calls.some((c) => c.provider === 'gemini-text' && c.op === 'tutor' && c.hasKey)).toBe(true);

  mustOk(await api('GET', `/v1/conversations/${encodeURIComponent(convId)}`, { token }), 'GET conversation');
  mustOk(await api('POST', `/v1/conversations/${encodeURIComponent(convId)}/end`, { token, idem: true, body: {} }), 'end conversation');
});

test('[API] writing feedback dari fake Gemini text', async () => {
  const token = await learnerToken();
  const res = await api('POST', '/v1/writing/feedback', {
    token, idem: true,
    body: {
      prompt: 'Write about your daily routine.',
      text: 'I wake up at six in the morning. Then I drink coffee and go to work by bus. In the evening I study English for thirty minutes before dinner.',
    },
  });
  const body = mustOk(res, 'writing feedback');
  expect(JSON.stringify(body)).toContain('E2E-FAKE');
  const calls = await fakeCalls();
  expect(calls.some((c) => c.provider === 'gemini-text' && c.op === 'writing')).toBe(true);
});

test('[API] voice: availability fake, sesi dibuat, stream WS tersambung lewat gateway', async () => {
  const token = await learnerToken();
  const avail = mustOk(await api('GET', '/v1/voice/availability', { token }), 'voice availability');
  expect(avail.available, JSON.stringify(avail)).toBe(true);

  const created = await api('POST', '/v1/voice/sessions', { token, idem: true, body: {} });
  const session = mustOk(created, 'create voice session');
  const sessionId = session.sessionId || session.id;
  expect(sessionId).toBeTruthy();
  expect(session.streamUrl).toBeTruthy();
  expect(session.streamToken).toBeTruthy();

  mustOk(await api('GET', `/v1/voice/sessions/${encodeURIComponent(sessionId)}`, { token }), 'GET voice session');

  // Sambungkan WebSocket sungguhan lewat gateway (upgrade proxy) ke
  // API -> fakegemini. Cukup buktikan open + tidak langsung ditolak;
  // protokol audio penuh diuji unit/integrasi Go (voice_test.go).
  const wsUrl = session.streamUrl.startsWith('ws')
    ? session.streamUrl
    : `${BASE.replace(/^http/, 'ws')}${session.streamUrl}`;
  const outcome = await new Promise((resolve) => {
    const ws = new WebSocket(wsUrl, ['lerivo-stream', session.streamToken]);
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve('timeout'); }, 10_000);
    ws.onopen = () => { clearTimeout(timer); setTimeout(() => { try { ws.close(); } catch {} resolve('open'); }, 1500); };
    ws.onerror = () => { clearTimeout(timer); resolve('error'); };
    ws.onclose = (ev) => { clearTimeout(timer); resolve(`closed:${ev.code}`); };
  });
  expect(outcome, `WS voice outcome=${outcome} url=${wsUrl}`).toBe('open');
});

test('[API] vocabulary: list, save, adaptive, review SRS', async () => {
  const token = await learnerToken();
  const vocab = mustOk(await api('GET', '/v1/vocabulary?limit=50', { token }), 'GET vocabulary');
  const items = vocab.items ?? vocab;
  expect(items.length).toBeGreaterThan(0);
  const word = items[0];
  mustOk(await api('GET', `/v1/vocabulary/${encodeURIComponent(word.id)}`, { token }), 'GET vocabulary detail');
  mustOk(await api('PUT', `/v1/me/saved-vocabulary/${encodeURIComponent(word.id)}`, { token, body: {} }), 'save vocabulary');

  const saved = mustOk(await api('GET', '/v1/me/saved-vocabulary', { token }), 'GET saved vocabulary');
  expect(JSON.stringify(saved)).toContain(word.id);

  const adaptive = mustOk(await api('GET', '/v1/me/adaptive?limit=50', { token }), 'GET adaptive');
  expect(adaptive).toBeTruthy();

  const review = await api('POST', `/v1/me/vocabulary-reviews/${encodeURIComponent(word.id)}`, {
    token, idem: true, body: { grade: 3 },
  });
  mustOk(review, 'vocabulary review grade 3');
});

test('[API] pronunciation: phrases ada, assess 503 jujur (Azure belum dikonfigurasi)', async () => {
  const token = await learnerToken();
  const phrases = mustOk(await api('GET', '/v1/pronunciation/phrases', { token }), 'GET pronunciation phrases');
  expect((phrases.items ?? phrases).length).toBeGreaterThan(0);

  const pcm = Buffer.alloc(32000); // 1 detik PCM s16le 16kHz mono (hening)
  const res = await api('POST', '/v1/pronunciation/assess', {
    token, idem: true,
    body: { referenceText: 'Hello, how are you today?', audioBase64: pcm.toString('base64') },
  });
  // Provider seed disabled tanpa key: wajib menolak jujur, bukan skor palsu.
  expect(res.status, res.text).toBe(503);
});

test('[API] TTS 503 jujur (Cartesia belum dikonfigurasi)', async () => {
  const token = await learnerToken();
  const res = await api('POST', '/v1/tts/synthesize', {
    token, idem: true, body: { text: 'Hello from LERIVO.' },
  });
  expect(res.status, res.text).toBe(503);
});

test('[UI] layar Tutor AI termuat dari navigasi', async ({ page }) => {
  await loginLearnerUI(page);
  await clickText(page, /Tutor|Speak|Bicara/i).catch(() => {});
  await expectText(page, /Tutor|Obrolan|Conversation|Suara|Voice/i, 20_000);
});
