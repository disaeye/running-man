#!/usr/bin/env python3
"""One-shot scheduled work for the free-tier cloud deployment.

Run by ``POST /internal/tick`` (GitHub Actions cron) inside the API container.
Unlike ``scripts/jobs.py`` (the always-on compose scheduler) this process
finishes and exits:

* dispatch pending domain events to the agent (wakes it when asleep);
* drain the activity recompute queue;
* run due Intervals.icu syncs, then drain the events/recomputes they produced;
* in ``daily`` mode: create future partitions, audit stale computations, and
  trigger the agent's periodic jobs via its private ``/internal/tick``.

A Postgres advisory lock makes overlapping ticks a no-op.
"""

from __future__ import annotations

import argparse
import asyncio
import dataclasses
import json
import os
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

APP_DIR = Path(__file__).resolve().parents[1]
for _path in (APP_DIR, APP_DIR / "src"):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

import httpx  # noqa: E402

from application.computation.queue_worker import RECOMPUTE_QUEUE  # noqa: E402
from application.events.dispatcher import (  # noqa: E402
    BATCH_SIZE,
    DomainEventDispatcher,
    dispatcher_from_settings,
)
from infrastructure.db.pool import (  # noqa: E402
    close_pool,
    close_sync_pool,
    get_pool,
    open_pool,
)

ADVISORY_LOCK_KEY = 731_902_411
MAX_RECOMPUTE_JOBS = 500
AGENT_TICK_TIMEOUT_SECONDS = 180.0
HTTP_OK_GATE = 500
HTTP_BAD_GATEWAY = 502
MAX_ATTEMPTS = 3
LAST_ATTEMPT = MAX_ATTEMPTS - 1
RETRY_SLEEP_SECONDS = 4.0


async def _dispatch_pending(dispatcher: DomainEventDispatcher, max_batches: int = 40) -> int:
    delivered = 0
    for _ in range(max_batches):
        count = await dispatcher.dispatch_once()
        delivered += count
        if count < BATCH_SIZE:
            break
    return delivered


async def _wake_agent(client: httpx.AsyncClient, base_url: str) -> bool:
    url = f"{base_url.rstrip('/')}/health"
    for attempt in range(MAX_ATTEMPTS):
        try:
            response = await client.get(url)
            if response.status_code < HTTP_OK_GATE:
                return True
        except httpx.HTTPError:
            pass
        if attempt < LAST_ATTEMPT:
            await asyncio.sleep(RETRY_SLEEP_SECONDS)
    return False


async def _tick_agent() -> dict[str, object]:
    base_url = os.environ.get("AGENT_API_URL", "").strip()
    secret = os.environ.get("AGENT_EVENTS_SECRET", "").strip()
    if not base_url or not secret:
        return {"status": "skipped"}
    timeout = httpx.Timeout(AGENT_TICK_TIMEOUT_SECONDS, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
        await _wake_agent(client, base_url)
        url = f"{base_url.rstrip('/')}/internal/tick"
        for attempt in range(MAX_ATTEMPTS):
            try:
                response = await client.post(url, headers={"X-Agent-Events-Secret": secret})
                if response.status_code == HTTP_BAD_GATEWAY:
                    await asyncio.sleep(RETRY_SLEEP_SECONDS)
                    continue
                body: object
                try:
                    body = response.json()
                except ValueError:
                    body = response.text[:300]
                return {"status": response.status_code, "body": body}
            except httpx.HTTPError as error:
                if attempt == LAST_ATTEMPT:
                    return {"status": "error", "error": str(error)[:300]}
                await asyncio.sleep(RETRY_SLEEP_SECONDS)
    return {"status": "error", "error": "unreachable"}


def _run_maintenance() -> dict[str, object]:
    from db_maintenance import (  # type: ignore[import-not-found]  # noqa: PLC0415
        create_partitions,
        stale_audit,
    )

    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return {"status": "skipped"}
    partitions = create_partitions(url, 24, False, None)
    stale = stale_audit(url, False)
    return {
        "partitions": {"status": partitions.status, **partitions.payload},
        "stale_audit": {"status": stale.status, **stale.payload},
    }


def _write_tick_result(result: dict[str, object]) -> None:
    target = os.environ.get("CLOUD_TICK_RESULT_PATH", "").strip()
    if not target:
        return
    destination = Path(target)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile("w", encoding="utf-8", dir=destination.parent, delete=False) as tmp:
        json.dump(result, tmp, default=str, ensure_ascii=False)
        tmp.flush()
        os.fsync(tmp.fileno())
        temp_path = Path(tmp.name)
    temp_path.replace(destination)


async def _run(mode: str) -> dict[str, object]:
    await open_pool()
    pool = get_pool()
    result: dict[str, object] = {"mode": mode}
    dispatcher = dispatcher_from_settings()
    async with pool.connection() as lock_conn:
        cursor = await lock_conn.execute(
            "SELECT pg_try_advisory_lock(%s) AS locked", (ADVISORY_LOCK_KEY,)
        )
        row = await cursor.fetchone()
        await lock_conn.commit()
        if not row or not row.get("locked"):
            return {"mode": mode, "status": "already_running"}
        try:
            result["events"] = await _dispatch_pending(dispatcher)
            result["recompute"] = await RECOMPUTE_QUEUE.drain(max_jobs=MAX_RECOMPUTE_JOBS)
            if mode in ("sync", "daily"):
                from application.integrations.scheduler import run_due_syncs  # noqa: PLC0415

                report = await run_due_syncs()
                if dataclasses.is_dataclass(report):
                    result["sync"] = dataclasses.asdict(report)
                else:
                    result["sync"] = str(report)
                result["events_after_sync"] = await _dispatch_pending(dispatcher)
                result["recompute_after_sync"] = await RECOMPUTE_QUEUE.drain(
                    max_jobs=MAX_RECOMPUTE_JOBS
                )
            if mode == "daily":
                result["maintenance"] = _run_maintenance()
            result["agent_tick"] = await _tick_agent()
            agent_tick = result["agent_tick"]
            if isinstance(agent_tick, dict) and agent_tick.get("status") == "error":
                result["status"] = "error"
            else:
                result["status"] = "ok"
        finally:
            await dispatcher.aclose()
            await lock_conn.execute("SELECT pg_advisory_unlock(%s)", (ADVISORY_LOCK_KEY,))
            await lock_conn.commit()
    return result


async def _main(mode: str) -> int:
    result: dict[str, object]
    exit_code = 0
    try:
        result = await _run(mode)
    except Exception as error:
        result = {"mode": mode, "status": "error", "error": str(error)[:500]}
        exit_code = 1
    finally:
        close_sync_pool()
        await close_pool()
    try:
        _write_tick_result(result)
    except OSError:
        print("cloud_jobs: failed to persist tick result", file=sys.stderr, flush=True)
        exit_code = 1
    print("cloud_jobs: " + json.dumps(result, default=str, ensure_ascii=False), flush=True)
    return exit_code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="One-shot cloud scheduled work")
    parser.add_argument("--mode", choices=("sync", "daily"), default="sync")
    args = parser.parse_args(argv)
    return asyncio.run(_main(args.mode))


if __name__ == "__main__":
    raise SystemExit(main())
