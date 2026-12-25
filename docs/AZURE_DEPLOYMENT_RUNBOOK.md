# Azure production deployment

This is the deployment contract for the current WLMS Azure VM. It replaces the old Contabo auto-deploy instructions for the active host. It intentionally does not manage DNS, host Caddy, mail services, MediaMTX, cameras, or unrelated projects.

## What GitHub Actions does

On a push to `main`, after frontend, backend, and Python wildlife-AI tests pass, the workflow:

1. Connects to the configured Azure VM using the pinned `WLMS_DEPLOY_KNOWN_HOSTS` file and strict host-key checking.
2. Verifies that the one-time, root-owned deployment helper is installed and permitted through a narrowly scoped sudoers rule. The workflow never writes or replaces root-owned files.
3. Runs the helper for the exact GitHub commit SHA.
4. Requires the helper output to end with one exact `DEPLOYED_SHA=<requested SHA>` line; harmless Git merge progress may precede it. Otherwise the workflow fails.

A successful SSH login alone is not a successful deployment.

## Expected Azure host layout

The privileged helper is installed as root:root mode 0700 and is invoked through a narrowly scoped sudoers rule. It runs Git commands as the non-root owner of `/opt/wlms`, not as root, so normal deployments do not create root-owned Git index, refs, or objects. The one-time installer repairs ownership recursively inside `/opt/wlms/.git` only, using the checkout directory's owner and group; it does not recursively change ownership of application files or the operator-managed Azure Compose overrides. CI inspects ownership only; the root helper remains the authoritative validator for repository, branch, origin, worktree, fast-forward and deployment checks. After helper or installer changes land on `main`, an administrator must fast-forward the checkout and rerun the one-time installer.

The helper is deliberately tied to the last operator-verified host layout:

- Repository checkout: `/opt/wlms`, branch `main`.
- Compose files: `/opt/wlms/docker-compose.yml`, plus operator-managed `compose.azure.yml` and `mediamtx.azure.yml`.
- Compose project: `wlms`; required services: `db`, `api`, and `web`.
- Host-local API health route: `http://127.0.0.1:13000/api/health`.
- Host-local web route: `http://127.0.0.1:18080/`.
- Host Caddy route: `https://wildlifemanagement.nicnepal.org/api/health`.

The two Azure override files are expected to remain untracked and are preserved. The helper refuses to deploy if any other tracked or untracked local change is present. It also refuses if the checkout is not on `main`, the origin is not this repository, the requested SHA is not the current `origin/main` head, the update is not a fast-forward, or required services are not already running.

If the live host no longer matches this layout, stop and update this runbook and helper only after a fresh read-only server inspection. Do not adapt the script by guessing.

## Data and service safety

- Before changing application code, the helper creates a compressed PostgreSQL dump inside `/var/backups/wlms/deploy`, validates it with `gzip -t`, and keeps the three newest deployment dumps.
- It does not copy media files or camera footage; those are not modified by this deployment.
- After the validated dump and fast-forward, it runs the opt-in one-shot `migrator` service, then rebuilds/recreates only `api` and `web` using `--no-deps`. It does not recreate PostgreSQL, MediaMTX, Caddy, camera monitor, or camera publisher services.
- It checks the local API, local web frontend, and the public domain through local Caddy routing.
- It does not automatically roll back after a failed application update. The database dump is retained and the workflow fails, so an operator can inspect the failure and choose a safe recovery. Do not blindly reset Git or restore a database while the cause is unknown.

## GitHub Actions secrets

The production environment requires these repository/environment secrets:

- `WLMS_DEPLOY_HOST`: Azure VM public SSH host.
- `WLMS_DEPLOY_USER`: SSH login user.
- `WLMS_DEPLOY_SSH_KEY`: private deployment key; never commit it.
- `WLMS_DEPLOY_KNOWN_HOSTS`: verified `known_hosts` line(s) for the exact SSH host. Obtain fingerprints from the Azure VM through a trusted channel; never use `ssh-keyscan` output as the sole trust source.
- `WLMS_DEPLOY_HOST_KEY_ALIAS` (optional): the exact host-key name used in the verified `known_hosts` entry. If omitted, the workflow uses `WLMS_DEPLOY_HOST`.

The SSH account must be able to run the root-owned deployment helper non-interactively with `sudo -n`. The helper is installed root:root with mode 0700. After helper changes land on `main`, an administrator must fast-forward `/opt/wlms` and rerun the one-time installer so the root-owned helper receives the reviewed version. Do not grant broad passwordless root access.

### One-time helper and sudoers installation

After the reviewed commit is present in `/opt/wlms`, an administrator runs this once on the Azure VM (replace the account with the exact `WLMS_DEPLOY_USER` GitHub secret):

```bash
cd /opt/wlms
sudo bash infra/deploy/install-azure-wlms-deploy.sh <deploy-user>
```

The installer first repairs ownership of `/opt/wlms/.git` only, assigning it to the non-root owner/group of `/opt/wlms`; it then copies the helper as root:root mode 0700 and creates `/etc/sudoers.d/wlms-deploy` granting that account permission to invoke only this helper. The helper itself accepts exactly one 40-character commit SHA, runs Git as the checkout owner, and validates repository, branch, fast-forward, running services, and health checks. The installer validates the sudoers file with `visudo`. Verify with `sudo -u <deploy-user> sudo -n -l /usr/local/sbin/wlms-deploy`. If the host uses a different checkout or compose layout, do not run it until the runbook and helper are reconciled with a fresh host inspection.

When `infra/deploy/azure-wlms-deploy.sh` changes, the installed `/usr/local/sbin/wlms-deploy` copy must be refreshed from the reviewed checkout by an authorized server administrator before the next deployment that depends on that helper change. Merging the source file alone does not replace the root-owned copy.

## First-run preflight

Before enabling the workflow on a host, an authorized operator must confirm:

- [ ] `/opt/wlms` is the correct active checkout and `main` tracks the intended repository.
- [ ] The Azure Compose override files exist and contain no committed secrets.
- [ ] `docker compose -p wlms -f /opt/wlms/docker-compose.yml -f /opt/wlms/compose.azure.yml config --quiet` succeeds.
- [ ] The `db`, `api`, and `web` services are already running.
- [ ] Ports 13000 and 18080 are bound locally as documented.
- [ ] Host Caddy serves `wildlifemanagement.nicnepal.org` and the API health route returns `status: ok`.
- [ ] The SSH host key is independently verified and stored in `WLMS_DEPLOY_KNOWN_HOSTS`.
- [ ] The deployment user can execute the helper with `sudo -n`.
- [ ] A manual PostgreSQL restore has been tested separately; a dump file existing is not proof of restore readiness.

If any preflight item fails, do not enable automatic deployment. The workflow is designed to fail closed rather than report a false success.

## Manual read-only diagnostics

```bash
sudo git -c safe.directory=/opt/wlms -C /opt/wlms status --short --branch
sudo git -c safe.directory=/opt/wlms -C /opt/wlms rev-parse --verify 'HEAD^{commit}'
sudo git -c safe.directory=/opt/wlms -C /opt/wlms remote get-url origin
docker compose -p wlms -f /opt/wlms/docker-compose.yml -f /opt/wlms/compose.azure.yml ps
curl -fsS http://127.0.0.1:13000/api/health
curl -fsSI http://127.0.0.1:18080/
curl -kfsS --resolve wildlifemanagement.nicnepal.org:443:127.0.0.1 https://wildlifemanagement.nicnepal.org/api/health
```

Never publish `.env`, private keys, camera credentials, database dumps, farmer contact details, exact farm coordinates, or private media in GitHub issues or logs.
