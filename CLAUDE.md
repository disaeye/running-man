# CLAUDE.md — AI Agent Guide

> This file gives any AI agent the context needed to work effectively in this project.
> For human-facing docs, see [README.md](README.md) and [docs/](docs/).

## Public access topology

```
Browser → https://running.532333.xyz → openresty
   ├── /api/*  /auth/*  /webhooks/*  →  127.0.0.1:31001  (FastAPI)
   └── /*                           →  127.0.0.1:31000  (Next.js `next start`)
```

Systemd user units: `running-man-api.service` (31001), `running-man-web.service` (31000).
All project ports stay within `31000–31099`: `31000` prod web, `31001` prod API, `31002` gate E2E web, `31003` dev web, `31004` dev API. The database sits outside that range: PostgreSQL on `127.0.0.1:5433` (compose); the old 1Panel container on `5432` stays untouched until retired.

```bash
systemctl --user status  running-man-api.service running-man-web.service
systemctl --user restart running-man-web.service    # only after scripts/deploy-web.sh
journalctl --user -u running-man-api.service -f
```

**Same-origin auth**: `apps/web/next.config.js` rewrites `/api/*`, `/auth/*`, `/webhooks/*` to FastAPI (`API_URL` in `apps/web/.env`) so HttpOnly cookies work without CORS.

Key rules:
- **Production must use `next start`, never `next dev`.** WebSocket HMR fails behind CDN.
- **Kill local Next.js by port, never by name.** Never `pkill -f "next-server"`; use `node apps/web/scripts/kill-port.mjs <port>`.
- **Python 3.12.15** via pyenv (`.python-version`); sync backend with `uv sync --frozen --extra dev --all-groups`.
- **PostgreSQL 18 + pgvector** runs from `infra/docker/compose.yaml` on `127.0.0.1:5433`: `sudo docker compose -f infra/docker/compose.yaml --env-file infra/docker/.env up -d`. Never modify the old 1Panel container; moving databases is `python3 scripts/postgres_migrate.py` (`docs/postgres-migration.md`). Test DB is `wind_runner_test` (`TEST_DATABASE_URL` or derived by `apps/api/testsupport.py`). The host has no PostgreSQL client tools: dump/restore go through the containers. alembic falls back to `apps/api/.env` (= production); inside pytest that fallback is refused, tests must pass `DATABASE_URL` = test DSN.
- **Never install system packages, create DBs/roles, or start unmanaged services without asking.**

## Critical deployment rule

**Never run default `npm run build` in `apps/web` against a running production server.** `next start` reads its chunk manifest once at boot; overwriting `.next` breaks live `/_next/static/*` assets. Always use:

```bash
scripts/deploy-web.sh          # atomic build in .next-build, swap, restart, asset check
scripts/deploy-web.sh --check  # probe live service
```

Gates build separately into `.next-gate`.

## Architecture & backend

Backend layers in `apps/api/src/`: `presentation` → `application` → `domain` (pure Python math for TSS/PMC/physiology) → `infrastructure` (raw psycopg SQL, FIT/GPX/TCX parsers, `intervals/` client). Legacy `strava/` integration is deprecated.

Agent groundwork (no agent service runs yet; see `docs/agent/`): `application/events/` records outbound domain events in `domain_events` (same transaction as the change) and a dispatcher hands them to an agent only when `AGENT_INTERNAL_URL` is set. `application/plan/draft_commit.py` commits an athlete-approved plan draft exactly once (`plan_revisions.agent_draft_id`), only on an unchanged baseline, and only after `domain/workout/proposal_rules.py` re-validates it. The vocabulary lives in `contracts/agent/v1/` and is rendered by `scripts/generate_agent_contract.py`.

## Frontend code structure (Design System 4.0)

`apps/web/` is organized by feature with clean unidirectional dependencies (`features/` → `shared/`, never reverse; `app/` routes are thin assembly):

```
apps/web/
  app/                 # App Router: / (今日), /training (周历|月历|记录), /activities/[id], /strength, /analysis, /goals, /me, /login, /share/[token]
  features/            # Colocated domain UI/hooks/lib (today, calendar, activity, strength, analysis, pmc, performance, health, goals, plan, data, profile, settings, auth)
  shared/              # Cross-feature primitives:
    layout/            # AppShell, SidebarNav (PC >=1024px 216px), BottomTabBar (<1024px 4 native tabs)
    ui/                # Standard telemetry primitives (Card, ReadinessArcGauge, StatStrip, LinearGauge, DataTable, TelemetryChart, ...)
    lib/               # api, auth, swr-provider, format, chart-tokens, chart-preset, metric-zone, training-day
    config/            # nav-config (4 tabs + immersive hiding), canonical-routes, sport-config, terms, generated/
    hooks/             # useECharts, useChartConfig
```

Aliases: `@shared/*` → `./shared/*`, `@features/*` → `./features/*` (prefer explicit aliases over `@/*`).

## Key conventions

- **Navigation (4-Tab Chinese Native IA)**: 4 primary tabs in `apps/web/shared/config/nav-config.ts`: `今日 (/)` (Mobile-First cockpit: VDOT ticker + above-fold readiness & prescription, followed by 4-distance table, 5-pillar profile, race goal), `训练 (/training)` (with inline `周历 | 月历 | 记录`), `分析 (/analysis)` (defaults to `能力演进`), `我的 (/me)` (integrated profile, physiology, sync, gear, and preferences). Secondary routes (`/activities/[id]`, `/strength`) keep `训练` active and hide the bottom bar on mobile; `/goals` integrates with header & training entry points. Legacy `/settings` & `/profile` redirect to `/me`; `/calendar` → `/training`.
- **Responsive shell (Mobile-First)**: Mobile/App (`< 1024px`) prioritizes today readiness (`240°` arc), `2×2` personal corridors, and workout CTA above the fold under a merged native header with bottom icon tabs (`≥ 44px` touch targets); PC (`≥ 1024px`) mounts left fixed `SidebarNav` (`216px`) + `12`-column `max-w-[1320px]` canvas (`7:5` + `8:4` rows).
- **Design System 4.0**: `apps/web/DESIGN.md` & `apps/web/app/globals.css`. **Mist Violet & Clear Horizon (`1 Brand + 2 Semantics`, Zero Green)**: calm cloud-gray light canvas (`#F5F6FA`) / deep obsidian dark (`#0B0B0F`), restrained Mist Violet primary (`#645C8F` / dark `#A39BC9` & `#6A6196`), Clear Sky Blue positive/recovery (`#2884C4` / dark `#60B2EE`), and Warm Apricot warning/bottleneck (`#D47F24` / dark `#F0AD59`) with 3-step tinted micro-surfaces. All charts unify onto ECharts `TelemetryChart`.
- **Quality gates**: no file `> 250` LOC (`scripts/lint_file_size.py`); all sport labels via `getSportConfig()`; metric semantics via `zoneFor()`; `check_design_tokens.py`, `check_web_tokens.py`, `check_contrast.py`, `hex-ban.test.ts`, and `type-scale.test.ts` must stay green.
- **Strength**: `exercises-dataset` (1,300+ exercises with optional cached media) imported via `/api/v1/strength/exercises-dataset/*`, cold/hot catalog search + single-transaction workout logging under `/strength`.

## Environment variables & common commands

`apps/api/.env`: `DATABASE_URL`, `JWT_SECRET`, `WEBHOOK_SECRET`; optional `AGENT_INTERNAL_URL` + `AGENT_EVENTS_SECRET` (empty = the domain-event dispatcher stays idle). `apps/web/.env`: `API_URL` (`http://127.0.0.1:31001`).

```bash
python3 scripts/run_gates.py            # fast gates + contract + @smoke e2e
python3 scripts/run_gates.py e2e-full   # full Playwright suite
python3 scripts/run_gates.py --no-cache # force full rerun
```
