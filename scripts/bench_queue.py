#!/usr/bin/env python3
"""Time queue wait, real chain and publication on the isolated test database.

No app or worker service is started. One scoped worker claims one synthetic
athlete only. The caller controls the deliberate enqueue-to-claim delay; this
is not an estimate of the live scheduler's polling latency.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import resource
import sys
from datetime import UTC, datetime
from pathlib import Path
from time import perf_counter
from typing import Any
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "apps/api/src"))

from bench_recompute_seed import connect, isolated_dsn, seed_athlete  # noqa: E402

from application.computation import queue_worker, service  # noqa: E402
from application.computation.invalidation import record_invalidation  # noqa: E402
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES  # noqa: E402
from infrastructure.auth.settings import settings  # noqa: E402
from infrastructure.db.pool import close_pool, get_pool, open_pool  # noqa: E402


async def run(dsn: str, wait_seconds: float) -> dict[str, object]:  # noqa: PLR0915
    athlete = uuid4()
    conn = await connect(dsn)
    original_chain = queue_worker.recompute_after_activity_change
    original_publish = service.publish_metric_results
    timings: dict[str, Any] = {"publish_statements_ms": []}

    async def chain(*args: Any, **kwargs: Any) -> Any:
        start = perf_counter()
        try:
            return await original_chain(*args, **kwargs)
        finally:
            timings["chain_ms"] = (perf_counter() - start) * 1000

    async def publish(conn: Any, run_id: Any) -> None:
        start = perf_counter()
        try:
            await original_publish(conn, run_id)
        finally:
            timings["publish_statements_ms"].append((perf_counter() - start) * 1000)

    verified = False
    try:
        row = await (await conn.execute("SELECT current_database() AS db")).fetchone()
        if row is None or row["db"] != "wind_runner_test":
            raise RuntimeError("not the isolated test database")
        verified = True
        settings.database_url = dsn
        await open_pool()
        await seed_athlete(conn, athlete, 2, datetime(2026, 1, 2, tzinfo=UTC))
        queue_worker.recompute_after_activity_change = chain
        service.publish_metric_results = publish
        async with get_pool().connection() as writer:
            await record_invalidation(writer, athlete, ACTIVITY_CHANGE_SCOPES, "bench:queue")
        await asyncio.sleep(wait_seconds)
        worker = queue_worker.RecomputeQueueWorker()
        job = await worker.repository.claim_next(athlete)
        if job is None:
            raise RuntimeError("synthetic job was not claimed")
        timing = await (await conn.execute(
            "SELECT EXTRACT(EPOCH FROM (claimed_at - requested_at)) * 1000 AS queue_wait_ms "
            "FROM activity_recompute_jobs WHERE athlete_id = %s", (athlete,),
        )).fetchone()
        await conn.commit()
        started = perf_counter()
        await worker._process(job)
        timings["worker_process_ms"] = (perf_counter() - started) * 1000
        status = await worker.repository.get_status(athlete)
        if status is None or status["status"] != "succeeded":
            raise RuntimeError(f"worker did not succeed: {status}")
        published = await (await conn.execute(
            "SELECT count(*) AS n FROM published_metric_results WHERE athlete_id = %s", (athlete,),
        )).fetchone()
        await conn.commit()
        timings.update(
            queue_wait_ms=float(timing["queue_wait_ms"]),
            published=int(published["n"]),
            process_peak_rss_mib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024,
            artificial_wait_ms=wait_seconds * 1000,
        )
        return timings
    finally:
        queue_worker.recompute_after_activity_change = original_chain
        service.publish_metric_results = original_publish
        await conn.rollback()
        if verified:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (athlete,))
            await conn.commit()
        await close_pool()
        await conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.environ.get("TEST_DATABASE_URL", ""))
    parser.add_argument("--confirm-isolated", action="store_true")
    parser.add_argument("--wait-seconds", type=float, default=0.1)
    args = parser.parse_args()
    max_wait_seconds = 2
    if not args.confirm_isolated or not 0 <= args.wait_seconds <= max_wait_seconds:
        parser.error("pass --confirm-isolated; wait must be between 0 and 2 seconds")
    result = asyncio.run(run(isolated_dsn(args.database_url), args.wait_seconds))
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
