#!/usr/bin/env bash
# Restore backup LERIVO ke database target.
#
# Drill aman (default yang dianjurkan): restore ke DB kosong TERPISAH.
#   Mode host:    RESTORE_TARGET_DATABASE_URL=postgres://.../lerivo_drill \
#                   deploy/restore.sh deploy/backups/lerivo-....dump
#   Mode compose: RESTORE_TARGET_DB=lerivo_drill \
#                   deploy/restore.sh deploy/backups/lerivo-....dump
#
# Pengaman:
# - Checksum .sha256 diverifikasi bila ada.
# - Target yang sudah berisi tabel DITOLAK, kecuali --force-clean
#   (pg_restore --clean --if-exists menimpa objek yang ada).
# - Restore menimpa DB produksi (nama = POSTGRES_DB / DATABASE_URL db)
#   butuh --force-clean DAN ALLOW_RESTORE_OVER_PROD=1.
# - URL/kredensial tidak pernah dicetak.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"
load_env

dump="${1:-}"; force_clean=0
[ -n "$dump" ] || die "pakai: restore.sh <file.dump> [--force-clean]"
case "${2:-}" in
  '') ;;
  --force-clean) force_clean=1 ;;
  *) die "argumen tidak dikenal: $2 (pakai: restore.sh <file.dump> [--force-clean])" ;;
esac
[ "$#" -le 2 ] || die "terlalu banyak argumen (pakai: restore.sh <file.dump> [--force-clean])"
[ -f "$dump" ] || die "file backup tidak ditemukan: $dump"

if [ -f "$dump.sha256" ]; then
  command -v sha256sum >/dev/null 2>&1 \
    || die "ada $dump.sha256 tapi sha256sum tidak ditemukan; install coreutils"
  (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256" >/dev/null) \
    || die "checksum backup tidak cocok: $dump"
  log "checksum ok"
else
  log "PERINGATAN: tidak ada $dump.sha256; integritas backup tidak terverifikasi"
fi

db_name_of_url() { # postgres://user:pass@host:port/dbname?x -> dbname
  local u="${1%%\?*}"; printf '%s' "${u##*/}"
}

if [ -n "${RESTORE_TARGET_DATABASE_URL:-}" ]; then
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore tidak ditemukan (install postgresql-client)"
  command -v psql >/dev/null 2>&1 || die "psql tidak ditemukan (install postgresql-client)"
  target_db="$(db_name_of_url "$RESTORE_TARGET_DATABASE_URL")"
  [ -n "$target_db" ] || die "RESTORE_TARGET_DATABASE_URL tidak memuat nama database"
  case "$target_db" in *[!A-Za-z0-9_]*|'') die "nama database target hanya boleh [A-Za-z0-9_]" ;; esac
  if [ -n "${DATABASE_URL:-}" ] && [ "$target_db" = "$(db_name_of_url "$DATABASE_URL")" ] \
     && [ "${ALLOW_RESTORE_OVER_PROD:-}" != "1" ]; then
    die "target sama dengan DATABASE_URL produksi; set ALLOW_RESTORE_OVER_PROD=1 + --force-clean bila memang disengaja"
  fi
  set_pg_env_from_url "$RESTORE_TARGET_DATABASE_URL"
  # Buat DB target bila belum ada (lewat database pemeliharaan 'postgres').
  exists="$(PGDATABASE=postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$target_db'")"
  if [ "$exists" != "1" ]; then
    log "membuat database target kosong: $target_db"
    PGDATABASE=postgres psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$target_db\"" >/dev/null
  fi
  tables="$(psql -tAc \
    "SELECT count(*) FROM pg_tables WHERE schemaname='public'")"
  if [ "$tables" != "0" ] && [ "$force_clean" != "1" ]; then
    die "target $target_db sudah berisi $tables tabel; pakai DB kosong terpisah atau --force-clean"
  fi
  log "restore -> database $target_db (force_clean=$force_clean)"
  if [ "$force_clean" = "1" ]; then
    pg_restore -d "$target_db" --no-owner --no-privileges \
      --clean --if-exists --exit-on-error "$dump"
  else
    pg_restore -d "$target_db" --no-owner --no-privileges \
      --exit-on-error "$dump"
  fi
  log "restore ok -> $target_db"
  exit 0
fi

# Mode compose: target nama DB di container postgres yang sama.
require_docker
require_var POSTGRES_USER; require_var POSTGRES_DB
target_db="${RESTORE_TARGET_DB:-}"
[ -n "$target_db" ] || die "set RESTORE_TARGET_DB (mode compose) atau RESTORE_TARGET_DATABASE_URL (mode host)"
case "$target_db" in *[!A-Za-z0-9_]*|'') die "RESTORE_TARGET_DB hanya boleh [A-Za-z0-9_]" ;; esac
if [ "$target_db" = "$POSTGRES_DB" ] && [ "${ALLOW_RESTORE_OVER_PROD:-}" != "1" ]; then
  die "target = POSTGRES_DB produksi; set ALLOW_RESTORE_OVER_PROD=1 + --force-clean bila memang disengaja"
fi
exists="$(compose exec -T postgres psql -U "$POSTGRES_USER" -d postgres -tAc \
  "SELECT 1 FROM pg_database WHERE datname='$target_db'")"
if [ "$exists" != "1" ]; then
  log "membuat database target kosong: $target_db"
  compose exec -T postgres createdb -U "$POSTGRES_USER" "$target_db"
fi
tables="$(compose exec -T postgres psql -U "$POSTGRES_USER" -d "$target_db" -tAc \
  "SELECT count(*) FROM pg_tables WHERE schemaname='public'")"
if [ "$tables" != "0" ] && [ "$force_clean" != "1" ]; then
  die "target $target_db sudah berisi $tables tabel; pakai DB kosong terpisah atau --force-clean"
fi
log "restore -> database $target_db (force_clean=$force_clean)"
if [ "$force_clean" = "1" ]; then
  compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$target_db" \
    --no-owner --no-privileges --clean --if-exists --exit-on-error < "$dump"
else
  compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$target_db" \
    --no-owner --no-privileges --exit-on-error < "$dump"
fi
log "restore ok -> $target_db"
