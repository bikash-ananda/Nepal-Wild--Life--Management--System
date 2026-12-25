#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export PATH

fail() { printf 'WLMS deploy ERROR: %s\n' "$1" >&2; exit 1; }
log() { printf '%s WLMS deploy: %s\n' "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$1" >&2; }

[[ "$(id -u)" -eq 0 ]] || fail "This helper must run as root."
[[ "$#" -eq 1 && "$1" =~ ^[a-f0-9]{40}$ ]] || fail "Usage: wlms-deploy <40-character-main-commit-sha>."
readonly requested_sha="$1"
readonly repo_dir="/opt/wlms"
readonly compose_project="wlms"
readonly compose_base="$repo_dir/docker-compose.yml"
readonly compose_override="$repo_dir/compose.azure.yml"
readonly media_override="$repo_dir/mediamtx.azure.yml"
readonly backup_root="/var/backups/wlms/deploy"
readonly lock_file="/run/lock/wlms-deploy.lock"

[[ -d "$repo_dir/.git" ]] || fail "Expected Azure checkout /opt/wlms is missing."
repo_owner="$(stat -c '%U' "$repo_dir")"
repo_group="$(stat -c '%G' "$repo_dir")"
[[ "$repo_owner" != "root" ]] || fail "The /opt/wlms checkout must be owned by its non-root operator account."
id "$repo_owner" >/dev/null 2>&1 || fail "Checkout owner '$repo_owner' is not a local account."
[[ "$(stat -c '%U' "$repo_dir/.git")" == "$repo_owner" ]] || fail "Git metadata owner differs from checkout owner; run the one-time installer to repair .git ownership."
runuser -u "$repo_owner" -- test -w "$repo_dir/.git/index" || fail "Git index is not writable by checkout owner '$repo_owner'; run the one-time installer to repair .git ownership."

# The privileged helper remains root-owned, but every Git operation runs as
# the non-root owner of the fixed production checkout. This prevents root-owned
# index, refs, and objects from being created during normal deployments.
git_repo() {
  runuser -u "$repo_owner" -- env PATH="$PATH" git -c safe.directory="$repo_dir" -C "$repo_dir" "$@"
}

install -d -o root -g root -m 755 /run/lock
exec 9>"$lock_file"
flock -n 9 || fail "Another WLMS deployment is already running."

[[ -f "$compose_base" && -f "$compose_override" && -f "$media_override" ]] || fail "Expected Azure Compose files are missing; no files were changed."
[[ "$(git_repo branch --show-current)" == "main" ]] || fail "The production checkout is not on main."

origin_url="$(git_repo remote get-url origin)" || fail "Could not read the Git origin."
origin_path="$origin_url"
origin_path="${origin_path#https://github.com/}"
origin_path="${origin_path#http://github.com/}"
origin_path="${origin_path#git@github.com:}"
origin_path="${origin_path#ssh://git@github.com/}"
origin_path="${origin_path%.git}"
[[ "$(printf '%s' "$origin_path" | tr '[:upper:]' '[:lower:]')" == "bikash-ananda/nepal-wild--life--management--system" ]] || fail "The checkout origin is not the approved WLMS repository."

# Preserve the two operator-managed Azure override files. Refuse every other local or untracked change.
while IFS= read -r status_line; do
  [[ -z "$status_line" ]] && continue
  status="${status_line:0:2}"
  path="${status_line:3}"
  if [[ "$status" == "??" && ( "$path" == "compose.azure.yml" || "$path" == "mediamtx.azure.yml" ) ]]; then
    continue
  fi
  fail "Unexpected local change in /opt/wlms ($status $path); refusing to deploy."
done < <(git_repo status --porcelain=v1 --untracked-files=all)

git_repo fetch --quiet --no-tags origin main || fail "Could not fetch origin/main."
remote_sha="$(git_repo rev-parse --verify refs/remotes/origin/main)" || fail "Could not resolve origin/main."
[[ "$remote_sha" == "$requested_sha" ]] || fail "Requested commit is not the current origin/main head."
current_sha="$(git_repo rev-parse --verify HEAD)" || fail "Could not resolve current checkout."
git_repo merge-base --is-ancestor "$current_sha" "$requested_sha" || fail "origin/main is not a fast-forward from the production checkout."

compose=(docker compose -p "$compose_project" -f "$compose_base" -f "$compose_override")
"${compose[@]}" config --quiet || fail "Azure Docker Compose configuration is invalid."
services="$("${compose[@]}" --profile migrations config --services)" || fail "Could not inspect Compose services."
for service in db api web; do
  grep -Fxq "$service" <<<"$services" || fail "Required Compose service '$service' is missing."
  "${compose[@]}" ps --status running --services "$service" | grep -Fxq "$service" || fail "Required service '$service' is not running; deployment stopped."
done
grep -Fxq "migrator" <<<"$services" || fail "The one-shot migration service is missing."

command -v curl >/dev/null 2>&1 || fail "curl is required for post-deploy health checks."
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
short_sha="${requested_sha:0:12}"
install -d -o root -g root -m 700 "$backup_root"
backup_file="$backup_root/postgres-$stamp-$short_sha.sql.gz"
log "Creating a compressed PostgreSQL safety dump before the application update."
if ! "${compose[@]}" exec -T db sh -lc 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip -1 > "$backup_file"; then
  rm -f "$backup_file"
  fail "PostgreSQL dump failed; no application code was changed."
fi
chmod 600 "$backup_file"
gzip -t "$backup_file" || fail "PostgreSQL dump validation failed; no application code was changed."

log "Fast-forwarding the WLMS checkout to $requested_sha as $repo_owner."
git_repo merge --ff-only "$requested_sha" || fail "Fast-forward failed; database dump preserved at $backup_file."
log "Running the one-shot database migration before updating the API and web services."
"${compose[@]}" --profile migrations run --rm --build --no-deps migrator >&2 || fail "Database migration failed; backup preserved at $backup_file. API/web were not updated. Inspect the database and migration logs before retrying; no automatic restore was attempted."
log "Building and updating only the API and web services (database, MediaMTX, Caddy and camera services are not recreated)."
"${compose[@]}" up -d --build --no-deps api web >&2 || fail "API/web update failed; database dump preserved at $backup_file. No automatic rollback was attempted."

healthy=0
for attempt in $(seq 1 60); do
  if curl -fsS --max-time 5 http://127.0.0.1:13000/api/health | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' &&
     curl -fsS --max-time 5 http://127.0.0.1:18080/ >/dev/null &&
     curl -kfsS --max-time 8 --resolve wildlifemanagement.nicnepal.org:443:127.0.0.1 https://wildlifemanagement.nicnepal.org/api/health | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'; then
    healthy=1
    break
  fi
  sleep 2
done
[[ "$healthy" -eq 1 ]] || fail "Post-deploy API/web/domain health check failed. Database dump preserved at $backup_file; inspect before any rollback."

# Keep only the three newest deployment database dumps to limit retained personal data and disk use.
find "$backup_root" -maxdepth 1 -type f -name 'postgres-*.sql.gz' -printf '%T@ %p\n' |
  sort -nr | tail -n +4 | cut -d' ' -f2- |
  while IFS= read -r old_backup; do [[ -n "$old_backup" ]] && rm -f -- "$old_backup"; done

log "Deployment verified. Database safety dump: $backup_file"
printf 'DEPLOYED_SHA=%s\n' "$requested_sha"
