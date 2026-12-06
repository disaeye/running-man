# Running Man

Personal running and strength training workbench for Intervals.icu activity sync, training load (PMC), structured scheduling, physiology estimation, and race preparation.

## Quickstart

Prerequisites: PostgreSQL 18 + pgvector (`infra/docker/compose.yaml`, loopback `5433`), Python 3.12+, Node.js 22+ (via nvm).

```bash
# Backend (port 31004 dev)
cd apps/api
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
uvicorn main:app --reload --port 31004

# Frontend (port 31003 dev)
cd apps/web
cp .env.example .env.local
npm install
npm run dev
```

Verify API health: `curl http://localhost:31001/health` → `{"status":"ok"}`.

## Ports

All bound ports stay in `31000–31099`: `31000` prod web (`next start`), `31001` prod API, `31002` Playwright gate web (`.next-gate`), `31003` dev web, `31004` dev API.

## Architecture overview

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
         │ (same-origin rewrites /api/*, /auth/*)
         ▼
+---------------------------------------------------------+
| Next.js 16 Mobile-First Workbench (31000)                |
| 4 + 1 IA (我的 · 训练[周历/月历/记录] · 分析 · 目标 + 设置) |
| + 活动详情 / 力量工作台 | ECharts TelemetryChart         |
+---------------------------------------------------------+
```

> **Production deployment**: Run `scripts/deploy-web.sh` for atomic Next.js rebuild & restart under `running-man-web.service` (see `CLAUDE.md` and `docs/operations.md`).

## Development & validation commands

```bash
# Unified quality gates (web lint/tsc/vitest/size, api ruff/mypy/pytest, contracts, Playwright)
python3 scripts/run_gates.py
python3 scripts/run_gates.py e2e-full

# Data operations
./scripts/backup.sh
./scripts/restore.sh backups/<file>.sql
python scripts/verify_restore.py "$DATABASE_URL" "$TEST_DATABASE_URL"
python scripts/bench_pmc.py
python scripts/reconcile_intervals_icu.py --athlete-id <uuid> --days 90
```

## Key paths

| Path | Purpose |
|---|---|
| `apps/api/src/domain/load/` | TSS, CTL, ATL, TSB, ACWR pure math |
| `apps/api/src/domain/physiology/` | HRmax, LTHR, threshold pace estimation (pure Python) |
| `apps/api/src/infrastructure/integrations/` | Intervals.icu API client & sync |
| `apps/api/src/infrastructure/parsing/` | FIT/GPX/TCX parsers and writers |
| `apps/web/app/` | Next.js App Router pages (`4+1` IA + detail, strength, share, auth) |
| `apps/web/features/` | Feature modules (today, calendar, activity, strength, analysis, pmc, goals, profile, settings, data, auth) |
| `apps/web/shared/layout/` | Mobile-First AppShell (`SidebarNav` PC `216px` + native header & icon `BottomTabBar`) |
| `apps/web/shared/ui/` | Mist Violet & Clear Horizon primitives (`Card`, `ReadinessArcGauge`, `StatStrip`, `LinearGauge`, `TelemetryChart`, ...) |
| `apps/web/shared/lib/chart-tokens.ts` | Runtime OKLCH-to-hex reader for Mist Violet × Sky Blue × Warm Apricot light & obsidian dark themes |
| `apps/web/shared/config/nav-config.ts` | Single source of truth for `4 + 1` athlete-centric navigation |
| `apps/web/DESIGN.md` | Normative Design System 4.0 token, mobile-first & layout contract |
| `apps/api/src/application/events/` | Outbound domain events: written in `domain_events` with the change, dispatched to the agent when configured |
| `apps/api/src/application/plan/draft_commit.py` | Athlete-approved plan drafts: idempotent commit, baseline check, re-validation |
| `apps/api/src/domain/workout/proposal_rules.py` | Deterministic review of a proposed week (shared constraints with the generator) |
| `contracts/agent/v1/` | Agent event contract, rendered by `scripts/generate_agent_contract.py` |
| `docs/agent/`, `docs/adr/` | Agent adaptation plan and decision records |
| `scripts/` | Gates (`run_gates.py`), atomic deploy (`deploy-web.sh`), backup & benchmarks |

See `docs/architecture.md`, `docs/api-versioning.md`, `docs/clean-code.md`, `docs/operations.md`, and `docs/product-gap-analysis.md`.
