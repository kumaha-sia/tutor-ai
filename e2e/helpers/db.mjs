// Helper DB e2e: manipulasi PostgreSQL stack e2e yang sama dengan
// yang dipakai API (DATABASE_URL diekspor run.sh; di CI berasal dari
// E2E_DATABASE_URL service Postgres). Dipakai hanya untuk skenario
// yang tidak bisa dibuat lewat API dalam waktu tes: trial berakhir
// (ends_at digeser ke masa lalu) dan streak freeze (daily_activity
// kemarin kosong). Bukan jalur produk.
//
// Kenapa klien wire minimal, bukan psql/pg: VM tidak punya psql
// (PG portable hanya initdb/pg_ctl/postgres) dan menambah dependensi
// `pg` hanya untuk 3 UPDATE di tes tidak sepadan. Protokol sederhana
// (simple query) dengan auth trust/cleartext/MD5/SCRAM-SHA-256
// cukup dan memakai node:crypto + node:net saja. SQL yang dikirim
// selalu literal yang dibangun tes dari id/tanggal tervalidasi
// (lihat sqlLiteral), tidak pernah dari input pengguna.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import net from 'node:net';

export function sqlLiteral(value) {
  const s = String(value);
  if (!/^[A-Za-z0-9:._@+\- ]+$/.test(s)) {
    throw new Error(`sqlLiteral menolak nilai tak aman: ${s}`);
  }
  return `'${s.replace(/'/g, "''")}'`;
}

function md5hex(s) {
  return createHash('md5').update(s).digest('hex');
}

function frame(type, payload) {
  const buf = Buffer.alloc(5 + payload.length);
  buf[0] = type.charCodeAt(0);
  buf.writeInt32BE(payload.length + 4, 1);
  payload.copy(buf, 5);
  return buf;
}

function cstring(s) {
  return Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]);
}

/**
 * Jalankan satu simple-query, kembalikan baris sebagai array objek
 * (semua nilai teks/null, seperti psql). Lempar Error bila server
 * menjawab ErrorResponse.
 */
export async function dbQuery(sql) {
  const url = new URL(process.env.DATABASE_URL || process.env.E2E_DATABASE_URL || '');
  if (!url.hostname) throw new Error('DATABASE_URL tidak ada: jalankan lewat e2e/run.sh');
  const user = decodeURIComponent(url.username || 'postgres');
  const password = decodeURIComponent(url.password || '');
  const database = decodeURIComponent(url.pathname.replace(/^\//, '') || user);
  const host = url.hostname;
  const port = Number(url.port || 5432);

  return await new Promise((resolve, reject) => {
    const socket = net.connect(port, host);
    let buf = Buffer.alloc(0);
    let settled = false;
    let fields = null;
    const rows = [];
    // State SCRAM.
    let clientNonce = '';
    let clientFirstBare = '';
    let authStage = 'startup';

    const fail = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    const done = () => {
      if (settled) return;
      settled = true;
      socket.end(frame('X', Buffer.alloc(0)));
      resolve(rows);
    };
    socket.setTimeout(15_000, () => fail(new Error('dbQuery timeout')));
    socket.on('error', fail);

    socket.on('connect', () => {
      const params = Buffer.concat([
        cstring('user'), cstring(user),
        cstring('database'), cstring(database),
        Buffer.from([0]),
      ]);
      const startup = Buffer.alloc(8 + params.length);
      startup.writeInt32BE(startup.length, 0);
      startup.writeInt32BE(196608, 4); // protocol 3.0
      params.copy(startup, 8);
      socket.write(startup);
    });

    const sendQuery = () => {
      authStage = 'query';
      socket.write(frame('Q', cstring(sql)));
    };

    const handleAuth = (payload) => {
      const kind = payload.readInt32BE(0);
      if (kind === 0) return; // AuthenticationOk, tunggu ReadyForQuery
      if (kind === 3) { // cleartext
        socket.write(frame('p', cstring(password)));
        return;
      }
      if (kind === 5) { // MD5: md5(md5(password+user)+salt)
        const salt = payload.subarray(4, 8);
        const inner = md5hex(password + user);
        const outer = createHash('md5').update(Buffer.concat([Buffer.from(inner), salt])).digest('hex');
        socket.write(frame('p', cstring(`md5${outer}`)));
        return;
      }
      if (kind === 10) { // SASL: pilih SCRAM-SHA-256
        clientNonce = randomBytes(18).toString('base64');
        clientFirstBare = `n=,r=${clientNonce}`;
        const initial = Buffer.concat([
          cstring('SCRAM-SHA-256'),
          (() => { const b = Buffer.alloc(4); b.writeInt32BE(clientFirstBare.length + 3, 0); return b; })(),
          Buffer.from(`n,,${clientFirstBare}`),
        ]);
        authStage = 'scram-first';
        socket.write(frame('p', initial));
        return;
      }
      if (kind === 11) { // SASLContinue: server-first
        const serverFirst = payload.subarray(4).toString('utf8');
        const parts = Object.fromEntries(serverFirst.split(',').map((p) => [p[0], p.slice(2)]));
        const salt = Buffer.from(parts.s, 'base64');
        const iterations = Number(parts.i);
        const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
        const clientKey = createHmac('sha256', salted).update('Client Key').digest();
        const storedKey = createHash('sha256').update(clientKey).digest();
        const clientFinalNoProof = `c=biws,r=${parts.r}`;
        const authMessage = `${clientFirstBare},${serverFirst},${clientFinalNoProof}`;
        const signature = createHmac('sha256', storedKey).update(authMessage).digest();
        const proof = Buffer.from(clientKey.map((b, i) => b ^ signature[i]));
        authStage = 'scram-final';
        socket.write(frame('p', Buffer.from(`${clientFinalNoProof},p=${proof.toString('base64')}`)));
        return;
      }
      if (kind === 12) return; // SASLFinal, AuthenticationOk menyusul
      fail(new Error(`auth PostgreSQL tidak didukung: kind=${kind}`));
    };

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (buf.length < 5) return;
        const type = String.fromCharCode(buf[0]);
        const len = buf.readInt32BE(1);
        if (len < 4 || buf.length < 1 + len) return;
        const payload = buf.subarray(5, 1 + len);
        buf = buf.subarray(1 + len);
        try {
          if (type === 'R') handleAuth(payload);
          else if (type === 'T') { // RowDescription
            fields = [];
            let off = 2;
            const count = payload.readInt16BE(0);
            for (let i = 0; i < count; i++) {
              const end = payload.indexOf(0, off);
              fields.push(payload.subarray(off, end).toString('utf8'));
              off = end + 1 + 18;
            }
          } else if (type === 'D') { // DataRow
            const count = payload.readInt16BE(0);
            let off = 2;
            const row = {};
            for (let i = 0; i < count; i++) {
              const vlen = payload.readInt32BE(off); off += 4;
              row[fields?.[i] ?? `col${i}`] = vlen < 0 ? null : payload.subarray(off, off + vlen).toString('utf8');
              off += Math.max(vlen, 0);
            }
            rows.push(row);
          } else if (type === 'E') { // ErrorResponse
            let off = 0; const msgs = {};
            while (off < payload.length && payload[off] !== 0) {
              const code = String.fromCharCode(payload[off]);
              const end = payload.indexOf(0, off + 1);
              msgs[code] = payload.subarray(off + 1, end).toString('utf8');
              off = end + 1;
            }
            fail(new Error(`PostgreSQL ${msgs.C || ''}: ${msgs.M || 'error'} (SQL: ${sql.slice(0, 160)})`));
            return;
          } else if (type === 'Z') { // ReadyForQuery
            if (authStage === 'query') { done(); return; }
            sendQuery();
          }
          // S (ParameterStatus), K (BackendKeyData), N, C, 1/2: abaikan.
        } catch (err) {
          fail(err);
          return;
        }
      }
    });
  });
}
