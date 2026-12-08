"""Mutual exclusion for sync job executors of one athlete and source.

Two executors never write activity data at the same time. A replacement that
a sweep made possible waits here until the retired executor releases the lock at
its next checkpoint. The wait is bounded by the stale window, so an executor
that is truly hung cannot hold a pool connection forever.
"""

from __future__ import annotations

from uuid import UUID

import psycopg
from psycopg import Connection

from infrastructure.repositories.sync_jobs import STALE_HEARTBEAT_SECONDS

LOCK_WAIT_SECONDS = STALE_HEARTBEAT_SECONDS
BUSY_MESSAGE = "另一个同步执行者尚未结束，请稍后重试"


class ExecutorBusyError(Exception):
    """Another executor still holds this athlete and source."""


def lock_key(athlete_id: UUID, source: str) -> str:
    return f"sync_job|{athlete_id}|{source}"


def acquire(conn: Connection, athlete_id: UUID, source: str) -> None:
    """Block until this athlete and source has no other executor, or fail cleanly."""
    try:
        with conn.transaction():
            with conn.cursor() as cur:
                timeout = f"{LOCK_WAIT_SECONDS}s"
                cur.execute("SELECT set_config('lock_timeout', %s, true)", (timeout,))
                cur.execute(
                    "SELECT pg_advisory_lock(hashtextextended(%s, 0))",
                    (lock_key(athlete_id, source),),
                )
    except psycopg.errors.LockNotAvailable as error:
        raise ExecutorBusyError(BUSY_MESSAGE) from error


def release(conn: Connection, athlete_id: UUID, source: str) -> None:
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT pg_advisory_unlock(hashtextextended(%s, 0))",
                (lock_key(athlete_id, source),),
            )
        conn.commit()
    except psycopg.Error:
        # A broken connection dropped the lock with its session; nothing to undo.
        pass
