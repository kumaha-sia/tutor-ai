// Konfigurasi stack e2e lewat API admin sungguhan (bukan SQL langsung):
// payment gateway Midtrans diarahkan ke fake lokal (base-url env) dan
// provider expo_push diaktifkan agar alur checkout + push bisa diuji
// ujung-ke-ujung. Kunci di sini dummy khusus e2e, bukan secret asli;
// signature webhook di tes dihitung dengan secret yang sama.
const api = process.env.E2E_API_URL;
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
if (!api || !email || !password) {
  console.error('configure: E2E_API_URL, ADMIN_EMAIL, ADMIN_PASSWORD wajib');
  process.exit(1);
}

async function call(method, path, token, body) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* biarkan null */ }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`);
  return parsed;
}

const session = await call('POST', '/v1/auth/login', null, { email, password });
const token = session.accessToken || session.token;
if (!token) throw new Error(`login admin tidak memberi accessToken: ${JSON.stringify(session).slice(0, 300)}`);

await call('PUT', '/v1/admin/payment-gateway', token, {
  environment: 'sandbox',
  enabled: true,
  clientKey: 'e2e-midtrans-client-key',
  serverKey: process.env.E2E_MIDTRANS_SERVER_KEY || 'e2e-midtrans-server-key',
  signatureSecret: process.env.E2E_MIDTRANS_SIGNATURE_SECRET || 'e2e-midtrans-signature-secret',
});

// expo_push seed-nya disabled; aktifkan agar pengiriman push ke fake
// Expo benar-benar terjadi. gemini_text/gemini_live seed enabled +
// GEMINI_API_KEY env dev, ditegaskan lagi di sini agar eksplisit.
await call('PUT', '/v1/admin/providers/push_notifications/expo_push', token, { enabled: true });
await call('PUT', '/v1/admin/providers/text_generation/gemini_text', token, { enabled: true });

console.log('configure ok: payment gateway sandbox (fake) + expo_push + gemini_text enabled');
