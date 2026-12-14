#!/usr/bin/env bash
# Starts the built app and checks that every front door answers. Used by CI after `npm run build`.
set -euo pipefail
PORT="${PORT:-3100}"
npx next start -p "$PORT" >/tmp/smoke-server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://localhost:$PORT/login" 2>/dev/null && break; sleep 1; done

fail=0
check() { # path, expected status, text the page must contain
  local out code
  out=$(curl -sS -o /tmp/smoke-body.html -w '%{http_code}' "http://localhost:$PORT$1") || out=000
  code=$out
  if [ "$code" != "$2" ] || ! grep -q "$3" /tmp/smoke-body.html; then echo "FAIL $1: got $code, wanted $2 containing '$3'"; fail=1; else echo "ok   $1 ($code)"; fi
}
# With no accounts yet, /login shows the first-owner setup form instead of the sign-in form.
check /login 200 "Garbage Service"
check /crew/login 200 "Sign in"
check /owner/login 200 "Owner sign in"
check /my/login 200 "Sign in"
check /admin/login 200 "status page"
check /admin 307 ""
check /admin/status.json 401 "Sign in at /admin/login"
check /my/no-such-page 404 "That page isn"
check /icon.svg 200 "svg"
if [ $fail -ne 0 ]; then echo "--- server log ---"; tail -50 /tmp/smoke-server.log; exit 1; fi
