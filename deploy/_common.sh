# Bersama untuk skrip deploy LERIVO. Di-source, bukan dieksekusi langsung.
# Aturan: tidak pernah mencetak nilai secret / DATABASE_URL ke output.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"
ENV_FILE="${LERIVO_ENV_FILE:-$DEPLOY_DIR/.env}"
STATE_DIR="$DEPLOY_DIR/.state"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# Muat deploy/.env bila ada (tanpa mencetak isinya). Variabel yang sudah
# ada di environment pemanggil menang atas file.
load_env() {
  [ -f "$ENV_FILE" ] || return 0
  local line key val
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"          # toleransi CRLF
    line="${line#export }"
    case "$line" in ''|'#'*) continue ;; esac
    key="${line%%=*}"; val="${line#*=}"
    case "$key" in *[!A-Za-z0-9_]*|'') continue ;; esac
    # Samakan dengan parser dotenv compose: kutip pembungkus dibuang.
    case "$val" in
      \"*\") val="${val:1:-1}" ;;
      \'*\') val="${val:1:-1}" ;;
    esac
    if [ -z "${!key:-}" ]; then export "$key=$val"; fi
  done < "$ENV_FILE"
}

require_var() {
  local name="$1" val="${!1:-}"
  [ -n "$val" ] || die "$name kosong (isi di $ENV_FILE)"
  case "$val" in *CHANGE_ME*|*dev-only*) die "$name masih placeholder/dev — ganti nilai produksi" ;; esac
}

compose() {
  docker compose --env-file "$ENV_FILE" -f "$DEPLOY_DIR/docker-compose.yml" "$@"
}

require_docker() {
  command -v docker >/dev/null 2>&1 || die "docker tidak ditemukan di PATH"
  docker compose version >/dev/null 2>&1 || die "docker compose plugin tidak tersedia"
  [ -f "$ENV_FILE" ] || die "$ENV_FILE belum ada (cp deploy/.env.example deploy/.env)"
}

healthcheck() {
  local port="${HTTP_PORT:-8080}" tries="${1:-30}" i
  command -v curl >/dev/null 2>&1 || die "curl tidak ditemukan untuk healthcheck"
  for i in $(seq 1 "$tries"); do
    if curl -fsS -o /dev/null "http://127.0.0.1:${port}/healthz" \
       && curl -fsS -o /dev/null "http://127.0.0.1:${port}/v1/health"; then
      log "healthcheck ok (web /healthz + api /v1/health, port $port)"
      return 0
    fi
    sleep 2
  done
  die "healthcheck gagal setelah $tries percobaan (port $port); lihat: docker compose -f deploy/docker-compose.yml logs"
}

# Parse postgres://user:pass@host:port/db?sslmode=... menjadi env libpq
# (PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE/PGSSLMODE) agar kredensial
# tidak pernah muncul di argv (terlihat di ps) atau output. PGDATABASE
# sendiri tidak menerima URI, jadi parsing ini wajib.
# Decode %XX saja: '+' di userinfo URL adalah plus literal (bukan spasi
# seperti di query), dan backslash literal tidak boleh ditafsir escape.
url_decode() {
  local s="$1" out="" i c hex byte
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    if [ "$c" = "%" ] && [ $((i + 2)) -lt "${#s}" ]; then
      hex="${s:i+1:2}"
      case "$hex" in
        *[!0-9A-Fa-f]*) out+="$c" ;;
        *) printf -v byte "\\x$hex"; out+="$byte"; i=$((i + 2)) ;;
      esac
    else
      out+="$c"
    fi
  done
  printf '%s' "$out"
}
set_pg_env_from_url() {
  local url="$1" rest auth hostport dbpart query
  case "$url" in postgres://*|postgresql://*) ;; *) die "DATABASE_URL harus postgres:// atau postgresql://" ;; esac
  rest="${url#*://}"
  query=""; case "$rest" in *'?'*) query="${rest#*\?}"; rest="${rest%%\?*}" ;; esac
  dbpart=""; case "$rest" in */*) dbpart="${rest#*/}"; rest="${rest%%/*}" ;; esac
  auth=""; hostport="$rest"
  case "$rest" in *@*) auth="${rest%@*}"; hostport="${rest##*@}" ;; esac
  [ -n "$dbpart" ] || die "DATABASE_URL tidak memuat nama database"
  export PGDATABASE="$(url_decode "$dbpart")"
  if [ -n "$auth" ]; then
    export PGUSER="$(url_decode "${auth%%:*}")"
    case "$auth" in *:*) export PGPASSWORD="$(url_decode "${auth#*:}")" ;; esac
  fi
  case "$hostport" in
    \[*\]:*) export PGHOST="${hostport%%\]*}"; PGHOST="${PGHOST#[}"; export PGPORT="${hostport##*:}" ;;
    \[*\])   export PGHOST="${hostport#[}"; PGHOST="${PGHOST%]}" ;;
    *:*)     export PGHOST="${hostport%%:*}"; export PGPORT="${hostport##*:}" ;;
    *)       export PGHOST="$hostport" ;;
  esac
  case "$query" in *sslmode=*) local sm="${query##*sslmode=}"; export PGSSLMODE="${sm%%&*}" ;; esac
}
