"""Shared athlete-level transactional lock and monotonic plan_version counters.

All mutations affecting training plans or rule inputs acquire ``lock_athlete_plan``
(or its sync twin) before reading or writing, and advance ``athletes.plan_version``
in the same READ COMMITTED transaction before commit (ADR-0011 Q19).
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import cast
from uuid import UUID

import psycopg
from psycopg import AsyncConnection
from psycopg.rows import DictRow


def _scalar(row: object, key: str) -> object:
    if isinstance(row, Mapping):
        return row[key]
    return cast(tuple[object, ...], row)[0]


def _check_tx(autocommit: bool) -> None:
    if autocommit:
        raise RuntimeError("课表写操作不能使用 autocommit 连接")


def _assert_read_committed(row: object | None) -> None:
    level = str(_scalar(row, "transaction_isolation")).lower() if row is not None else ""
    if level != "read committed":
        raise RuntimeError("课表写操作需要 READ COMMITTED 事务，请重新开始事务")


async def lock_athlete_plan(conn: AsyncConnection[DictRow], athlete_id: UUID) -> None:
    """Acquire the athlete plan advisory lock first and verify READ COMMITTED."""
    _check_tx(conn.autocommit)
    async with conn.cursor() as cur:
        _ = await cur.execute(
            "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (str(athlete_id),)
        )
        _ = await cur.execute("SHOW transaction_isolation")
        _assert_read_committed(await cur.fetchone())


def lock_athlete_plan_sync(conn: psycopg.Connection, athlete_id: UUID) -> None:
    """Synchronous twin of ``lock_athlete_plan`` for sync ingestion workers."""
    _check_tx(conn.autocommit)
    with conn.cursor() as cur:
        _ = cur.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (str(athlete_id),))
        _ = cur.execute("SHOW transaction_isolation")
        _assert_read_committed(cur.fetchone())


async def lock_draft_resolution(
    conn: AsyncConnection[DictRow], athlete_id: UUID, draft_id: UUID
) -> None:
    """Acquire per-draft HITL resolution lock AFTER ``lock_athlete_plan``."""
    _check_tx(conn.autocommit)
    key = f"draft_res:{athlete_id}:{draft_id}"
    async with conn.cursor() as cur:
        _ = await cur.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (key,))


async def read_plan_version(conn: AsyncConnection[DictRow], athlete_id: UUID) -> int:
    """Read the athlete's monotonic ``plan_version`` inside the current transaction."""
    async with conn.cursor() as cur:
        _ = await cur.execute("SELECT plan_version FROM athletes WHERE id = %s", (athlete_id,))
        row = await cur.fetchone()
    if row is None:
        raise ValueError("找不到运动员资料")
    return int(cast(int, _scalar(row, "plan_version")))


async def bump_plan_version(conn: AsyncConnection[DictRow], athlete_id: UUID) -> int:
    """Increment ``athletes.plan_version`` inside an active transaction."""
    _check_tx(conn.autocommit)
    async with conn.cursor() as cur:
        _ = await cur.execute(
            "UPDATE athletes SET plan_version = plan_version + 1 "
            "WHERE id = %s RETURNING plan_version",
            (athlete_id,),
        )
        row = await cur.fetchone()
    if row is None:
        raise ValueError("找不到运动员资料")
    return int(cast(int, _scalar(row, "plan_version")))


def bump_plan_version_sync(conn: psycopg.Connection, athlete_id: UUID) -> int:
    """Synchronous twin of ``bump_plan_version``."""
    _check_tx(conn.autocommit)
    with conn.cursor() as cur:
        _ = cur.execute(
            "UPDATE athletes SET plan_version = plan_version + 1 "
            "WHERE id = %s RETURNING plan_version",
            (athlete_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise ValueError("找不到运动员资料")
    return int(cast(int, _scalar(row, "plan_version")))


__all__ = [
    "bump_plan_version",
    "bump_plan_version_sync",
    "lock_athlete_plan",
    "lock_athlete_plan_sync",
    "lock_draft_resolution",
    "read_plan_version",
]
