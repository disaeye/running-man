# Running Man

Personal running and strength training workbench for Intervals.icu activity sync, training load (PMC), structured scheduling, physiology estimation, and race preparation.

## Quickstart (Three Modes, One `.env`)

Prerequisites: Docker Engine + Docker Compose v2+, `.env` copied from `.env.example` (`chmod 600 .env`).

1. **Full self-hosted containers** (external PG volume `running-man_postgres-data` survives app rebuilds and `down -v`):
   ```bash
   cp .env.example .env && chmod 600 .env
   make db-up && make migrate && make up   # initial setup: PG -> one-off migration -> pulled CI images -> api/web/jobs
   make smoke                              # verify /health, /openapi.json, /login, /api/* rewrite, assets
   ```
   Subsequent releases: `make migrate && make up` when shipping schema migrations, or `make up` for code-only deploys (PostgreSQL never restarts). `make up` pulls the images CI built and tested for the pushed commit — nothing is compiled on the host; `make up-build` builds locally when the registry is unavailable.
2. **App containers + external PostgreSQL**: set `DATABASE_URL` in `.env` to your RDS / external PG and run `make migrate && make up` (no local PG container started).
3. **Local host processes + container/external PostgreSQL**:
   ```bash
   make local-migrate   # optional: apply migrations via local venv
   make local-api       # uvicorn --reload on :31004 (rewrites @postgres:5432 -> 127.0.0.1:5433)
   make local-web       # next dev on :31003 proxying to :31004
   ```
   For isolated container hot-reload, run `make dev` / `make dev-down` (`running-man-dev`, isolated DB volume).

Verify API health: `curl http://127.0.0.1:31001/health` → `{"status":"ok"}`.

## Ports

All application ports stay in `31000–31099`: `31000` prod web (`next start`), `31001` prod API, `31003` dev web, `31004` dev API. PostgreSQL 18 + pgvector runs on `127.0.0.1:5433` (prod) / `5434` (dev).

## Architecture Overview

```
Intervals.icu / FIT / GPX / Strength Log / exercises-dataset
       │
       ▼
+------------------+      +-------------------------------+
| FastAPI (31001)  | ---> | PostgreSQL 18 + pgvector (5433) |
| presentation     |      | activity_summary, streams,    |
| application      |      | derived_metric_facts, goals,  |
| domain           |      | strength_*, contracts/v1      |
+--------+---------+      +-------------------------------+
         │ (same-origin rewrites /api/*, /auth/*, /webhooks/*)
         ▼
+---------------------------------------------------------+
| Next.js 16 Mobile-First Workbench (31000)                |
| 4-Tab IA (今日 · 训练[周历/月历/记录] · 分析 · 我的)      |
| + 活动详情 / 力量 / 目标 | ECharts TelemetryChart         |
+---------------------------------------------------------+
```

## Verification & Operations (`Makefile`)

```bash
make check          # fast static gate (<20s, parallel): ruff, mypy, layer boundaries, eslint, tsc, api:check, file-size, contracts, design, openapi
make test           # integration gate: Vitest + pytest in api-test container
make audit          # heavy pre-release audits: schema lifecycle drill + measurement gates
make test-api       # full pytest suite in api-test container against TEST_DATABASE_URL
make test-web       # Vitest unit & token scan tests (hex-ban, type-scale)
make jobs-run       # trigger sync scheduler, partition check, and stale audit
make release-manifest
```

## Key Paths

| Path | Purpose |
|---|---|
| `compose.db.yaml`, `compose.yaml`, `compose.test.yaml`, `compose.ci.yaml`, `compose.dev.yaml` | Decoupled DB, production apps, test runner, and overlays |
| `Makefile`, `scripts/run_local.sh`, `scripts/smoke_compose.sh` | Single task entry point, local runner, compose smoke probe |
| `apps/api/src/` | 4-layer FastAPI backend (`presentation` → `application` → `domain` → `infrastructure`) |
| `apps/api/scripts/` | `jobs.py` loop, `wait_for_db.py`, `auto_sync.py`, `maintain_database.py`, `seed_data.py` |
| `apps/web/app/`, `features/`, `shared/` | Next.js App Router, feature modules, Design System 4.0 primitives |
| `contracts/v1/`, `contracts/agent/v1/` | Machine-readable metric, grading, OpenAPI, and agent contracts |
| `docs/` | Documentation index (`docs/README.md`), deploy guide (`docs/deploy.md`), ADRs |
