#!/usr/bin/env bash
# Runs the whole playground locally:
#   - Restate server (Docker) + the Go service serving the Venue virtual object
#   - the Cloudflare Worker with the Venue Durable Object (wrangler dev)
#   - the UI (Vite) at http://localhost:5173
# Ctrl+C stops the processes; Restate keeps running in Docker until `make down`.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  nvm use >/dev/null # version from .nvmrc
fi
node -e 'const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19)) { console.error(`Node.js >= 22.19 is required, found ${process.version}`); process.exit(1); }'

for project in cloudflare-durable-object-ts ui; do
  [ -d "$project/node_modules" ] || (cd "$project" && npm ci)
done

wait_for_port() {
  for _ in $(seq 1 60); do
    nc -z localhost "$1" 2>/dev/null && return 0
    sleep 1
  done
  echo "nothing is listening on port $1" >&2
  return 1
}

cleanup() {
  trap - INT TERM EXIT
  kill 0 2>/dev/null || true
}
trap cleanup INT TERM EXIT

echo "▸ Restate server"
make -C restate-virtual-objects-go restate

echo "▸ Go service (Venue virtual object) on :9080"
(cd restate-virtual-objects-go && go build -o bin/venue-service . && exec ./bin/venue-service) &
wait_for_port 9080
make -C restate-virtual-objects-go register

echo "▸ Cloudflare Worker on :8787"
(cd cloudflare-durable-object-ts && exec npx wrangler dev --port 8787) &

echo "▸ UI on :5173"
(cd ui && exec npx vite --port 5173 --strictPort) &

wait_for_port 8787
wait_for_port 5173
cat <<INFO

  UI                    http://localhost:5173
  Cloudflare API        http://localhost:8787/Venue/{venueId}/{handler}
  Restate API           http://localhost:8080/Venue/{venueId}/{handler}
  Restate web UI        http://localhost:9070

  Ctrl+C to stop.
INFO
wait
