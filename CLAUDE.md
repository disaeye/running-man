# CLAUDE.md — AI Agent Guide

> Context for AI agents working in Running Man. Human-facing docs live in [README.md](README.md) and [docs/README.md](docs/README.md).

## Runtime & Deployment Topology

```
Browser → https://running.532333.xyz → openresty
   ├── /api/*  /auth/*  /webhooks/*  →  127.0.0.1:31001  (compose `api` container)
   └── /*                           →  127.0.0.1:31000  (compose `web` container, `next start`)
```

Stateful middleware and stateless apps are decoupled via [compose.db.yaml](compose.db.yaml), [compose.yaml](compose.yaml), and [Makefile](Makefile):
- **Stateful PG (`compose.db.yaml`)**: `postgres` (`127.0.0.1:5433`, `pgvector/pgvector:pg18`) uses external volume `running-man_postgres-data` (`external: true`) so `down -v` and app deploys never clear or restart PG.
- **Stateless Apps (`compose.yaml`)**: runtime services only — `api` (`127.0.0.1:31001`), `web` (`127.0.0.1:31000`, `TZ=UTC`), and `jobs` (`apps/api/scripts/jobs.py`). Reads `DATABASE_URL` from root `.env` (`0600`), supporting internal `postgres` or any external PG. Migrations run explicitly via ephemeral `--rm` container (`make migrate`), and pytest runs via [compose.test.yaml](compose.test.yaml) (`make test-api`).
- **Single-environment rule**: Only ONE Compose stack (`running-man` via `compose.db.yaml` + `compose.yaml`) is allowed on the local host; local development and debugging use this exact production stack (`make up-build` / `make up-build-agent`). Never create a separate `running-man-dev` Compose project, `compose.dev.yaml`, or parallel host dev servers on `31003`/`31004`/`5434`.

Key rules:
- **Production must use immutable container images (`make up`)**, never `next dev` (WebSocket HMR fails behind CDN) and never bind-mount source in production. `make up` pulls the CI-published images for the pushed commit (never compiles on the host); `make up-build` is the registry-less fallback.
- **Kill local Next.js by port, never by name.** Never `pkill -f "next-server"`; use `node apps/web/scripts/kill-port.mjs <port>`.
- **Database safety**: never touch the retired 1Panel container on `5432`. Moving/dumping databases goes through containers. `alembic/env.py` refuses `.env` fallback under pytest; `make test-api` runs pytest inside `api-test` against `wind_runner_test`.
- **Never install system packages, create DBs/roles, or modify host reverse-proxy/systemd configs without asking.**
- **Cloud/free-tier topology** ([docs/cloud-deploy.md](docs/cloud-deploy.md)): Railway Free (`api` + `agent`; `hoops` keeps the third slot and the only volume), Neon Free (`running-man-data` + `running-man-agent`), Vercel Hobby (`running-man-web`). `apps/api/scripts/start_cloud.py` runs FastAPI (`31001`) and MCP (`31007`) in a **single Python process** sharing one asyncio loop and DB pool (`MALLOC_ARENA_MAX=2`, `FORWARDED_ALLOW_IPS=*` in `apps/api/Dockerfile.railway`; `NODE_OPTIONS=--max-old-space-size=320` in `apps/agent/Dockerfile.railway`). GitHub Actions cron calls `POST /internal/tick`, which executes `application/cloud_jobs.py` **in-process** as an asyncio task (`scripts/cloud_jobs.py` remains a thin CLI wrapper). `agent` uses a Railway public domain (`https://agent-production-70871ee5.up.railway.app`) so App Sleeping wakes on demand; both services set `/health` healthchecks, `presentation/agent/upstream.py` handles wake retries (`connect=15s`), and `apps/web/shared/lib/api.ts` retries `GET`/`HEAD` on `502/503/504`. In this mode `*_POLL_INTERVAL_SECONDS=0`, DB pools use `min_size=0` + `max_idle=60`, and `AGENT_INLINE_WORKER=0` so idle services and Neon computes can sleep.

## Common Commands (`Makefile`)

```bash
make check               # fast static gate (<20s, parallel): ruff, mypy, layer boundaries, eslint, tsc, api:check, size, contracts, design, openapi
make test                # integration gate: test-web (Vitest) + test-api (pytest)
make db-up               # ensure external PG volume exists and start stateful Postgres
make migrate             # run explicit one-off Alembic migration (--rm ephemeral container)
make up                  # deploy CI-published images for HEAD (pull, never compile) & restart stateless apps (Postgres untouched)
make up-build            # fallback: content-addressed local build (unchanged inputs skip the build), then restart
make smoke               # probe live API/Web, rewrite /api/*, static assets, and container logs
make audit               # heavy pre-release audits: schema lifecycle drill + live measurement gates
make test-api            # run full pytest suite via compose.test.yaml (wind_runner_test)
make test-web            # run Vitest + hex-ban + type-scale scan tests
make up-build-agent      # build locally and start production stack with Agent + MCP profile
```

## Architecture & Backend

Backend layers in `apps/api/src/`: `presentation` → `application` → `domain` (pure Python math for TSS/PMC/physiology) → `infrastructure` (raw psycopg SQL, FIT/GPX/TCX parsers, `intervals/` client). Legacy `strava/` integration is deprecated.

Agent stack (`apps/agent/`, Phase 1–3 landed): `application/events/` writes outbound `domain_events` and dispatches when `AGENT_INTERNAL_URL` and `AGENT_EVENTS_SECRET` are set. Most events share their business transaction; `workout_synced` is recorded after recomputation on a separate connection. `application/plan/draft_commit.py` commits approved HITL drafts once (`plan_revisions.agent_draft_id`) after `domain/workout/proposal_rules.py` validation, paired with Agent-side `plan_drafts` CAS, reconciler, hybrid RAG, two-tier memory, and proactive/horizon jobs. Event & MCP contracts live in `contracts/agent/v1/` (`scripts/generate_agent_contract.py`).

## Frontend Structure (Design System 4.0)

`apps/web/` follows unidirectional dependencies (`features/` → `shared/`, `app/` routes are thin assembly):
- `app/`: App Router (`/`, `/training`, `/activities/[id]`, `/strength`, `/analysis`, `/goals`, `/me`, `/login`, `/share/[token]`).
- `features/`: Colocated domain UI/hooks/lib.
- `shared/`: `layout/` (`AppShell`, `SidebarNav`, `BottomTabBar`), `ui/` (`Card`, `ReadinessArcGauge`, `StatStrip`, `LinearGauge`, `TelemetryChart`, ...), `lib/` (`api`, `auth`, `chart-tokens`, `metric-zone`), `config/` (`nav-config`, `sport-config`, `generated/`).
- Aliases: `@shared/*` → `./shared/*`, `@features/*` → `./features/*`.

## Conventions & Quality Gates

- **4-Tab Chinese Native IA**: `今日 (/)`, `训练 (/training)` (`周历 | 月历 | 记录`), `分析 (/analysis)`, `我的 (/me)`. Legacy `/settings`, `/profile`, `/calendar` redirect cleanly.
- **Design System 4.0** (`apps/web/DESIGN.md`, `apps/web/app/globals.css`): Mist Violet & Clear Horizon (`#645C8F` / `#2884C4` / `#D47F24`, zero green), ECharts unified via `TelemetryChart`.
- **Static & anti-fragmentation rules**: no file `> 400` LOC (`scripts/lint_file_size.py`); keep cohesive module logic together and do not split `<50`-line `*_sql.py`/`*_schemas.py`/`*_constants.py` companion files just for nominal layering; all sport labels via `getSportConfig()`; metric semantics via `zoneFor()`; `check_design_tokens.py`, `check_web_tokens.py`, `check_contrast.py`, `hex-ban.test.ts`, and `type-scale.test.ts` must stay green.
