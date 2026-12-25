#!/usr/bin/env bash
# Rollback LERIVO ke image tag deploy sebelumnya (tanpa rebuild).
#
# PENTING: rollback ini hanya mengganti image api+web. Migrasi database
# bersifat forward-only dan TIDAK di-rollback otomatis — skema baru umumnya
# kompatibel mundur untuk rilis sebelumnya; bila tidak, restore backup
# pra-deploy (deploy/restore.sh, lihat runbook) secara sadar dan manual.
#
# Pakai: deploy/rollback.sh [tag]   (default: .state/previous-tag)
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"
load_env
require_docker

target="${1:-$(cat "$STATE_DIR/previous-tag" 2>/dev/null || true)}"
[ -n "$target" ] || die "tidak ada tag rollback (argumen kosong dan .state/previous-tag tidak ada)"
for img in "lerivo-api:$target" "lerivo-web:$target"; do
  docker image inspect "$img" >/dev/null 2>&1 \
    || die "image $img tidak ada di mesin ini; rollback butuh image tag itu (build dari commit-nya dulu)"
done

current="$(cat "$STATE_DIR/current-tag" 2>/dev/null || true)"
log "rollback ${current:-?} -> $target (database tidak diubah)"
IMAGE_TAG="$target" compose up -d api web
healthcheck 30

# Samakan :latest (dipakai systemd/manual compose up) dengan hasil rollback.
docker tag "lerivo-api:$target" lerivo-api:latest
docker tag "lerivo-web:$target" lerivo-web:latest

mkdir -p "$STATE_DIR"
[ -n "$current" ] && printf '%s\n' "$current" > "$STATE_DIR/previous-tag"
printf '%s\n' "$target" > "$STATE_DIR/current-tag"
log "rollback ok tag=$target"
