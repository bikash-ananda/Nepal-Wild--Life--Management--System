#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() { printf 'WLMS deploy bootstrap ERROR: %s\n' "$1" >&2; exit 1; }
[[ "$(id -u)" -eq 0 ]] || fail "Run this one-time bootstrap with sudo/root."
[[ "$#" -eq 1 ]] || fail "Usage: $0 <github-actions-ssh-user>"
deploy_user="$1"
[[ "$deploy_user" =~ ^[a-z_][a-z0-9_-]*[$]?$ ]] || fail "Invalid Unix account name."
id "$deploy_user" >/dev/null 2>&1 || fail "SSH account '$deploy_user' does not exist."

repo_dir="$(cd "$(dirname "$0")/../.." && pwd)"
helper="$repo_dir/infra/deploy/azure-wlms-deploy.sh"
[[ -d "$repo_dir/.git" ]] || fail "Expected Git checkout metadata is missing."
[[ -f "$helper" ]] || fail "Run this script from the checked-out WLMS repository."

# Repair only Git metadata. Never recursively chown the application checkout:
# operator-managed Azure compose overrides and runtime files are left untouched.
repo_owner="$(stat -c '%U' "$repo_dir")"
repo_group="$(stat -c '%G' "$repo_dir")"
[[ "$repo_owner" != "root" ]] || fail "The repository checkout must have a non-root operator owner."
id "$repo_owner" >/dev/null 2>&1 || fail "Checkout owner '$repo_owner' is not a local account."
chown -R "$repo_owner:$repo_group" "$repo_dir/.git"
runuser -u "$repo_owner" -- env PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin git -c safe.directory="$repo_dir" -C "$repo_dir" status --short --branch >/dev/null || fail "Git metadata is not usable by checkout owner '$repo_owner'."

install -o root -g root -m 0700 "$helper" /usr/local/sbin/wlms-deploy
frontend_helper="$repo_dir/infra/deploy/azure-wlms-deploy-frontend.sh"
[[ -f "$frontend_helper" ]] || fail "Frontend deployment helper is missing."
install -o root -g root -m 0700 "$frontend_helper" /usr/local/sbin/wlms-deploy-frontend

sudoers_tmp="$(mktemp /etc/sudoers.d/wlms-deploy.XXXXXX)"
trap 'rm -f "$sudoers_tmp"' EXIT
printf '%s ALL=(root) NOPASSWD: /usr/local/sbin/wlms-deploy *, /usr/local/sbin/wlms-deploy-frontend *\n' "$deploy_user" > "$sudoers_tmp"
chmod 0440 "$sudoers_tmp"
visudo -cf "$sudoers_tmp" >/dev/null || fail "sudoers validation failed; existing policy was not replaced."
install -o root -g root -m 0440 "$sudoers_tmp" /etc/sudoers.d/wlms-deploy
visudo -cf /etc/sudoers >/dev/null || fail "Global sudoers validation failed."
printf 'WLMS full and frontend-only deploy helpers installed for %s. Git metadata is owned by %s:%s. Verify with: sudo -u %s sudo -n -l\n' "$deploy_user" "$repo_owner" "$repo_group" "$deploy_user"
