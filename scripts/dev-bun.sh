#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
root="$PWD"
local_dir="$root/.wlms.local"
export PGHOST=127.0.0.1 PGPORT=55432 PGDATABASE=nepal_wildlife PGUSER=wildlife
export BOOTSTRAP_ADMIN_EMAIL=admin@localhost.test
export BOOTSTRAP_ADMIN_PASSWORD=local-test-password
export APP_ORIGIN=http://127.0.0.1:5174,http://localhost:5174
export MEDIA_ROOT="$local_dir/media"
export HOST=127.0.0.1 PORT=43127
export MEDIAMTX_API_URL=http://127.0.0.1:49997 MEDIAMTX_API_USER=wlms-local
export DOLYNK_MEDIAMTX_HOST=127.0.0.1 DOLYNK_MEDIAMTX_PORT=49350

bun -e '
  const net = require("node:net");
  for (const [port, host] of [[43127, "127.0.0.1"], [5174, "127.0.0.1"], [49997, "127.0.0.1"], [49350, "127.0.0.1"], [48889, "127.0.0.1"]]) {
    await new Promise((resolve, reject) => {
      const server = net.createServer();
      server.once("error", (error) => reject(new Error(`Port ${port} is unavailable: ${error.message}`)));
      server.listen(port, host, () => server.close(resolve));
    });
  }
'

mkdir -p "$local_dir"
umask 077
if [ ! -f "$local_dir/camera-key" ]; then
  bun -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))' > "$local_dir/camera-key"
fi
if [ ! -f "$local_dir/media-password" ]; then
  bun -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))' > "$local_dir/media-password"
fi
export CAMERA_ENCRYPTION_KEY="$(cat "$local_dir/camera-key")"
export MEDIAMTX_API_PASSWORD="$(cat "$local_dir/media-password")"
if [ -f "$local_dir/dolynk.env" ]; then
  set -a
  source "$local_dir/dolynk.env"
  set +a
fi
if [ ! -f "$local_dir/postgres/PG_VERSION" ]; then
  initdb -D "$local_dir/postgres" -U "$PGUSER" --auth=trust
fi
if ! pg_ctl -D "$local_dir/postgres" status >/dev/null 2>&1; then
  pg_ctl -D "$local_dir/postgres" -l "$local_dir/postgres.log" -o "-h 127.0.0.1 -p $PGPORT -c unix_socket_directories=" start
fi
if ! psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'nepal_wildlife'" | grep -q 1; then
  createdb "$PGDATABASE"
fi

if ! command -v node >/dev/null; then
  echo "Node is missing. Leave this shell and run 'nix develop' again." >&2
  exit 1
fi
if [ ! -d node_modules ] || [ ! -d server/node_modules ]; then
  echo "Install dependencies first: bun install && (cd server && bun install)" >&2
  exit 1
fi

bun server/src/migrate.js
mediamtx "$root/server/camera/mediamtx-local.yml" > "$local_dir/mediamtx.log" 2>&1 &
media_pid=$!
bun --watch server/src/server.js &
api_pid=$!
trap 'kill "$api_pid" "$media_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
ready=false
for _ in {1..30}; do
  if ! kill -0 "$api_pid" 2>/dev/null || ! kill -0 "$media_pid" 2>/dev/null; then break; fi
  if bun -e 'try { const a = await fetch("http://127.0.0.1:43127/api/health"); const auth = Buffer.from(`${process.env.MEDIAMTX_API_USER}:${process.env.MEDIAMTX_API_PASSWORD}`).toString("base64"); const m = await fetch(`${process.env.MEDIAMTX_API_URL}/v3/config/global/get`, {headers:{Authorization:`Basic ${auth}`}}); if (!a.ok || !m.ok) process.exit(1); } catch { process.exit(1); }' 2>/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if [ "$ready" != true ]; then
  echo "The API or media relay did not become ready. Check the API output and .wlms.local/mediamtx.log." >&2
  exit 1
fi
echo "Local login: admin@localhost.test / local-test-password"
# Vite runs on Node because its WebSocket proxy never opens connections under Bun.
VITE_API_BASE= WLMS_DEV_API_PROXY=http://127.0.0.1:43127 WLMS_DEV_MEDIA_PROXY=http://127.0.0.1:48889 node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort
