#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export PATH
fail() { printf 'WLMS frontend deploy ERROR: %s\\n' "$1" >&2; exit 1; }
log() { printf '%s WLMS frontend deploy: %s\\n' "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$1" >&2; }
[[ "$(id -u)" -eq 0 ]] || fail "This helper must run as root."
[[ "$#" -eq 1 && "$1" =~ ^[a-f0-9]{40}$ ]] || fail "Usage: wlms-deploy-frontend <40-character-main-commit-sha>."
readonly sha="$1"
readonly archive="/tmp/wlms-web-$sha.tar"
readonly repo="/opt/wlms"
readonly compose_base="$repo/docker-compose.yml"
readonly compose_azure="$repo/compose.azure.yml"
readonly media_override="$repo/mediamtx.azure.yml"
readonly project="wlms"
[[ -s "$archive" && -f "$archive" ]] || fail "Expected uploaded frontend image archive is missing."
[[ -f "$compose_base" && -f "$compose_azure" && -f "$media_override" ]] || fail "Production Compose files are missing."
install -d -o root -g root -m 755 /run/lock
exec 9>/run/lock/wlms-deploy.lock
flock -n 9 || fail "Another WLMS deployment is running."
compose=(docker compose -p "$project" -f "$compose_base" -f "$compose_azure")
"${compose[@]}" config --quiet || fail "Production Compose configuration is invalid."
"${compose[@]}" ps --status running --services web | grep -Fxq web || fail "The current web service is not running."
docker load -i "$archive" >&2 || fail "Could not load the uploaded frontend image."
rm -f -- "$archive"
image="wlms-web:$sha"
docker image inspect "$image" >/dev/null 2>&1 || fail "Loaded image $image is missing."
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
previous_id="$("${compose[@]}" images -q web | head -n 1)"
[[ -n "$previous_id" ]] || fail "Could not identify the current web image for rollback."
rollback_image="wlms-web:rollback-$stamp"
docker image tag "$previous_id" "$rollback_image"
override="$(mktemp /run/wlms-web-image.XXXXXX.yml)"
trap 'rm -f "$override"' EXIT
printf 'services:\\n  web:\\n    image: %s\\n' "$image" > "$override"
compose_new=(docker compose -p "$project" -f "$compose_base" -f "$compose_azure" -f "$override")
log "Updating only the web service to $image; API, database, MediaMTX and Caddy are not recreated."
if ! "${compose_new[@]}" up -d --no-deps --no-build web >&2; then
  printf 'services:\\n  web:\\n    image: %s\\n' "$rollback_image" > "$override"
  "${compose[@]}" -f "$override" up -d --no-deps --no-build web >&2 || true
  fail "Frontend update failed; previous web image rollback was attempted."
fi
healthy=0
for attempt in $(seq 1 30); do
  if curl -fsS --max-time 5 http://127.0.0.1:18080/ >/dev/null &&
     curl -kfsS --max-time 8 --resolve wildlifemanagement.nicnepal.org:443:127.0.0.1 https://wildlifemanagement.nicnepal.org/ >/dev/null; then
    healthy=1
    break
  fi
  sleep 2
done
if [[ "$healthy" -ne 1 ]]; then
  log "New frontend failed health checks; restoring previous web image."
  printf 'services:\\n  web:\\n    image: %s\\n' "$rollback_image" > "$override"
  "${compose[@]}" -f "$override" up -d --no-deps --no-build web >&2 || fail "Health check failed and automatic frontend rollback also failed."
  fail "Frontend health check failed; previous web image was restored."
fi
log "Frontend-only deployment verified."
printf 'FRONTEND_DEPLOYED_SHA=%s\\n' "$sha"
