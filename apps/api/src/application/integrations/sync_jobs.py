"""Durable sync jobs.

A triggered sync is one row in ``integration_sync_jobs``. The row, not an
in-process flag, is the state: it carries the window range, the per-window
progress counters, the heartbeat and the cancel request. ``execute_job`` runs
the phases in a worker thread, commits after every window and every few stream
downloads, and writes the terminal state itself — so a restart leaves a job the
startup sweep can fail with a reason, instead of a ``running`` flag that blocks
every later trigger.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date
from time import monotonic
from uuid import UUID

import anyio
from anyio.to_thread import run_sync as run_sync_in_worker_thread
from psycopg import Connection

from application.computation.invalidation import record_invalidation_sync
from application.integrations import sync_job_lock
from application.integrations.sync_job_details import finish_job_detail, running_detail
from application.integrations.sync_job_phases import SyncCancelledError, run_phases
from application.integrations.sync_job_support import ConnectionReplacedError, JobRetiredError
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_sync_pool
from infrastructure.integrations.intervals.client import IntervalsClient
from infrastructure.integrations.intervals.sync import sync_activity_streams
from infrastructure.repositories import sync_jobs
from infrastructure.repositories.integrations import UserIntegrationRepo

logger = logging.getLogger(__name__)

RETIRED_MESSAGE = "同步任务已被清扫终止，由新的同步任务继续"


class StreamFetchError(Exception):
    """One activity's FIT download failed, reported back to the retry endpoint."""


@dataclass(frozen=True, slots=True)
class JobOutcome:
    status: str
    error: str | None
    detail: dict[str, object]
    # A job from a replaced connection ends without writing the integration row.
    superseded: bool = False


async def create_sync_job(
    athlete_id: UUID,
    source: str,
    kind: str,
    trigger: str,
    window_start: date | None = None,
    window_end: date | None = None,
) -> dict[str, object]:
    """Insert a queued job. Raises ``UniqueViolation`` when one is already active."""
    repo = sync_jobs.SyncJobRepo()
    return await repo.create(athlete_id, source, kind, trigger, window_start, window_end, 0)


async def retire_abandoned_jobs() -> int:
    """Fail every job left active by a previous process, at startup."""
    rows = await sync_jobs.SyncJobRepo().sweep_abandoned()
    if rows:
        logger.warning("启动清扫：%d 个同步任务被标记为中断", len(rows))
    return len(rows)


async def run_sync_job(
    job_id: UUID,
    athlete_id: UUID,
    source: str,
    credentials: dict[str, object],
) -> JobOutcome:
    """Run one job to a terminal state and mirror the result onto the integration row."""
    repo = UserIntegrationRepo()
    started_at = monotonic()
    await repo.update_sync_status(
        athlete_id, source, "running", None, running_detail(started_at, job_id)
    )
    outcome = await run_sync_in_worker_thread(execute_job, job_id, credentials)
    if not outcome.superseded:
        await repo.update_sync_status(
            athlete_id, source, outcome.status, outcome.error, outcome.detail
        )
    else:
        # The marker names this job: the row stops saying "running", so the
        # scheduler sees the athlete again, while a job of the new connection is untouched.
        await repo.clear_running(athlete_id, source, job_id, outcome.error)
    return outcome


async def refetch_activity_streams(
    athlete_id: UUID, activity_id: str, credentials: dict[str, object]
) -> int:
    """Re-download one activity's streams, overwriting whatever is stored."""
    return await run_sync_in_worker_thread(
        _refetch_streams_sync, athlete_id, activity_id, credentials
    )


def _refetch_streams_sync(
    athlete_id: UUID, activity_id: str, credentials: dict[str, object]
) -> int:
    return anyio.run(_refetch_streams, athlete_id, activity_id, credentials)


async def _refetch_streams(
    athlete_id: UUID, activity_id: str, credentials: dict[str, object]
) -> int:
    with get_sync_pool().connection() as conn:
        async with IntervalsClient(
            api_key=str(credentials["api_key"]),
            athlete_id=str(credentials["athlete_id"]),
        ) as client:
            result = await sync_activity_streams(
                str(athlete_id), client, conn, [activity_id], force=True
            )
        if result.errors:
            conn.rollback()
            raise StreamFetchError(result.errors[0].message)
        record_invalidation_sync(conn, athlete_id, ACTIVITY_CHANGE_SCOPES, "sync:streams")
        conn.commit()
    return result.inserted


def execute_job(job_id: UUID, credentials: dict[str, object]) -> JobOutcome:
    """Synchronous entry point for the worker thread."""
    return anyio.run(_execute_job, job_id, credentials)


async def _execute_job(job_id: UUID, credentials: dict[str, object]) -> JobOutcome:
    with get_sync_pool().connection() as conn:
        job = sync_jobs.load_job(conn, job_id)
        started_at = monotonic()
        if not sync_jobs.mark_running(conn, job_id):
            # A sweep retired the job before this executor started: it is not ours.
            conn.rollback()
            detail = running_detail(started_at, job_id)
            return JobOutcome("failed", RETIRED_MESSAGE, detail, superseded=True)
        conn.commit()
        athlete_id, source = UUID(str(job["athlete_id"])), str(job["source"])
        locked = False
        try:
            sync_job_lock.acquire(conn, athlete_id, source)
            locked = True
            return await _run_owned_job(conn, job, credentials, started_at)
        except sync_job_lock.ExecutorBusyError:
            conn.rollback()
            detail = finish_job_detail(
                conn, job_id, "failed", sync_job_lock.BUSY_MESSAGE, [], started_at
            )
            return JobOutcome("failed", sync_job_lock.BUSY_MESSAGE, detail)
        finally:
            if locked:
                sync_job_lock.release(conn, athlete_id, source)


async def _run_owned_job(
    conn: Connection, job: dict[str, object], credentials: dict[str, object], started_at: float
) -> JobOutcome:
    job_id = UUID(str(job["id"]))
    errors: list[dict[str, object]] = []
    try:
        try:
            async with IntervalsClient(
                api_key=str(credentials["api_key"]),
                athlete_id=str(credentials["athlete_id"]),
            ) as client:
                await run_phases(conn, job, client, errors)
        except JobRetiredError:
            raise
        except SyncCancelledError:
            conn.rollback()
            detail = finish_job_detail(conn, job_id, "cancelled", "已取消", errors, started_at)
            return JobOutcome(status="cancelled", error="已取消", detail=detail)
        except ConnectionReplacedError:
            conn.rollback()
            reason = "连接已更换，旧连接的任务终止"
            detail = finish_job_detail(conn, job_id, "cancelled", reason, errors, started_at)
            return JobOutcome(status="cancelled", error=reason, detail=detail, superseded=True)
        except Exception as error:
            conn.rollback()
            message = f"{type(error).__name__}: {error}"
            logger.exception("同步任务失败 job=%s", job_id)
            detail = finish_job_detail(conn, job_id, "failed", message, errors, started_at)
            return JobOutcome(status="failed", error=message, detail=detail)
        # Item-level failures do not undo the phases that completed.
        status = "partial" if errors else "success"
        detail = finish_job_detail(conn, job_id, status, None, errors, started_at)
        return JobOutcome(status=status, error=None, detail=detail)
    except JobRetiredError:
        # The sweep already wrote the terminal state; a replacement may own the next run.
        conn.rollback()
        detail = running_detail(started_at, job_id)
        return JobOutcome("failed", RETIRED_MESSAGE, detail, superseded=True)
