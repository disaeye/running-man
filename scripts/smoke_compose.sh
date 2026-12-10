#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BASE_WEB="http://127.0.0.1:${WEB_PORT:-31000}"
BASE_API="http://127.0.0.1:${API_PORT:-31001}"
PROJECT=""
ENV_FILE=""
COMPOSE_FILES=()
WITH_AUTH_ROUNDTRIP=0
WITH_AGENT=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --base-web) BASE_WEB="${2:?}"; shift 2 ;;
    --base-api) BASE_API="${2:?}"; shift 2 ;;
    -p|--project) PROJECT="${2:?}"; shift 2 ;;
    --env-file) ENV_FILE="${2:?}"; shift 2 ;;
    -f|--compose-file) COMPOSE_FILES+=("${2:?}"); shift 2 ;;
    --with-auth-roundtrip) WITH_AUTH_ROUNDTRIP=1; shift ;;
    --with-agent) WITH_AGENT=1; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

BASE_WEB="${BASE_WEB%/}"
BASE_API="${BASE_API%/}"

if docker info >/dev/null 2>&1; then DOCKER=(docker); else DOCKER=(sudo -n docker); fi

COMPOSE=("${DOCKER[@]}" compose)
if [[ "${#COMPOSE_FILES[@]}" -eq 0 ]]; then
  COMPOSE+=(-f compose.yaml)
else
  for cf in "${COMPOSE_FILES[@]}"; do COMPOSE+=(-f "$cf"); done
fi
[[ "$WITH_AGENT" -eq 1 ]] && COMPOSE+=(--profile agent)
[[ -n "$PROJECT" ]] && COMPOSE+=(-p "$PROJECT")
[[ -n "$ENV_FILE" ]] && COMPOSE+=(--env-file "$ENV_FILE")

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  NODE_DIR="$(ls -d "$HOME"/.nvm/versions/node/v24*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
  [[ -n "$NODE_DIR" ]] && NODE_BIN="$NODE_DIR/node"
fi
[[ -n "$NODE_BIN" && -x "$NODE_BIN" ]] || { echo "ERROR: Node.js binary not found" >&2; exit 1; }

assert_status() {
  local expected="$1" url="$2"
  shift 2
  local actual
  actual="$(curl -sS -o /dev/null -w "%{http_code}" "$@" "$url")"
  if [[ "$actual" != "$expected" ]]; then
    echo "ERROR: $url returned HTTP $actual (expected $expected)" >&2
    return 1
  fi
  echo "ok: $url -> $actual"
}

echo "==> checking API health & OpenAPI ($BASE_API)"
health_body="$(curl -fsS "$BASE_API/health")"
grep -q '"ok"' <<<"$health_body" || { echo "ERROR: unexpected /health body: $health_body" >&2; exit 1; }
echo "ok: $BASE_API/health -> 200"

openapi_body="$(curl -fsS "$BASE_API/openapi.json")"
python3 -c 'import json,sys; data=json.loads(sys.stdin.read()); assert "paths" in data' <<<"$openapi_body"
echo "ok: $BASE_API/openapi.json -> valid JSON"

echo "==> checking Web & server-side rewrite ($BASE_WEB)"
assert_status 200 "$BASE_WEB/login"
assert_status 401 "$BASE_WEB/api/v1/athletes/me"

echo "==> verifying Next.js static assets"
"$NODE_BIN" apps/web/scripts/verify-assets.mjs --base "$BASE_WEB" --route /login --remote

if [[ "$WITH_AGENT" -eq 1 ]]; then
  echo "==> checking prod compose port isolation and cross-container Agent/MCP reachability"
  "${DOCKER[@]}" compose -f compose.yaml --env-file .env.example --profile agent config --format json | python3 -c '
import json, sys
cfg = json.load(sys.stdin)
for svc in ("agent-api", "mcp"):
    ports = cfg["services"][svc].get("ports") or []
    assert not ports, f"prod compose.yaml must not publish host ports for {svc}: {ports}"
print("ok: compose.yaml keeps agent-api & mcp unexposed on host")
'
  COMPOSE_IGNORE_ORPHANS=1 "${COMPOSE[@]}" exec -T api python -c "
import json, urllib.error, urllib.request
with urllib.request.urlopen('http://agent-api:31005/health', timeout=5) as r:
    data = json.loads(r.read().decode())
    assert r.status == 200 and data.get('ok') is True, data
req = urllib.request.Request('http://mcp:31007/mcp', data=b'{}', method='POST', headers={'Content-Type': 'application/json'})
try:
    urllib.request.urlopen(req, timeout=5)
    raise AssertionError('Expected 401 from unauthenticated MCP endpoint')
except urllib.error.HTTPError as exc:
    assert exc.code == 401, exc.code
print('ok: cross-container http://agent-api:31005/health (200) & http://mcp:31007/mcp (401)')
"
fi

if [[ "$WITH_AUTH_ROUNDTRIP" -eq 1 ]]; then
  echo "==> running isolated auth roundtrip via web proxy"
  cookie_jar="$(mktemp)"
  trap 'rm -f "$cookie_jar"' EXIT
  smoke_email="smoke-$(date +%s)-$$@example.com"
  smoke_pass="SmokePass!12345"
  assert_status 201 "$BASE_WEB/api/v1/auth/register" \
    -X POST -H "Content-Type: application/json" \
    -d "{\"email\":\"$smoke_email\",\"password\":\"$smoke_pass\",\"name\":\"Smoke\"}"
  assert_status 200 "$BASE_WEB/api/v1/auth/login" \
    -X POST -H "Content-Type: application/json" -c "$cookie_jar" \
    -d "{\"email\":\"$smoke_email\",\"password\":\"$smoke_pass\"}"
  assert_status 200 "$BASE_WEB/api/v1/athletes/me" -b "$cookie_jar"
  if [[ "$WITH_AGENT" -eq 1 ]]; then
    access_body="$(curl -fsS -b "$cookie_jar" "$BASE_WEB/api/v1/agent/access")"
    python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); assert "enabled" in d, d' <<<"$access_body"
    echo "ok: $BASE_WEB/api/v1/agent/access -> 200"
  fi
  assert_status 200 "$BASE_WEB/api/v1/auth/logout" -X POST -b "$cookie_jar" -c "$cookie_jar"
fi

SERVICES=(api web jobs)
[[ "$WITH_AGENT" -eq 1 ]] && SERVICES+=(agent-api mcp)
echo "==> checking container logs (${SERVICES[*]})"
logs="$(COMPOSE_IGNORE_ORPHANS=1 "${COMPOSE[@]}" logs --no-color --tail=200 "${SERVICES[@]}" 2>&1)"
if grep -E 'Traceback \(most recent call last\):|(^|[[:space:]])(ERROR|CRITICAL|FATAL):' <<<"$logs" >&2; then
  echo "ERROR: container logs contain error lines (shown above)" >&2
  exit 1
fi
echo "ok: compose smoke passed"
