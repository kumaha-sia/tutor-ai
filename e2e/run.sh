#!/usr/bin/env bash
# Suite e2e terpadu LERIVO — sekali jalan dari nol:
#   PG portable (/var/tmp) -> build api+adminctl+fakegemini ->
#   migrate+seed+impor kurikulum A1-C1+create admin ->
#   fake provider lokal (Midtrans/Expo/Gemini text) + fakegemini voice ->
#   expo export web statis + admin vite build -> gateway same-origin
#   (learner /, admin /admin/, /v1 proxy) -> Playwright -> teardown.
#
# Pakai:  bash e2e/run.sh [argumen playwright test...]
# Env opsional:
#   E2E_DATABASE_URL   pakai Postgres yang sudah jalan (CI service),
#                      lewati PG portable. DB harus kosong/boleh dikotori.
#   E2E_PG_BIN         folder bin Postgres portable (initdb/pg_ctl).
#   E2E_WORK           folder kerja (default mktemp di /var/tmp).
#   E2E_KEEP=1         jangan hapus folder kerja sesudah selesai.
#   E2E_REUSE_BUILD=1  pakai ulang hasil build FE di E2E_WORK bila ada
#                      (iterasi lokal; jangan dipakai di CI).
#   E2E_CHROMIUM_PATH  executable Chromium eksplisit untuk Playwright.
set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$E2E_DIR/.." && pwd)"
WORK="${E2E_WORK:-$(mktemp -d /var/tmp/lerivo-e2e.XXXXXX)}"
mkdir -p "$WORK/bin" "$WORK/logs"
echo "[e2e] work dir: $WORK"

PIDS=()
PG_STARTED=""
cleanup() {
  local code=$?
  for pid in "${PIDS[@]:-}"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  if [ -n "$PG_STARTED" ]; then
    if [ "$(id -u)" = "0" ]; then
      su -s /bin/sh nobody -c "'$PG_BIN/pg_ctl' -D '$WORK/pgdata' -m immediate stop" >/dev/null 2>&1 || true
    else
      "$PG_BIN/pg_ctl" -D "$WORK/pgdata" -m immediate stop >/dev/null 2>&1 || true
    fi
  fi
  if [ "${E2E_KEEP:-}" = "1" ] || [ "$code" -ne 0 ]; then
    echo "[e2e] artefak + log dipertahankan di $WORK (logs/)"
  else
    rm -rf "$WORK"
  fi
  exit "$code"
}
trap cleanup EXIT INT TERM

free_port() {
  node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close();});'
}
wait_url() { # url nama detik
  local url="$1" name="$2" tries="${3:-60}"
  for _ in $(seq 1 "$tries"); do
    if node -e 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' "$url" 2>/dev/null; then
      echo "[e2e] $name siap: $url"; return 0
    fi
    sleep 1
  done
  echo "[e2e] GAGAL menunggu $name di $url — log terakhir:" >&2
  tail -n 30 "$WORK"/logs/*.log >&2 2>/dev/null || true
  return 1
}

# --- toolchain ---
command -v node >/dev/null || { echo "[e2e] node tidak ditemukan" >&2; exit 1; }
GO="$(command -v go || true)"
[ -z "$GO" ] && [ -x "$HOME/workspace/tools/go/bin/go" ] && GO="$HOME/workspace/tools/go/bin/go"
[ -n "$GO" ] || { echo "[e2e] go tidak ditemukan (PATH / ~/workspace/tools/go)" >&2; exit 1; }
echo "[e2e] node $(node -v), $($GO version)"
# /var/tmp di VM adalah tmpfs kecil (2G) dan bisa penuh oleh sisa QA;
# temp build Go/Metro diarahkan ke disk home agar link tidak gagal
# "no space left". PG portable + hasil build tetap di $WORK (/var/tmp).
export GOTMPDIR="${GOTMPDIR:-$HOME/.cache/lerivo-e2e/gotmp}"
export TMPDIR="${TMPDIR:-$HOME/.cache/lerivo-e2e/tmp}"
mkdir -p "$GOTMPDIR" "$TMPDIR"

PG_PORT="$(free_port)"; API_PORT="$(free_port)"; WEB_PORT="$(free_port)"
FAKE_PORT="$(free_port)"; FAKE_GEMINI_PORT="$(free_port)"

# --- Postgres: portable lokal atau E2E_DATABASE_URL (CI) ---
if [ -n "${E2E_DATABASE_URL:-}" ]; then
  DATABASE_URL="$E2E_DATABASE_URL"
  echo "[e2e] memakai E2E_DATABASE_URL dari env (PG portable dilewati)"
else
  # Kandidat harus bisa dieksekusi user yang menjalankan Postgres:
  # sebagai root itu nobody, dan $HOME di VM tidak traversable oleh
  # nobody — ~/workspace/tools/postgres/bin ada tapi Permission
  # denied (bug ditemukan QA 77). Uji sebagai nobody, jangan hanya
  # test -x sebagai root.
  pg_usable() {
    [ -x "$1/initdb" ] && [ -x "$1/postgres" ] || return 1
    if [ "$(id -u)" = "0" ]; then
      su -s /bin/sh nobody -c "test -x '$1/initdb' && test -x '$1/postgres'" 2>/dev/null
    fi
  }
  PG_BIN="${E2E_PG_BIN:-}"
  if [ -z "$PG_BIN" ] && command -v initdb >/dev/null && pg_usable "$(dirname "$(command -v initdb)")"; then
    PG_BIN="$(dirname "$(command -v initdb)")"
  fi
  if [ -z "$PG_BIN" ]; then
    for cand in "$HOME/workspace/tools/postgres/bin" /usr/lib/postgresql/*/bin /var/tmp/lerivo-*/pg/bin; do
      pg_usable "$cand" && PG_BIN="$cand" && break
    done
  fi
  [ -n "$PG_BIN" ] && pg_usable "$PG_BIN" || {
    echo "[e2e] initdb yang bisa dijalankan tidak ditemukan. Set E2E_PG_BIN ke bin Postgres portable atau E2E_DATABASE_URL ke Postgres yang jalan." >&2
    exit 1
  }
  echo "[e2e] PG portable: $PG_BIN ($("$PG_BIN/postgres" --version))"
  mkdir -p "$WORK/sock"
  # Postgres menolak jalan sebagai root; di VM agent (root) jalankan
  # initdb/pg_ctl sebagai nobody. Di CI (user biasa) langsung saja.
  pg_run() {
    if [ "$(id -u)" = "0" ]; then
      su -s /bin/sh nobody -c "$1"
    else
      sh -c "$1"
    fi
  }
  if [ "$(id -u)" = "0" ]; then chown -R nobody:nogroup "$WORK"; chmod 755 "$WORK"; fi
  pg_run "'$PG_BIN/initdb' -D '$WORK/pgdata' -U lerivo --auth=trust" >"$WORK/logs/initdb.log" 2>&1
  pg_run "'$PG_BIN/pg_ctl' -D '$WORK/pgdata' -l '$WORK/logs/pg.log' -o '-p $PG_PORT -h 127.0.0.1 -k $WORK/sock' start" >/dev/null
  PG_STARTED=1
  DATABASE_URL="postgres://lerivo@127.0.0.1:$PG_PORT/postgres?sslmode=disable"
fi

# --- build backend ---
echo "[e2e] build api + adminctl + fakegemini"
(cd "$ROOT/services/api" && "$GO" build -o "$WORK/bin/api" ./cmd/api \
  && "$GO" build -o "$WORK/bin/adminctl" ./cmd/adminctl \
  && "$GO" build -o "$WORK/bin/fakegemini" ./cmd/fakegemini)

# --- env API (kunci acak sekali pakai, bukan secret asli) ---
export APP_ENV=test ARGON_FAST=1
export ADDR="127.0.0.1:$API_PORT"
export DATABASE_URL
export CURRICULUM_DIR="$ROOT/content/curriculum"
export JWT_PRIVATE_KEY="$(head -c 32 /dev/urandom | base64)"
export ENCRYPTION_MASTER_KEY="$(head -c 32 /dev/urandom | base64)"
export WEBHOOK_SECRET="e2e-webhook-secret-0123456789abcdef"
export CORS_ALLOWED_ORIGINS="http://127.0.0.1:$WEB_PORT"
# Fake provider lokal lewat env base-url dev/test (production mengabaikannya).
export GEMINI_API_KEY="e2e-fake-gemini-key"
export GEMINI_TEXT_BASE_URL="http://127.0.0.1:$FAKE_PORT"
export GEMINI_LIVE_WS_URL="ws://127.0.0.1:$FAKE_GEMINI_PORT"
export MIDTRANS_BASE_URL="http://127.0.0.1:$FAKE_PORT"
export EXPO_PUSH_BASE_URL="http://127.0.0.1:$FAKE_PORT"
export ADMIN_EMAIL="admin@e2e.lerivo.test"
export ADMIN_PASSWORD="E2eAdminPass123!"
export E2E_MIDTRANS_SERVER_KEY="e2e-midtrans-server-key"
export E2E_MIDTRANS_SIGNATURE_SECRET="e2e-midtrans-signature-secret"

echo "[e2e] migrate + seed + impor kurikulum A1-C1 + create admin"
"$WORK/bin/api" migrate >"$WORK/logs/migrate.log" 2>&1
"$WORK/bin/api" seed >"$WORK/logs/seed.log" 2>&1
"$WORK/bin/api" curriculum import A1 A2 B1 B2 C1 >"$WORK/logs/curriculum.log" 2>&1
"$WORK/bin/adminctl" create-admin >"$WORK/logs/adminctl.log" 2>&1

# --- build frontend (hasil di $WORK, repo tidak dikotori) ---
ensure_deps() { # dir nama
  if [ ! -d "$1/node_modules" ]; then
    echo "[e2e] npm ci di $2 (node_modules belum ada)"
    (cd "$1" && npm ci --no-audit --no-fund >"$WORK/logs/npm-ci-$2.log" 2>&1)
  fi
}
if [ "${E2E_REUSE_BUILD:-}" = "1" ] && [ -f "$WORK/learner/index.html" ] && [ -f "$WORK/admin/index.html" ]; then
  echo "[e2e] E2E_REUSE_BUILD=1: pakai ulang build FE di $WORK"
else
  ensure_deps "$ROOT/apps/mobile" mobile
  ensure_deps "$ROOT/apps/admin" admin
  echo "[e2e] expo export web (EXPO_PUBLIC_API_URL=/v1 same-origin)"
  # --clear WAJIB: EXPO_PUBLIC_* di-inline saat transform Metro dan
  # cache key Metro tidak mencakup env var. Tanpa --clear, transform
  # config.ts dari build lain yang berbagi TMPDIR (mis. build deploy
  # InstaBox 27 Des 2026) dipakai ulang dan bundle learner membake
  # URL API asing — 8 tes UI learner gagal "server tidak dapat
  # dicapai" padahal API sehat (doc 79). Assertion di bawah menjaga
  # regresi ini gagal keras di build, bukan jadi timeout UI.
  (cd "$ROOT/apps/mobile" && CI=1 EXPO_PUBLIC_API_URL=/v1 \
    npx expo export --platform web --clear --output-dir "$WORK/learner" >"$WORK/logs/expo-export.log" 2>&1) \
    || { tail -n 40 "$WORK/logs/expo-export.log" >&2; exit 1; }
  echo "[e2e] admin vite build --base=/admin/"
  (cd "$ROOT/apps/admin" && npx vite build --base=/admin/ --outDir "$WORK/admin" --emptyOutDir \
    >"$WORK/logs/admin-build.log" 2>&1) \
    || { tail -n 40 "$WORK/logs/admin-build.log" >&2; exit 1; }
fi
# Assertion anti-cache-basi (juga untuk E2E_REUSE_BUILD): nilai
# EXPO_PUBLIC_API_URL yang ter-bake di bundle learner harus persis
# "/v1" (same-origin gateway e2e). Format ter-compile saat ini:
# normaliseBaseUrl(t){...}("/v1") — bila format berubah, assertion
# gagal keras dan harus diperbarui, bukan diam-diam lolos.
node -e '
  const fs = require("fs"), path = require("path");
  const dir = path.join(process.argv[1], "learner/_expo/static/js/web");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
  let baked = null;
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const m = src.match(/normaliseBaseUrl[\s\S]{0,400}?\}\("([^"]*)"\)/);
    if (m) { baked = m[1]; break; }
  }
  if (baked !== "/v1") {
    console.error(`[e2e] GAGAL: EXPO_PUBLIC_API_URL ter-bake di bundle learner = ${JSON.stringify(baked)}, harus "/v1". Kemungkinan cache Metro basi (build tanpa --clear / TMPDIR berbagi build lain).`);
    process.exit(1);
  }
  console.log("[e2e] bundle learner terverifikasi: EXPO_PUBLIC_API_URL=/v1");
' "$WORK"
ensure_deps "$E2E_DIR" e2e

# --- jalankan stack ---
echo "[e2e] start fake providers :$FAKE_PORT, fakegemini :$FAKE_GEMINI_PORT, api :$API_PORT, gateway :$WEB_PORT"
FAKE_PORT="$FAKE_PORT" node "$E2E_DIR/scripts/fake-providers.mjs" >"$WORK/logs/fake.log" 2>&1 &
PIDS+=($!)
APP_ENV=test "$WORK/bin/fakegemini" -addr "127.0.0.1:$FAKE_GEMINI_PORT" -mode normal >"$WORK/logs/fakegemini.log" 2>&1 &
PIDS+=($!)
"$WORK/bin/api" >"$WORK/logs/api.log" 2>&1 &
PIDS+=($!)
WEB_PORT="$WEB_PORT" API_PORT="$API_PORT" LEARNER_DIR="$WORK/learner" ADMIN_DIR="$WORK/admin" LANDING_DIR="$ROOT/apps/landing" \
  node "$E2E_DIR/scripts/gateway.mjs" >"$WORK/logs/gateway.log" 2>&1 &
PIDS+=($!)

wait_url "http://127.0.0.1:$FAKE_PORT/__health" "fake providers" 30
wait_url "http://127.0.0.1:$API_PORT/v1/health" "api" 60
wait_url "http://127.0.0.1:$WEB_PORT/healthz" "gateway" 30

echo "[e2e] konfigurasi payment gateway + provider lewat API admin"
E2E_API_URL="http://127.0.0.1:$API_PORT" node "$E2E_DIR/scripts/configure.mjs"

# --- Playwright ---
export E2E_BASE_URL="http://127.0.0.1:$WEB_PORT"
export E2E_FAKE_URL="http://127.0.0.1:$FAKE_PORT"
export E2E_ADMIN_EMAIL="$ADMIN_EMAIL"
export E2E_ADMIN_PASSWORD="$ADMIN_PASSWORD"
echo "[e2e] playwright test (base $E2E_BASE_URL)"
cd "$E2E_DIR"
set +e
npx playwright test "$@"
CODE=$?
set -e
echo "[e2e] playwright exit=$CODE"
exit "$CODE"
