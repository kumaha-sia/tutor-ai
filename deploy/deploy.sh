#!/usr/bin/env bash
# Deploy LERIVO reproduksibel: build image ber-tag git SHA -> backup
# pra-deploy (bila stack sudah jalan) -> postgres -> migrate -> seed
# (idempoten) -> up -> healthcheck. Tag sebelumnya dicatat untuk rollback.sh.
#
# Env: IMAGE_TAG (default git short SHA), SKIP_PRE_DEPLOY_BACKUP=1.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"
load_env
require_docker
for v in POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD JWT_PRIVATE_KEY \
         ENCRYPTION_MASTER_KEY WEBHOOK_SECRET; do require_var "$v"; done
# DATABASE_URL compose dirakit dari POSTGRES_* tanpa URL-encoding, dan
# parser dotenv compose menafsir '$' — password di luar charset aman ini
# akan diam-diam menghasilkan URL/kredensial yang salah. Pakai hex.
if ! [[ "$POSTGRES_PASSWORD" =~ ^[A-Za-z0-9._~!*+,=-]+$ ]]; then
  die "POSTGRES_PASSWORD mengandung karakter tidak aman untuk DATABASE_URL rakitan; generate ulang: openssl rand -hex 32"
fi
case "$POSTGRES_USER$POSTGRES_DB" in
  *[!A-Za-z0-9_]*|'') die "POSTGRES_USER/POSTGRES_DB hanya boleh [A-Za-z0-9_]" ;;
esac

# Dirty dihitung dari input build saja, TERMASUK file untracked yang
# ikut build context (audit 50 M-5: --untracked-files=no membuat tag
# mengaku persis commit padahal isinya tidak). File ter-ignore
# (screenshot QA, .test-out) tidak dihitung git status.
dirty_build_inputs() {
  git -C "$REPO_DIR" status --porcelain -- \
    apps/admin apps/mobile content deploy services/api .dockerignore 2>/dev/null
}
if [ -z "${IMAGE_TAG:-}" ]; then
  IMAGE_TAG="$(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo manual-$(date -u +%Y%m%d%H%M%S))"
  if [ -n "$(dirty_build_inputs)" ]; then
    IMAGE_TAG="$IMAGE_TAG-dirty"
    log "PERINGATAN: input build kotor/untracked; tag image $IMAGE_TAG tidak persis commit mana pun"
  fi
elif [ -n "$(dirty_build_inputs)" ]; then
  log "PERINGATAN: IMAGE_TAG manual '$IMAGE_TAG' dipakai padahal input build kotor/untracked; tag ini tidak membuktikan isi image = commit mana pun"
fi
export IMAGE_TAG
mkdir -p "$STATE_DIR"

log "deploy tag=$IMAGE_TAG"
compose build api web

# Backup pra-deploy hanya bila postgres stack ini sudah berjalan.
if [ "${SKIP_PRE_DEPLOY_BACKUP:-}" != "1" ] \
   && [ -n "$(compose ps -q postgres 2>/dev/null)" ]; then
  log "backup pra-deploy..."
  "$DEPLOY_DIR/backup.sh" >/dev/null
fi

compose up -d postgres
log "migrate..."
compose run --rm api migrate
log "seed (idempoten)..."
compose run --rm api seed
# Kurikulum nyata A1-C1 dari file di image (docs/bmad/44): impor
# idempoten + tervalidasi; file invalid menggagalkan deploy sebelum
# stack naik, bukan menerbitkan konten rusak. Impor A1 sekaligus
# mengarsipkan course starter dari katalog learner.
log "curriculum import (A1-C1, idempoten)..."
compose run --rm api curriculum import
compose up -d
healthcheck 30

# :latest = tag yang dipakai systemd/manual `compose up` tanpa IMAGE_TAG;
# tanpa ini unit systemd mencari image yang tidak pernah dibuat.
docker tag "lerivo-api:$IMAGE_TAG" lerivo-api:latest
docker tag "lerivo-web:$IMAGE_TAG" lerivo-web:latest

prev="$(cat "$STATE_DIR/current-tag" 2>/dev/null || true)"
if [ -n "$prev" ] && [ "$prev" != "$IMAGE_TAG" ]; then
  printf '%s\n' "$prev" > "$STATE_DIR/previous-tag"
fi
printf '%s\n' "$IMAGE_TAG" > "$STATE_DIR/current-tag"
log "deploy ok tag=$IMAGE_TAG (sebelumnya: ${prev:-tidak ada})"
log "learner http://127.0.0.1:${HTTP_PORT:-8080}/  admin http://127.0.0.1:${HTTP_PORT:-8080}/admin/"
