#!/usr/bin/env bash
# Backup PostgreSQL LERIVO (format custom pg_dump) + checksum + retensi.
#
# Dua mode:
#   1. DATABASE_URL ter-set  -> pg_dump dari host (butuh postgresql-client).
#      URL di-parse ke env libpq (PGHOST/PGPASSWORD/dll), tidak di argv/output.
#   2. Tanpa DATABASE_URL    -> pg_dump di dalam container postgres compose.
#
# Env: BACKUP_DIR (default deploy/backups), BACKUP_RETENTION_DAYS (14).
# Output: satu baris path file backup di stdout (untuk ditangkap skrip lain);
# log lain ke stderr.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"
umask 077   # file .partial pun tidak boleh terbaca user lain sejak awal
load_env

BACKUP_DIR="${BACKUP_DIR:-$DEPLOY_DIR/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
case "$RETENTION_DAYS" in *[!0-9]*|'') die "BACKUP_RETENTION_DAYS harus angka" ;; esac
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true

stamp="$(date -u +%Y%m%d-%H%M%S)"
out="$BACKUP_DIR/lerivo-$stamp.dump"
tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT

if [ -n "${DATABASE_URL:-}" ]; then
  command -v pg_dump >/dev/null 2>&1 || die "pg_dump tidak ditemukan (install postgresql-client) atau kosongkan DATABASE_URL untuk mode compose"
  log "backup via pg_dump host -> $out" >&2
  set_pg_env_from_url "$DATABASE_URL"
  pg_dump --format=custom --no-owner --no-privileges --file="$tmp"
  command -v pg_restore >/dev/null 2>&1 && pg_restore --list "$tmp" >/dev/null
else
  require_docker
  require_var POSTGRES_DB; require_var POSTGRES_USER
  log "backup via container postgres -> $out" >&2
  compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    --format=custom --no-owner --no-privileges > "$tmp"
  compose exec -T postgres pg_restore --list < "$tmp" >/dev/null
fi

[ -s "$tmp" ] || die "hasil backup kosong, dibatalkan"
mv "$tmp" "$out"
trap - EXIT
chmod 600 "$out"
if command -v sha256sum >/dev/null 2>&1; then
  (cd "$BACKUP_DIR" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
  chmod 600 "$out.sha256"
fi
log "backup ok: $out ($(du -h "$out" | cut -f1))" >&2

# Retensi: hanya file pola kita sendiri di BACKUP_DIR.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'lerivo-*.dump' -mtime +"$RETENTION_DAYS" -print -delete >&2 || true
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'lerivo-*.dump.sha256' -mtime +"$RETENTION_DAYS" -delete || true

printf '%s\n' "$out"
