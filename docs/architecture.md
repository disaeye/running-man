# Architecture

## Layered backend

```
+--------------------------------------------------+
| presentation                                      |
| FastAPI routers, auth dependencies, Pydantic IO   |
+------------------------+-------------------------+
                         |
+------------------------v-------------------------+
| application                                      |
| use cases: recompute load, calendar, auth flows   |
+------------------------+-------------------------+
                         |
+------------------------v-------------------------+
| domain                                           |
| pure rules: TSS, normalized power, PMC, ACWR, FTP |
+------------------------+-------------------------+
                         |
+------------------------v-------------------------+
| infrastructure                                   |
| psycopg repos, Intervals.icu clients, SQL schema  |
+--------------------------------------------------+
```

Rules:
- Domain has no database, HTTP, or framework dependency.
- Application coordinates domain functions and repository ports.
- Infrastructure owns SQL and external API details.
- Presentation converts HTTP/auth concerns into application calls.

## Data flow

```
Intervals.icu activities/wellness
        |
        v
backfill / webhook / import / Strava sync
        |
        v
activity_summary + activity_streams + health_wellness   ← 原始输入(源列只存原始值)
        |
        v
application.load.recompute()  (pmc_facts / activity_metric_facts)
        |
        v
derived_metric_facts  ← 唯一派生事实表(版本化,带 lineage)
        |
        +--> current_activity_facts / current_daily_facts 视图
        |         |
        |         +--> get_athlete_daily_facts / get_athlete_weekly_facts
        |         |        (聚合引擎:源输入指标 + 事实 + 健康,运动员本地日分桶)
        |         |
        +--> GET /api/v1/pmc?from=&to= --> Next.js PMC chart
        |
        +--> GET /api/v1/insights/readiness --> Today page
        |
        +--> POST /api/v1/athletes/me/auto-calculate --> Physiology estimation
        |
        +--> scripts/bench_pmc.py and reconcile_intervals_icu.py
```

**数据链契约(v9 收敛后,单一读路径)**:派生值只存在于 `derived_metric_facts`;`activity_summary` 源列只保留原始输入(如 `icu_ctl`、`source_training_load`);`current_*` 视图与 `get_athlete_*_facts` 函数是同一事实层的两种读法(视图=物化投影,函数=按运动员本地日分桶的聚合引擎),二者共享同一 `metric_key/unit` 注册表(`contracts/v1` 生成)。禁止在源列上新增派生值列。

## Persistence

Primary database is PostgreSQL/Supabase. SQLAlchemy models exist for Alembic
autogenerate, but runtime reads and writes use hand-written psycopg SQL.

Important tables:

| Table | Purpose |
|---|---|
| `athletes` | Auth identity and profile fields |
| `activity_summary` | Per-activity summary, TSS, IF, sport metadata |
| `activity_streams` | Time-series samples by activity |
| `health_wellness` | Daily wellness and Intervals.icu CTL reference |
| `training_calendar` | Planned workouts and events |
| `ftp_history` | FTP effective-date lookup |
| `derived_metric_facts` | 唯一派生事实表(TSS/CTL/ATL/TSB/ACWR 等,版本化带 lineage) |
| `current_daily_facts` / `current_activity_facts` | 事实投影视图,PMC/洞察统一读路径 |
| `webhook_events` | Idempotent external event ledger |
| `exercise_library` | Seeded strength exercises (20+ with Chinese names, muscle groups, instructions) |
| `workout_exercises` | Exercises within a strength training session (linked to `activity_summary`) |
| `workout_sets` | Individual sets: weight_kg, reps, rpe, estimated_1rm_kg |
| `goals` | Athlete goals (event/distance/time/consistency) |
| `milestones` | Goal milestones with target dates |
| `training_phases` | Training phase periods (base/build/peak/taper/recovery) |
| `user_integrations` | Data source connections (Intervals.icu, Strava) |
| `notifications` | User notification inbox |
| `plan_revisions` | Whole-plan snapshots per generation; `agent_draft_id` is the idempotency key for agent-committed drafts |
| `domain_events` | Outbound event ledger; transaction boundaries and exceptions are documented in [domain-events.md](domain-events.md) |

## Outbound domain events and agent draft commits

The data service records outbound events in `domain_events`; the complete
vocabulary is `contracts/agent/v1/events.yaml`. Most business events share the
transaction of their associated change, while `workout_synced` is recorded on a
separate connection after recomputation. See [domain-events.md](domain-events.md)
for all nine event types and transaction boundaries. The dispatcher sends to the
complete endpoint URL in `AGENT_INTERNAL_URL`, signs each request and retries
up to 20 times; if the URL or secret is unset it stays idle. `account_deleted`
has an empty payload and an identifier in `subject_id`, and is removed after
successful delivery. Agent consumption and deduplication remain planned.

The Python primitive for an approved plan change is `application/plan/draft_commit.py` (Agent-side draft ownership and confirmation are not implemented yet):
the revision row is inserted under the draft's unique id (a repeated commit
returns the first revision), every touched session is compared with the
baseline the athlete saw, and `domain/workout/proposal_rules.py` re-validates
the resulting week before `draft_changes.py` applies it. The rules share
`domain/workout/plan_constraints.py` with the generator, so a plan the
generator would never produce is also one the validator never accepts.

## New API routes (v0)

| Route | Method | Purpose |
|---|---|---|
| `/api/v1/athletes/me/physiology` | GET | Cached physiology snapshot (HRmax, LTHR, threshold pace) with 7-day staleness |
| `/api/v1/athletes/me/auto-calculate` | POST | Recalculate and persist physiology from activity data |

New `activity_summary` columns: `has_gps`, `has_hr`, `has_power`, `has_cadence` (BOOLEAN, default FALSE). These act as capability flags for data availability cards on the activity detail page. The schema automatically maps `None` → `False` via Pydantic field_validator.

A per-athlete GET response cache (5s TTL) sits in `middleware.py` as `GetResponseCacheMiddleware`. It caches successful GET responses scoped to `(app_id, path, query_string, access_token_subject)` and clears on any non-GET request or dependency override detection.
## Data health and quality flow

The settings data section reads two authenticated, versioned endpoints:

| Route | Method | Source of truth | Consumer |
|---|---|---|---|
| `/api/v1/data/health` | GET | `activity_summary`, `activity_streams`, `health_wellness`, `current_daily_facts`, athlete timezone | `useDataHealth` → sync status and health summary |
| `/api/v1/data/quality` | GET | the same coverage facts plus freshness rules in `application.data_quality` | `useDataQuality` → coverage meters and actionable issue list |

`data/health` executes its coverage queries in a fixed order and normalizes empty or
NULL aggregates to safe zero/empty values. `data/quality` reuses that health result
for coverage counts and runs rule checks in the same database connection, so the
frontend does not combine independently cached partial payloads. The frontend
validates both responses against generated Zod schemas, renders loading/error/empty
states explicitly, and invalidates both keys after a sync mutation.

## Technology stack

| Area | Technology | Notes |
|---|---|---|
| API | FastAPI, Pydantic | Authenticated JSON API on port 31001 |
| Domain | Python 3.12 | Pure functions for load math, physiology estimation |
| Physiology | Pure Python (stdlib only) | Tangent method KDE (HRmax), Dmax (LTHR), critical speed (threshold pace) |
| Database | PostgreSQL/Supabase | `TIMESTAMPTZ` for all timestamps |
| DB access | psycopg 3 | Raw SQL, dict rows in repos |
| Migrations | Alembic (Python) | Single authority in `apps/api/alembic/versions`; fresh-schema + lifecycle gates in `scripts/` |
| Web | Next.js 16, React 19 | App Router, Design System 4.0 (Mobile-First, default light / toggle dark), prod port 31000 |
| Charts | ECharts | Unified `TelemetryChart` (`useECharts`) for PMC, streams, trends, and projections |
| Tests | pytest, Vitest, Playwright | Backend unit, static token/contrast/file-size gates, cross-viewport E2E |
| Ops | shell + Python scripts | Backup, restore, archive, atomic deploy, benchmark |

## Performance path

PMC reads query `current_daily_facts` by `(athlete_id, day)` and return ordered rows.
`scripts/bench_pmc.py` measures that exact statement against a rolled-back
synthetic history, and only against the local `wind_runner_test` database
(`--confirm-isolated` plus `--database-url`; other targets are refused). It
reports P50/P95 and withholds P99 below 500 samples. The 2000 ms budget is a
release SLO, not a guarantee the script can verify on its own.

## Frontend structure

The Next.js app (`apps/web/`) uses Design System 4.0 organized by **feature** (no reverse dependencies from `shared/` to `features/`):

```
app/          Thin App Router entrypoints: / (今日), /training (周历|月历|记录),
              /activities/[id], /strength, /analysis, /goals, /me, /login, /register, /share/[token]
features/     Feature modules (components + hooks + lib):
              today, calendar, activity, analysis, pmc, performance, health,
              goals, plan, strength, data, profile, settings, auth, share
shared/       Cross-feature primitives:
              layout (AppShell, SidebarNav 216px PC / BottomTabBar 4 tabs Mobile),
              ui (Design System 4.0 primitives + TelemetryChart), lib, types, config, hooks
```

Path aliases (`tsconfig.json`): `@shared/*` → `./shared/*`, `@features/*` → `./features/*`.

Rules: `features/` depends on `shared/`, never the reverse. `app/` route files are thin assembly (`≤ 250` LOC across all source files). Navigation uses 4 primary Chinese native entries (`今日 /`, `训练 /training`, `分析 /analysis` [default `能力演进`], `我的 /me`), plus planning & immersive sub-pages (`/goals`, `/activities/[id]`, `/strength`).
