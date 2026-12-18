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
[[ -f "$helper" ]] || fail "Run this script from the checked-out WLMS repository."
install -o root -g root -m 0700 "$helper" /usr/local/sbin/wlms-deploy

sudoers_tmp="$(mktemp /etc/sudoers.d/wlms-deploy.XXXXXX)"
trap 'rm -f "$sudoers_tmp"' EXIT
printf '%s ALL=(root) NOPASSWD: /usr/local/sbin/wlms-deploy *\n' "$deploy_user" > "$sudoers_tmp"
chmod 0440 "$sudoers_tmp"
visudo -cf "$sudoers_tmp" >/dev/null || fail "sudoers validation failed; existing policy was not replaced."
install -o root -g root -m 0440 "$sudoers_tmp" /etc/sudoers.d/wlms-deploy
visudo -cf /etc/sudoers >/dev/null || fail "Global sudoers validation failed."
printf 'WLMS deploy helper installed for %s. Verify with: sudo -u %s sudo -n -l /usr/local/sbin/wlms-deploy\n' "$deploy_user" "$deploy_user"
