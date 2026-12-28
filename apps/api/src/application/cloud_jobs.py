"""In-process & CLI orchestration for one-shot cloud scheduled work.

Runs inside the API process (via ``POST /internal/tick``) to avoid spawning a
third Python interpreter inside Railway's 512 MB container, and is also wrapped
by ``apps/api/scripts/cloud_jobs.py`` for manual one-shot CLI execution.
"""

from __future__ import annotations

import asyncio
import dataclasses
import os
import sys
from pathlib import Path
from typing import Literal

import httpx

from application.computation.queue_worker import RECOMPUTE_QUEUE
from application.events.dispatcher import (
    BATCH_SIZE,
    DomainEventDispatcher,
    dispatcher_from_settings,
)
from infrastructure.db.pool import (
    close_pool,
    close_sync_pool,
    get_pool,
    open_pool,
)

TickMode = Literal["sync", "daily"]

ADVISORY_LOCK_KEY = 731_902_411
MAX_RECOMPUTE_JOBS = 500
AGENT_TICK_TIMEOUT_SECONDS = 180.0
HTTP_OK_GATE = 500
HTTP_BAD_GATEWAY = 502
MAX_ATTEMPTS = 3
LAST_ATTEMPT = MAX_ATTEMPTS - 1
RETRY_SLEEP_SECONDS = 4.0
PARTITION_LOOKAHEAD_MONTHS = 24

_SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "scripts"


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
    scripts_dir = str(_SCRIPTS_DIR)
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    from db_maintenance import (  # type: ignore[import-not-found]  # noqa: PLC0415
        create_partitions,
        stale_audit,
    )

    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return {"status": "skipped"}
    partitions = create_partitions(url, PARTITION_LOOKAHEAD_MONTHS, False, None)
    stale = stale_audit(url, False)
    return {
        "partitions": {"status": partitions.status, **partitions.payload},
        "stale_audit": {"status": stale.status, **stale.payload},
    }


async def _execute_locked(
    mode: TickMode,
    dispatcher: DomainEventDispatcher,
) -> dict[str, object]:
    result: dict[str, object] = {"mode": mode}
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
        from application.marathons.sync_service import sync_if_stale  # noqa: PLC0415

        result["maintenance"] = await asyncio.to_thread(_run_maintenance)
        result["marathon_catalog"] = await sync_if_stale()
    agent_tick = await _tick_agent()
    result["agent_tick"] = agent_tick
    result["status"] = "error" if agent_tick.get("status") == "error" else "ok"
    return result


async def run_cloud_jobs(
    mode: TickMode,
    *,
    manage_pool: bool = False,
) -> dict[str, object]:
    """Execute one cloud tick cycle under a Postgres advisory lock."""
    if manage_pool:
        await open_pool()
    dispatcher = dispatcher_from_settings()
    try:
        pool = get_pool()
        async with pool.connection() as lock_conn:
            cursor = await lock_conn.execute(
                "SELECT pg_try_advisory_lock(%s) AS locked", (ADVISORY_LOCK_KEY,)
            )
            row = await cursor.fetchone()
            await lock_conn.commit()
            if not row or not row.get("locked"):
                return {"mode": mode, "status": "already_running"}
            try:
                return await _execute_locked(mode, dispatcher)
            finally:
                await lock_conn.execute("SELECT pg_advisory_unlock(%s)", (ADVISORY_LOCK_KEY,))
                await lock_conn.commit()
    finally:
        await dispatcher.aclose()
        if manage_pool:
            close_sync_pool()
            await close_pool()
