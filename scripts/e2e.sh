#!/usr/bin/env bash
# Starts the built app on a throwaway local database and walks it in a real browser. Used by CI after `npm run build`.
set -euo pipefail
PORT="${PORT:-3100}"
export SETUP_CODE="${SETUP_CODE:-e2e-setup}" PIN="${PIN:-4321}"
node node_modules/next/dist/bin/next start -p "$PORT" >/tmp/e2e-server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://localhost:$PORT/login" 2>/dev/null && break; sleep 1; done
E2E_URL="http://localhost:$PORT" node e2e/walk.mjs || { echo "--- server log ---"; tail -50 /tmp/e2e-server.log; exit 1; }
