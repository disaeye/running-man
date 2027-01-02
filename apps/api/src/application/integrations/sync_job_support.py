"""Shared support for durable sync job phases.

Progress reporting, cancellation checks, the weather backfill and the stream
progress reporter live here so the phase orchestrator stays small. The
cancellation error is raised at phase boundaries and caught by the executor.
"""

from __future__ import annotations

import asyncio
from datetime import date
from uuid import UUID

import httpx
from psycopg import Connection

from application.computation.invalidation import record_invalidation_sync
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES, DerivedScope
from infrastructure.repositories import sync_jobs
from infrastructure.repositories.sync_jobs_types import (
    JobProgress,
    athlete_id_of,
    job_id_of,
)
from infrastructure.weather.service import (
    activities_without_weather,
    fetch_observation_async,
    position_from_activity,
    store_observation,
)

STREAM_PROGRESS_EVERY = 5


class SyncCancelledError(Exception):
    """Raised at a phase boundary after the athlete asked to stop the job."""


class ConnectionReplacedError(Exception):
    """Raised at a phase boundary after the connection was connected again."""


class JobRetiredError(Exception):
    """Raised at a checkpoint after a sweep retired the job or another executor owns it."""


class Heartbeat:
    """Report progress every ``every`` items so a long phase is not mistaken for dead."""

    def __init__(self, conn: Connection, job_id: UUID, phase: str, every: int = 20) -> None:
        self._conn = conn
        self._job_id = job_id
        self._phase = phase
        self._every = every
        self._seen = 0

    def __call__(self, *_item: object) -> None:
        self._seen += 1
        if self._seen % self._every == 0:
            progress(self._conn, self._job_id, JobProgress(phase=self._phase))


def progress(
    conn: Connection,
    job_id: UUID,
    value: JobProgress,
    *,
    athlete_id: str | None = None,
    scopes: frozenset[DerivedScope] = ACTIVITY_CHANGE_SCOPES,
) -> None:
    if not sync_jobs.update_progress(conn, job_id, value):
        # A sweep retired this job: record nothing more; the executor rolls back.
        raise JobRetiredError()
    if athlete_id is not None:
        record_invalidation_sync(conn, UUID(athlete_id), scopes, "sync")
    conn.commit()
    if sync_jobs.is_cancel_requested(conn, job_id):
        raise SyncCancelledError()
    if sync_jobs.connection_replaced(conn, job_id):
        raise ConnectionReplacedError()


def set_job_window(conn: Connection, job_id: UUID, start: date, end: date) -> None:
    """Persist a window discovered at runtime so later phases cover the same range."""
    with conn.cursor() as cur:
        _ = cur.execute(
            "UPDATE integration_sync_jobs SET window_start = %s, window_end = %s WHERE id = %s",
            (start, end, job_id),
        )
    conn.commit()


class StreamReporter:
    def __init__(self, conn: Connection, job_id: UUID, athlete_id: str) -> None:
        self._conn = conn
        self._job_id = job_id
        self._athlete_id = athlete_id
        self._seen = 0
        self._pending = 0

    def __call__(self, activity_id: str, inserted: int) -> None:
        _ = activity_id
        self._seen += 1
        self._pending += inserted
        if inserted == 0 and self._seen % STREAM_PROGRESS_EVERY != 0:
            return
        progress(
            self._conn,
            self._job_id,
            JobProgress(phase="streams", streams_inserted=self._pending),
            # Incremental sync can have uncommitted summaries and ghost deletes
            # before this first stream checkpoint, even if no stream was added.
            athlete_id=self._athlete_id,
        )
        self._pending = 0


_WEATHER_CONCURRENCY = 6
_INCREMENTAL_WEATHER_LIMIT = 24


async def run_weather_phase(
    conn: Connection, job: dict[str, object], errors: list[dict[str, object]]
) -> None:
    """Fill the weather of activities that carry a position concurrently.

    Intervals.icu supplies a weather block when its own service has data for
    that place; this deployment's activities carry none. Conditions are fetched
    from a reanalysis service using the activity's own GPS position and time.
    """
    job_id = job_id_of(job)
    athlete_id = athlete_id_of(job)
    limit = 200 if str(job.get("kind")) == "backfill" else _INCREMENTAL_WEATHER_LIMIT
    rows = activities_without_weather(conn, athlete_id, limit=limit)
    if not rows:
        return

    targets = []
    for row in rows:
        activity_id = str(row.get("activity_id") or "")
        position = position_from_activity(row)
        if activity_id and position is not None:
            targets.append((activity_id, position))
    if not targets:
        return

    sem = asyncio.Semaphore(_WEATHER_CONCURRENCY)

    async def _fetch_one(client: httpx.AsyncClient, activity_id: str, position: object):
        async with sem:
            try:
                obs = await fetch_observation_async(position, client)  # type: ignore[arg-type]
                return activity_id, obs, None
            except (httpx.HTTPError, ValueError) as error:
                return activity_id, None, str(error)

    async with httpx.AsyncClient() as client:
        fetched = await asyncio.gather(
            *(_fetch_one(client, activity_id, position) for activity_id, position in targets)
        )

    written = 0
    failed = 0
    heartbeat = Heartbeat(conn, job_id, "weather")
    for activity_id, obs, err in fetched:
        if err is not None:
            failed += 1
            errors.append(
                {
                    "activity_id": activity_id,
                    "message": err,
                    "kind": "weather",
                }
            )
        elif obs is not None and store_observation(conn, activity_id, obs):
            written += 1
        heartbeat()
    conn.commit()
    progress(conn, job_id, JobProgress(phase="weather", errors_count=failed))
    _ = written
