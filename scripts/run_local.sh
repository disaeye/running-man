#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

load_env_file() {
  local file="$1"
  if [[ -f "$file" ]]; then
    set -a
    # shellcheck disable=SC1090
    source "$file"
    set +a
  fi
}

load_env_file "$ROOT_DIR/.env"
load_env_file "$ROOT_DIR/.env.local"

if [[ -n "${LOCAL_DATABASE_URL:-}" ]]; then
  export DATABASE_URL="$LOCAL_DATABASE_URL"
elif [[ -n "${DATABASE_URL:-}" ]]; then
  export DATABASE_URL="$(
    python3 -c 'import os, re; pg=os.environ.get("POSTGRES_PORT","5433"); print(re.sub(r"@postgres(?::5432)?/", f"@127.0.0.1:{pg}/", os.environ["DATABASE_URL"]))'
  )"
fi

if [[ -n "${TEST_DATABASE_URL:-}" ]]; then
  export TEST_DATABASE_URL="$(
    python3 -c 'import os, re; pg=os.environ.get("POSTGRES_PORT","5433"); print(re.sub(r"@postgres(?::5432)?/", f"@127.0.0.1:{pg}/", os.environ["TEST_DATABASE_URL"]))'
  )"
fi

export PGPASSWORD="${PGPASSWORD:-${WIND_RUNNER_PASSWORD:-}}"

cmd="${1:-}"
case "$cmd" in
  api)
    port="${LOCAL_API_PORT:-31004}"
    cd "$ROOT_DIR/apps/api"
    exec .venv/bin/python -m uvicorn main:app --reload --host 127.0.0.1 --port "$port"
    ;;
  web)
    port="${LOCAL_WEB_PORT:-31003}"
    api_port="${LOCAL_API_PORT:-31004}"
    node_dir=""
    if command -v node >/dev/null 2>&1; then
      node_dir="$(dirname "$(command -v node)")"
    else
      node_dir="$(ls -d "$HOME"/.nvm/versions/node/v24*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
    fi
    if [[ -z "$node_dir" || ! -x "$node_dir/npx" ]]; then
      echo "ERROR: Node.js (npx) not found" >&2
      exit 1
    fi
    cd "$ROOT_DIR/apps/web"
    export PATH="$node_dir:$PATH"
    export API_URL="http://127.0.0.1:$api_port"
    export NEXT_DIST_DIR=".next-dev"
    exec npx next dev -p "$port"
    ;;
  migrate)
    cd "$ROOT_DIR/apps/api"
    exec .venv/bin/alembic upgrade head
    ;;
  *)
    echo "Usage: scripts/run_local.sh {api|web|migrate}" >&2
    exit 2
    ;;
esac
