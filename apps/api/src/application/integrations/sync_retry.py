"""Retry one error type of a sync job, item by item.

A finished job keeps the failures of each phase, tagged by kind. Retrying a
kind runs only the items that failed in that phase, so a FIT download that
timed out does not re-download every activity, and a weather lookup that
failed does not touch streams at all.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

import anyio
import httpx
import psycopg
from anyio.to_thread import run_sync as run_sync_in_worker_thread

from application.computation.invalidation import record_invalidation_sync
from application.integrations import sync_job_lock
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_sync_pool
from infrastructure.integrations.intervals.client import IntervalsClient
from infrastructure.integrations.intervals.sync import sync_activity_streams
from infrastructure.integrations.intervals.sync_intervals import sync_activity_intervals
from infrastructure.repositories.sync_jobs import SyncJobRepo
from infrastructure.weather.service import activities_without_weather, fetch_for_activity

SyncRetryKind = Literal["streams", "intervals", "weather"]


@dataclass(frozen=True, slots=True)
class RetryOutcome:
    kind: SyncRetryKind
    retried: int
    failed: int


class UnknownSyncJobError(LookupError):
    """No job of that source belongs to the athlete."""


def failed_activities(
    job: dict[str, object], kind: SyncRetryKind, activity_id: str | None
) -> list[str]:
    """The activities a job's stored errors name for one kind, optionally one of them."""
    errors = job.get("errors")
    items = errors if isinstance(errors, list) else []
    targets = {
        str(error["activity_id"])
        for error in items
        if isinstance(error, dict)
        and error.get("kind") == kind
        and error.get("activity_id") is not None
        and (activity_id is None or str(error["activity_id"]) == activity_id)
    }
    return sorted(targets)


async def retry_job_errors(
    athlete_id: UUID,
    source: str,
    job_id: UUID,
    kind: SyncRetryKind,
    activity_id: str | None,
    credentials: dict[str, object],
) -> RetryOutcome:
    job = await SyncJobRepo().get(athlete_id, job_id)
    if job is None or str(job.get("source")) != source:
        raise UnknownSyncJobError(f"sync job {job_id} not found for source {source}")
    targets = failed_activities(job, kind, activity_id)
    if not targets:
        return RetryOutcome(kind, 0, 0)
    return await run_sync_in_worker_thread(
        _retry_sync, athlete_id, source, kind, targets, credentials
    )


def _retry_sync(
    athlete_id: UUID,
    source: str,
    kind: SyncRetryKind,
    targets: list[str],
    credentials: dict[str, object],
) -> RetryOutcome:
    return anyio.run(_retry, athlete_id, source, kind, targets, credentials)


async def _retry(
    athlete_id: UUID,
    source: str,
    kind: SyncRetryKind,
    targets: list[str],
    credentials: dict[str, object],
) -> RetryOutcome:
    with get_sync_pool().connection() as conn:
        # Item retries write the same rows a running job does: share its lock.
        sync_job_lock.acquire(conn, athlete_id, source)
        try:
            if kind == "weather":
                retried, failed = _retry_weather(conn, athlete_id, targets)
            else:
                async with IntervalsClient(
                    api_key=str(credentials["api_key"]),
                    athlete_id=str(credentials["athlete_id"]),
                ) as client:
                    retried, failed = await _retry_provider(conn, athlete_id, kind, targets, client)
            if retried:
                record_invalidation_sync(
                    conn, athlete_id, ACTIVITY_CHANGE_SCOPES, f"sync:retry:{kind}"
                )
            conn.commit()
        finally:
            sync_job_lock.release(conn, athlete_id, source)
    return RetryOutcome(kind, retried, failed)


async def _retry_provider(
    conn: psycopg.Connection,
    athlete_id: UUID,
    kind: SyncRetryKind,
    targets: list[str],
    client: IntervalsClient,
) -> tuple[int, int]:
    if kind == "streams":
        streams = await sync_activity_streams(str(athlete_id), client, conn, targets, force=True)
        return len(targets) - len(streams.errors), len(streams.errors)
    intervals = await sync_activity_intervals(str(athlete_id), client, conn, targets)
    return intervals.fetched, len(intervals.errors)


def _retry_weather(
    conn: psycopg.Connection, athlete_id: UUID, targets: list[str]
) -> tuple[int, int]:
    wanted = set(targets)
    rows = [
        row
        for row in activities_without_weather(conn, athlete_id)
        if str(row.get("activity_id")) in wanted
    ]
    retried = failed = 0
    with httpx.Client() as client:
        for row in rows:
            result = fetch_for_activity(conn, row, client)
            if result.error is not None:
                failed += 1
            elif result.written:
                retried += 1
    return retried, failed
