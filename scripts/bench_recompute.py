#!/usr/bin/env python3
"""Benchmark the recompute chain: N-activity history, then one more activity.

Runs the production ``recompute_after_activity_change`` unchanged and wraps its
stages from the outside to time each one, so the numbers describe the code that
ships rather than an approximation. Everything runs on the local
``wind_runner_test`` database (any other target is refused) and the seeded
athlete is deleted afterwards. Peak RSS is tracked against the ``jobs``
container's 256 MiB budget.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from time import perf_counter
from typing import Any
from uuid import uuid4

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(REPO / "apps" / "api" / "src"))


from bench_recompute_seed import (  # noqa: E402
    TEST_DB,
    AsyncConn,
    Chain,
    connect,
    isolated_dsn,
    published_counts,
    rss_peak_mib,
    seed_activity,
    seed_athlete,
)

from application.computation.orchestration import recompute_after_activity_change  # noqa: E402
from infrastructure.auth.settings import settings  # noqa: E402
from infrastructure.db.pool import close_pool, open_pool  # noqa: E402

MAX_ACTIVITIES = 2000
MAX_RUNS = 20
JOBS_MEM_BUDGET_MIB = 256
# ``activity_summary`` / ``activity_streams`` are monthly-partitioned on the test DB
# from 2025-01 through 2028-11, so the history must start inside that range.
HISTORY_START = datetime(2025, 1, 2, tzinfo=UTC)


async def run_chain(athlete: object, trigger: str) -> dict[str, object]:
    started = perf_counter()
    result = await recompute_after_activity_change(athlete, trigger)  # type: ignore[arg-type]
    return {
        "wall_ms": round((perf_counter() - started) * 1000, 1),
        "activity_load_status": result.activity_load.status,
        "pmc_status": result.pmc.status,
        "activity_load_rows": result.activity_load.rows_affected,
        "pmc_rows": result.pmc.rows_affected,
    }


async def timed_runs(
    conn: AsyncConn, athlete: object, activities: int, runs: int
) -> tuple[dict[str, object], list[dict[str, object]], dict[str, object], Chain]:
    chain = Chain()
    chain.install()
    try:
        cold = await run_chain(athlete, "bench-cold")
        warm = [await run_chain(athlete, "bench-warm") for _ in range(runs)]
        added_day = HISTORY_START + timedelta(days=activities)
        async with conn.cursor() as cur:
            await seed_activity(cur, athlete, added_day, f"bench-{athlete}-new", 11000, 152, 187)
        await conn.commit()
        added = await run_chain(athlete, "bench-one-more")
    finally:
        chain.restore()
    return cold, warm, added, chain


async def main_async(args: argparse.Namespace) -> int:
    dsn = isolated_dsn(args.database_url)
    athlete: Any = uuid4()
    report: dict[str, object] = {
        "database": TEST_DB, "activities": args.activities,
        "runs": args.runs, "jobs_budget_mib": JOBS_MEM_BUDGET_MIB,
    }
    conn = await connect(dsn)
    try:
        db_row = await (await conn.execute("SELECT current_database() AS db")).fetchone()
        if db_row is None or db_row["db"] != TEST_DB:
            raise SystemExit("connected database is not the isolated test database")
        # The chain opens its own pooled connections, so it cannot share this
        # connection's transaction. Point the app at the same database, seed,
        # run, and delete the athlete afterwards so nothing persists.
        settings.database_url = dsn
        await open_pool()
        try:
            await seed_athlete(conn, athlete, args.activities, HISTORY_START)
            # ``ru_maxrss`` is a high-water mark for the whole process, so the
            # seeding cost is captured separately from the chain's own cost.
            report["rss_after_seed_mib"] = round(rss_peak_mib(), 1)
            cold, warm, added, chain = await timed_runs(conn, athlete, args.activities, args.runs)
            async with conn.cursor() as cur:
                after_add = await published_counts(cur, athlete)
        finally:
            # A failed run leaves this transaction aborted, so roll back before
            # the cleanup DELETE or it would be refused and the row could linger.
            await conn.rollback()
            async with conn.cursor() as cur:
                await cur.execute("DELETE FROM athletes WHERE id = %s", (athlete,))
            await conn.commit()
            await close_pool()
    finally:
        await conn.close()

    peak = rss_peak_mib()
    stage_boundary_rss = max(
        (reading.rss_mib for readings in chain.readings.values() for reading in readings),
        default=0.0,
    )
    report.update(
        cold={**cold, **chain.summarize(0)},
        warm=[{**w, **chain.summarize(1 + i)} for i, w in enumerate(warm)],
        one_more={**added, **chain.summarize(1 + args.runs)},
        after_one_more=after_add,
        # Stage boundaries can miss spikes. Use the process high-water mark
        # (including seed and cleanup) as a conservative stop signal, not a
        # measurement of the jobs container's cgroup peak.
        stage_boundary_rss_mib=round(stage_boundary_rss, 1),
        process_peak_rss_mib=round(peak, 1),
        process_rss_within_jobs_reference=peak <= JOBS_MEM_BUDGET_MIB,
    )
    print(json.dumps(report, indent=2, default=str))
    return 0 if peak <= JOBS_MEM_BUDGET_MIB else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.environ.get("TEST_DATABASE_URL", ""))
    parser.add_argument("--activities", type=int, default=5)
    parser.add_argument("--runs", type=int, default=2, help="warm re-runs of the unchanged history")
    parser.add_argument("--confirm-isolated", action="store_true")
    args = parser.parse_args(argv)
    if not args.confirm_isolated or not 1 <= args.activities <= MAX_ACTIVITIES:
        parser.error(f"pass --confirm-isolated; --activities 1–{MAX_ACTIVITIES}")
    if not 1 <= args.runs <= MAX_RUNS:
        parser.error(f"--runs must be 1–{MAX_RUNS}")
    try:
        isolated_dsn(args.database_url)
    except ValueError as exc:
        parser.error(str(exc))
    return asyncio.run(main_async(args))


if __name__ == "__main__":
    raise SystemExit(main())
