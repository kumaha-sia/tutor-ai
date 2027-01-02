// Gateway statis+proxy suite e2e: meniru topologi deploy/nginx.conf
// (learner di /, landing di /landing/, admin di /admin/, API same-origin /v1 -> api Go)
// tanpa butuh nginx/Docker di VM maupun CI. Admin produksi memang
// selalu same-origin (override ?api= hanya build dev), jadi proxy /v1
// di sini wajib agar build produksi admin yang diuji apa adanya.
// WebSocket voice (/v1/voice/sessions/:id/stream) diteruskan via upgrade.
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const port = Number(process.env.WEB_PORT || 18080);
const apiPort = Number(process.env.API_PORT || 18081);
const learnerDir = process.env.LEARNER_DIR;
const adminDir = process.env.ADMIN_DIR;
const landingDir = process.env.LANDING_DIR;
if (!learnerDir || !adminDir || !landingDir) {
  console.error('gateway: LEARNER_DIR, ADMIN_DIR, dan LANDING_DIR wajib');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};

async function serveFile(res, filePath) {
  const data = await readFile(filePath);
  res.writeHead(200, {
    'content-type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-cache',
  });
  res.end(data);
}

async function serveStatic(req, res, rootDir, urlPath) {
  // Cegah path traversal keluar root build.
  const rel = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  const candidate = join(rootDir, rel);
  try {
    const st = await stat(candidate);
    if (st.isFile()) return await serveFile(res, candidate);
    if (st.isDirectory()) return await serveFile(res, join(candidate, 'index.html'));
  } catch { /* jatuh ke SPA fallback */ }
  // SPA fallback (routing client-side learner + admin).
  return serveFile(res, join(rootDir, 'index.html'));
}

function proxyHttp(req, res) {
  const upstream = httpRequest(
    { host: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${apiPort}` } },
    (up) => { res.writeHead(up.statusCode, up.headers); up.pipe(res); },
  );
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: `gateway proxy: ${err.message}` }));
  });
  req.pipe(upstream);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const path = url.pathname;
  try {
    if (path === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok\n'); }
    if (path.startsWith('/v1/') || path === '/v1') return proxyHttp(req, res);
    if (path === '/admin') { res.writeHead(301, { location: '/admin/' }); return res.end(); }
    if (path.startsWith('/admin/')) return await serveStatic(req, res, adminDir, path.slice('/admin'.length));
    if (path === '/landing') { res.writeHead(301, { location: '/landing/' }); return res.end(); }
    if (path.startsWith('/landing/')) return await serveStatic(req, res, landingDir, path.slice('/landing'.length));
    return await serveStatic(req, res, learnerDir, path);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(`gateway error: ${err.message}`);
  }
});

// Teruskan upgrade WebSocket apa adanya ke API (voice stream).
server.on('upgrade', (req, socket, head) => {
  const upstream = netConnect(apiPort, '127.0.0.1', () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (const [k, v] of Object.entries(req.headers)) lines.push(`${k}: ${v}`);
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head?.length) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

server.listen(port, '127.0.0.1', () => {
  console.log(`gateway listening on 127.0.0.1:${port} (api 127.0.0.1:${apiPort})`);
});
