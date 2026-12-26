// Fake provider lokal untuk suite e2e — BUKAN provider sungguhan.
//
// Satu server HTTP meniru permukaan wire yang benar-benar dipanggil API
// Go lewat env base-url dev/test (diabaikan di production oleh platform):
//   MIDTRANS_BASE_URL   -> POST /snap/v1/transactions, POST /v2/:id/refund,
//                          GET /pay/:orderId (halaman checkout palsu)
//   EXPO_PUSH_BASE_URL  -> POST /--/api/v2/push/send,
//                          POST /--/api/v2/push/getReceipts
//   GEMINI_TEXT_BASE_URL-> POST /v1beta/models/:model:generateContent
// Voice Live memakai harness bawaan repo (cmd/fakegemini), bukan file ini.
//
// Setiap panggilan dicatat; tes membaca GET /__calls untuk membuktikan
// API benar-benar memanggil provider (bukan sekadar 200 dari cache).
// Port dari env FAKE_PORT. Bind hanya 127.0.0.1.
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_PORT || 0);
const calls = [];

function json(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(raw);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({ _raw: raw }); }
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const path = url.pathname;

  if (path === '/__calls' && req.method === 'GET') return json(res, 200, { calls });
  if (path === '/__reset' && req.method === 'POST') { calls.length = 0; return json(res, 200, { ok: true }); }
  if (path === '/__health') return json(res, 200, { ok: true });

  // Halaman checkout Midtrans palsu (target redirect_url Snap).
  if (path.startsWith('/pay/') && req.method === 'GET') {
    const orderId = decodeURIComponent(path.slice('/pay/'.length));
    calls.push({ provider: 'midtrans', op: 'pay-page', orderId });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><title>Fake Midtrans</title><h1>Fake Midtrans checkout</h1><p>Order: ${orderId}</p>`);
  }

  const body = req.method === 'POST' ? await readBody(req) : {};

  // --- Midtrans Snap ---
  if (path === '/snap/v1/transactions' && req.method === 'POST') {
    const orderId = body?.transaction_details?.order_id || 'unknown';
    const amount = body?.transaction_details?.gross_amount;
    calls.push({ provider: 'midtrans', op: 'snap-create', orderId, amount, auth: req.headers.authorization ? 'basic' : 'none' });
    return json(res, 201, {
      token: `e2e-snap-token-${orderId}`,
      redirect_url: `http://127.0.0.1:${port}/pay/${encodeURIComponent(orderId)}`,
    });
  }
  const refund = path.match(/^\/v2\/(.+)\/refund$/);
  if (refund && req.method === 'POST') {
    calls.push({ provider: 'midtrans', op: 'refund', orderId: decodeURIComponent(refund[1]), amount: body?.amount });
    return json(res, 200, { status_code: '200', status_message: 'Refund approved (fake)', refund_amount: String(body?.amount ?? '') });
  }

  // --- Expo Push ---
  if (path === '/--/api/v2/push/send' && req.method === 'POST') {
    const messages = Array.isArray(body) ? body : [body];
    calls.push({ provider: 'expo', op: 'push-send', count: messages.length, to: messages.map((m) => m?.to), title: messages[0]?.title });
    return json(res, 200, {
      data: messages.map((_, i) => ({ status: 'ok', id: `e2e-expo-ticket-${calls.length}-${i}` })),
    });
  }
  if (path === '/--/api/v2/push/getReceipts' && req.method === 'POST') {
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    calls.push({ provider: 'expo', op: 'push-receipts', ids });
    return json(res, 200, { data: Object.fromEntries(ids.map((id) => [id, { status: 'ok' }])) });
  }

  // --- Gemini text (generateContent) ---
  // API meminta JSON ketat; bentuknya dibedakan dari systemInstruction:
  // writing feedback {summary,strengths,suggestions}, tutor teks
  // {reply,correction,explanation}. Marker "E2E-FAKE" membuat tes bisa
  // membuktikan balasan berasal dari fake ini, bukan karangan klien.
  if (/^\/v1beta\/models\/.+:generateContent$/.test(path) && req.method === 'POST') {
    const system = body?.systemInstruction?.parts?.map((p) => p.text).join(' ') || '';
    const isWriting = system.includes('"summary"');
    calls.push({ provider: 'gemini-text', op: isWriting ? 'writing' : 'tutor', model: path.split('/')[3], hasKey: Boolean(req.headers['x-goog-api-key']) });
    const payload = isWriting
      ? { summary: 'E2E-FAKE writing summary: clear daily routine with good sequencing.', strengths: ['E2E-FAKE strength: clear order of events'], suggestions: ['E2E-FAKE suggestion: add time connectors like then and after that'] }
      : { reply: 'E2E-FAKE tutor reply: great sentence, let us keep practising.', correction: '', explanation: 'E2E-FAKE explanation: your sentence is already correct.' };
    return json(res, 200, {
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(payload) }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 24 },
    });
  }

  calls.push({ provider: 'unknown', op: `${req.method} ${path}` });
  return json(res, 404, { error: `fake provider: no route ${req.method} ${path}` });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`fake-providers listening on 127.0.0.1:${port}`);
});
