"""Synchronous record operations for sync jobs (worker thread path).

The worker thread operates on a synchronous connection from ``get_sync_pool``.
These functions persist per-window progress, refresh the heartbeat and write
the terminal job state.
"""

from __future__ import annotations

import json
from uuid import UUID

import psycopg

from infrastructure.repositories.sync_jobs_types import JobProgress

MAX_STORED_ERRORS = 200

_COLUMN_NAMES = (
    "id",
    "athlete_id",
    "source",
    "kind",
    "trigger",
    "phase",
    "status",
    "window_start",
    "window_end",
    "windows_total",
    "windows_done",
    "activities_seen",
    "activities_upserted",
    "activities_deduplicated",
    "streams_inserted",
    "wellness_days",
    "ghosts_deleted",
    "errors_count",
    "errors",
    "cancel_requested",
    "error",
    "started_at",
    "finished_at",
    "heartbeat_at",
    "created_at",
    "connection_generation",
)

_COLUMNS = ", ".join(_COLUMN_NAMES)


def _job_row(row: tuple[object, ...]) -> dict[str, object]:
    """Map a positional row from the sync pool (no dict_row factory there)."""
    return dict(zip(_COLUMN_NAMES, row, strict=True))


def load_job(conn: psycopg.Connection, job_id: UUID) -> dict[str, object]:
    with conn.cursor() as cur:
        _ = cur.execute(
            "SELECT " + _COLUMNS + " FROM integration_sync_jobs WHERE id = %s",
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise LookupError(f"sync job {job_id} not found")
    return _job_row(row)


def mark_running(conn: psycopg.Connection, job_id: UUID) -> bool:
    """Take a ``queued`` job; False when a sweep already retired it."""
    with conn.cursor() as cur:
        _ = cur.execute(
            """
            UPDATE integration_sync_jobs
            SET status = 'running', started_at = COALESCE(started_at, now()),
                heartbeat_at = now(), updated_at = now()
            WHERE id = %s AND status = 'queued'
            """,
            (job_id,),
        )
        return cur.rowcount == 1


def update_progress(conn: psycopg.Connection, job_id: UUID, progress: JobProgress) -> bool:
    """Persist counters and refresh the heartbeat; False once the job is no longer ``running``."""
    with conn.cursor() as cur:
        _ = cur.execute(
            """
            UPDATE integration_sync_jobs
            SET phase = COALESCE(%s, phase),
                windows_done = COALESCE(%s, windows_done),
                windows_total = COALESCE(%s, windows_total),
                activities_seen = activities_seen + %s,
                activities_upserted = activities_upserted + %s,
                activities_deduplicated = activities_deduplicated + %s,
                streams_inserted = streams_inserted + %s,
                wellness_days = wellness_days + %s,
                ghosts_deleted = ghosts_deleted + %s,
                errors_count = errors_count + %s,
                heartbeat_at = now(),
                updated_at = now()
            WHERE id = %s AND status = 'running'
            """,
            (
                progress.phase,
                progress.windows_done,
                progress.windows_total,
                progress.activities_seen,
                progress.activities_upserted,
                progress.activities_deduplicated,
                progress.streams_inserted,
                progress.wellness_days,
                progress.ghosts_deleted,
                progress.errors_count,
                job_id,
            ),
        )
        return cur.rowcount == 1


def store_errors(conn: psycopg.Connection, job_id: UUID, errors: list[dict[str, object]]) -> None:
    """Store the per-activity failure list the retry UI renders."""
    payload = json.dumps(errors[:MAX_STORED_ERRORS], ensure_ascii=True, default=str)
    with conn.cursor() as cur:
        _ = cur.execute(
            "UPDATE integration_sync_jobs SET errors = %s::jsonb, updated_at = now() "
            "WHERE id = %s AND status = 'running'",
            (payload, job_id),
        )


def is_cancel_requested(conn: psycopg.Connection, job_id: UUID) -> bool:
    with conn.cursor() as cur:
        _ = cur.execute(
            "SELECT cancel_requested FROM integration_sync_jobs WHERE id = %s",
            (job_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise LookupError(f"sync job {job_id} not found")
    return bool(row[0])


def connection_replaced(conn: psycopg.Connection, job_id: UUID) -> bool:
    """Whether the connection this job was created under has since been replaced.

    A job created before generations were recorded (NULL) is never replaced.
    """
    with conn.cursor() as cur:
        _ = cur.execute(
            """
            SELECT j.connection_generation IS NOT NULL
               AND COALESCE(u.connection_generation, -1) <> j.connection_generation
            FROM integration_sync_jobs j
            LEFT JOIN user_integrations u
              ON u.athlete_id = j.athlete_id AND u.source = j.source
            WHERE j.id = %s
            """,
            (job_id,),
        )
        row = cur.fetchone()
    return bool(row and row[0])


def finish_job(
    conn: psycopg.Connection,
    job_id: UUID,
    status: str,
    error: str | None = None,
) -> bool:
    """Write the terminal state; False when the job was retired while it ran."""
    if status not in {"success", "partial", "failed", "cancelled"}:
        raise ValueError(f"invalid terminal status: {status}")
    with conn.cursor() as cur:
        _ = cur.execute(
            """
            UPDATE integration_sync_jobs
            SET status = %s, error = %s, finished_at = now(), heartbeat_at = now(),
                updated_at = now()
            WHERE id = %s AND status = 'running'
            """,
            (status, error, job_id),
        )
        return cur.rowcount == 1
