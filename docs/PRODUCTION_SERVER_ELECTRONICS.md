# WLMS Production Server Inventory

Last verified from the operator's server session: 2026-12-17 (UTC). This document describes the current **electronics** host and supersedes the old Contabo deployment notes for the active installation. It is an operational inventory, not a secret store.

## Current production host

| Item | Current value | Verification / notes |
|---|---|---|
| Hostname | `electronics` | Confirmed in SSH prompt |
| Provider | Microsoft Azure VM | Current host context |
| Public IPv4 | `20.200.175.72` | Confirmed from server/DNS context |
| OS | Ubuntu 24.04.5 LTS | Confirmed |
| Architecture | x86_64 | Confirmed |
| SSH login user | `azureuser` | Key-based SSH |
| SSH key | Operator-held PEM key; never commit the key | Key filename/path intentionally omitted |
| CPU | Not yet recorded | Verify with `lscpu` |
| Memory | 7.7 GiB | Confirmed |
| Root filesystem | 495 GB total; about 21 GB used and 475 GB available at last check | Dynamic; recheck with `df -h /` |
| Swap | None configured at last check | Recheck with `swapon --show` |

## WLMS installation and Git state

| Item | Current value |
|---|---|
| Repository | [bikash-ananda/Nepal-Wild--Life--Management--System](https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System) |
| Production branch | `main` |
| Installation directory | `/opt/wlms` |
| Last reported server commit | `e2ae661` |
| Git state at last check | `main` matched `origin/main`; local untracked `compose.azure.yml` and `mediamtx.azure.yml` were present |
| Compose project | `wlms` |
| Compose inputs | `/opt/wlms/docker-compose.yml` plus `compose.azure.yml` override |
| Former installation | `/opt/nepal-wildlife` is absent on this host |
| Former timer | `wams-auto-deploy.timer` is absent on this host |

**Important:** the Azure override files were reported as untracked. Do not delete, overwrite, or commit them blindly. Review them, remove secrets, and decide whether to version safe configuration templates before changing deployment automation.

## Running services and network bindings

Last reported running containers/services:

| Component | Runtime / container | Binding or port | Last reported state |
|---|---|---|---|
| Web frontend | Docker container `wlms-web` | `127.0.0.1:18080 -> container 8080` | Running |
| REST API | Docker container `wlms-api` | `127.0.0.1:13000 -> container 3000` | Healthy |
| PostgreSQL | Docker PostgreSQL 16 | Internal Docker network, port `5432` | Healthy |
| MediaMTX | Docker service/container | RTMP `1935`, WebRTC `8190/TCP+UDP`; local control/metrics ports `18888/18889` were also reported | Running |
| Caddy | Host service | Public HTTP `80`, HTTPS `443` | Active |
| Camera monitor | `camera-monitor-api.service` | Previously logged on `127.0.0.1:8080` | Service presence reported |
| Camera publisher | `camera-publisher@front.service` | Publishes to MediaMTX | Service presence reported |
| Docker | Host service | — | Active |

The API health route is **`GET /api/health`**. The earlier `/health` probe returned 404 because that route is not defined; do not use it as the health check.

## Domain and DNS

- WLMS public site: [https://bikasheng.com.np](https://bikasheng.com.np)
- `bikasheng.com.np` and `www.bikasheng.com.np` were reported resolving to `20.200.175.72`.
- Caddy on the host owns ports 80/443. Do not add a second project-level reverse proxy without first reviewing the existing host routing.
- Mail DNS is separate: `mail.bikasheng.com.np` and MX were previously reported still pointing to the older mail host `169.58.25.131`. This is not the WLMS web/API endpoint and must not be changed as part of WLMS deployment.
- Exact active Caddy site blocks, TLS certificate status, firewall rules, Azure NSG rules, and DNS TTLs still need a fresh read-only verification.

## Data and persistence

- PostgreSQL 16 data is held in the Docker Compose persistent volume; database port 5432 is not intended to be public.
- Uploaded media is stored through the API's persistent media volume / configured media path.
- Exact volume names, mount sources, media retention, current database size, and latest verified restore point must be inspected on the live host before any migration or cleanup.
- Never put `.env`, passwords, JWT secrets, camera credentials, API tokens, private keys, database dumps, or private farmer media in Git.

## Previous host / obsolete documentation

The project previously used a Contabo-based deployment and the older `/opt/nepal-wildlife` path, including a `wams-auto-deploy.timer`. Those are **not** the current WLMS host configuration. Historical deployment instructions may remain useful for reference but must be clearly marked historical and must not be used to operate the current Azure host.

The repository README previously documented Contabo as the active deployment and listed old DNS target `169.58.25.131`. That information is stale for the current WLMS web deployment. Use this inventory and the current host's verified configuration instead.

## Read-only verification commands

Run on the host as an authorized operator. These commands inspect state and do not intentionally change services or data:

```bash
hostnamectl
cat /etc/os-release
uname -m
lscpu
free -h
df -h /
swapon --show
ip -brief address
docker compose -p wlms -f /opt/wlms/docker-compose.yml -f /opt/wlms/compose.azure.yml ps
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
sudo systemctl status caddy docker camera-monitor-api.service camera-publisher@front.service --no-pager
sudo ss -lntup
curl -fsS http://127.0.0.1:13000/api/health
git -C /opt/wlms status --short --branch
git -C /opt/wlms rev-parse HEAD
git -C /opt/wlms remote -v
```

Do not paste command output containing environment values, credentials, private farmer data, or tokens into GitHub issues or documentation.

## Items to complete in the next inventory refresh

- [ ] Record exact vCPU count and model from `lscpu`.
- [ ] Reconfirm memory, disk free space, swap, and filesystem mounts.
- [ ] Inspect the two Azure Compose override files and decide how to version sanitized deployment configuration.
- [ ] Record exact Compose service names, image tags/digests, volume names, and health states.
- [ ] Verify Caddy routes, certificate renewal, UFW/nftables, and Azure Network Security Group rules.
- [ ] Verify DNS A/AAAA records for the web host without changing mail records.
- [ ] Record current database/media volume sizes and test the documented restore procedure.
- [ ] Confirm the actual deployed commit and whether it matches `origin/main`.
- [ ] Document camera service routing and confirm whether the camera monitor's port 8080 conflicts with or is isolated from the container API.
