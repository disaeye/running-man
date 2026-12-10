#!/usr/bin/env bash
# Image handling for `make up` / `make up-build`: never compile on the host when
# a tested image already exists.
#
#   pull    Fetch the CI-published images for RELEASE_SHA (default HEAD) from
#           CI_IMAGE_PREFIX (default ghcr.io/<owner>/<repo>, derived from the git
#           remote) and retag them as the compose-local names. Fails with a hint
#           when the commit is unpushed, CI has not published it yet, or the
#           registry needs access.
#   build   Content-addressed local build: every image is tagged from a hash of
#           its build inputs, so an unchanged tree reuses the existing image.
#   retain  After `compose up` succeeded: untag superseded generations (local
#           content tags and previously pulled CI tags) so the image store
#           garbage-collects them. The running generation is never touched.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SERVICES=(api web)
[[ "${WITH_AGENT:-0}" == "1" ]] && SERVICES+=(agent-api)
CI_IMAGE_PREFIX="${CI_IMAGE_PREFIX:-}"
RELEASE_SHA="${RELEASE_SHA:-}"

if docker info >/dev/null 2>&1; then DOCKER=(docker); else DOCKER=(sudo -n docker); fi
COMPOSE=("${DOCKER[@]}" compose -f compose.yaml)
[[ "${WITH_AGENT:-0}" == "1" ]] && COMPOSE+=(--profile agent)
[[ -f .env ]] || COMPOSE+=(--env-file .env.example)

log() { printf '%s\n' "$*" >&2; }
die() { log "error: $*"; exit 1; }

if [[ -z "$CI_IMAGE_PREFIX" ]]; then
  remote="$(git config --get remote.origin.url || true)"
  slug="$(printf '%s\n' "$remote" | sed -nE 's#^(https?://|git@)github\.com[/:]([^/]+/[^/]+)/?$#\2#p')"
  slug="${slug%.git}"
  slug="$(printf '%s\n' "$slug" | tr '[:upper:]' '[:lower:]')"
  [[ -n "$slug" ]] || die "cannot derive the registry from '$remote'; set CI_IMAGE_PREFIX=ghcr.io/<owner>/<repo>"
  CI_IMAGE_PREFIX="ghcr.io/${slug}"
fi

# Resolved compose image name for a service, e.g. running-man/api:local
compose_image() {
  local name
  name="$("${COMPOSE[@]}" config --images | grep -E "/$1:" | head -n 1)" || true
  [[ -n "$name" ]] || die "compose.yaml defines no image for '$1'"
  printf '%s\n' "$name"
}

# 12-hex content hash of the NUL-separated file list on stdin
hash_stream() {
  sort -z | xargs -0 -r sha1sum | sha1sum | cut -c1-12
}

hash_paths() {
  find "$@" -type f -not -path '*/__pycache__/*' -not -name '*.pyc' -print0 | hash_stream
}

# The web build context minus what apps/web/.dockerignore excludes. Keep the two
# in sync: over-including only costs an occasional rebuild, but node_modules and
# .next must never be hashed.
web_context_files() {
  local -a excl=(.env node_modules .next '.next-*' .auth .auth_tmp_token .impeccable .omo .pi .vercel \
    playwright-report test-results '*.tsbuildinfo')
  local -a expr=()
  local name
  for name in "${excl[@]}"; do expr+=(-o -name "$name"); done
  find apps/web \( -name '.env.*' ! -name '.env.example' -o "${expr[@]:1}" \) -prune -o -type f -print0
}

cmd_pull() {
  local sha="${RELEASE_SHA:-$(git rev-parse HEAD)}"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "RELEASE_SHA must be a full 40-char commit sha (got '$sha')"
  GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main 2>/dev/null \
    || log "warning: could not fetch origin/main; checking against the local ref"
  git merge-base --is-ancestor "$sha" origin/main 2>/dev/null \
    || die "$sha is not on origin/main: push first (CI publishes only main)"
  local svc src out name repo tag
  for svc in "${SERVICES[@]}"; do
    src="${CI_IMAGE_PREFIX}/${svc}:${sha}"
    name="$(compose_image "$svc")" repo="${name%:*}" tag="${name##*:}"
    if ! out="$("${DOCKER[@]}" pull "$src" 2>&1)"; then
      log "$out"
      case "$out" in
        *denied* | *unauthorized* | *"401"* | *"403"* | *Forbidden*)
          die "registry access needed for ${src}:
  make the GHCR package public (Package → Package settings → Change visibility), or run
  'sudo docker login ghcr.io' once with a read:packages token" ;;
        *"not found"* | *"manifest unknown"* | *"no such manifest"* | *Not\ Found*)
          die "CI has not published ${src} yet (check 'gh run list'); 'make up-build' builds locally" ;;
        *) die "pulling ${src} failed" ;;
      esac
    fi
    "${DOCKER[@]}" tag "$src" "$repo:$tag"
    log "pulled $src -> $repo:$tag"
  done
}

build_one() { # <service> <content tag>
  local svc="$1" ctag="$2" name repo tag
  name="$(compose_image "$svc")" repo="${name%:*}" tag="${name##*:}"
  if "${DOCKER[@]}" image inspect "$repo:$ctag" >/dev/null 2>&1; then
    "${DOCKER[@]}" tag "$repo:$ctag" "$repo:$tag"
    log "$repo:$ctag already built -> $repo:$tag (build skipped)"
  else
    log "building $repo:$ctag"
    "${COMPOSE[@]}" build "$svc"
    "${DOCKER[@]}" tag "$repo:$tag" "$repo:$ctag"
  fi
}

cmd_build() {
  build_one api "sha-$(hash_paths apps/api/Dockerfile apps/api/Dockerfile.dockerignore \
    apps/api/pyproject.toml apps/api/uv.lock apps/api/alembic.ini apps/api/main.py \
    apps/api/mcp_main.py apps/api/alembic apps/api/src apps/api/scripts contracts/v1/grading.yaml)"
  build_one web "sha-$(web_context_files | hash_stream)"
  if [[ "${WITH_AGENT:-0}" == "1" ]]; then
    build_one agent-api "sha-$(hash_paths apps/agent/Dockerfile apps/agent/Dockerfile.dockerignore \
      apps/agent/package.json apps/agent/package-lock.json apps/agent/tsconfig.json \
      apps/agent/tsconfig.build.json apps/agent/src apps/agent/scripts \
      apps/agent/migrations apps/agent/skills contracts/agent/v1/guardrails.yaml)"
  fi
}

cmd_retain() {
  local svc name repo tag current ref id
  for svc in "${SERVICES[@]}"; do
    name="$(compose_image "$svc")" repo="${name%:*}" tag="${name##*:}"
    current="$("${DOCKER[@]}" image inspect --format '{{.Id}}' "$repo:$tag" 2>/dev/null)" || continue
    while IFS= read -r ref; do
      [[ -n "$ref" ]] || continue
      id="$("${DOCKER[@]}" image inspect --format '{{.Id}}' "$ref" 2>/dev/null)" || continue
      [[ "$id" == "$current" ]] && continue
      if "${DOCKER[@]}" rmi "$ref" >/dev/null 2>&1; then log "untagged $ref"; else log "kept $ref (still referenced)"; fi
    done < <("${DOCKER[@]}" images --format '{{.Repository}}:{{.Tag}}' \
      | awk -v a="${repo}:" -v b="${CI_IMAGE_PREFIX}/${svc}:" 'index($0, a) == 1 || index($0, b) == 1')
  done
}

case "${1:-}" in
  pull) cmd_pull ;;
  build) cmd_build ;;
  retain) cmd_retain ;;
  *) die "usage: $0 pull|build|retain" ;;
esac
