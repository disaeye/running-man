"""Outbound domain events: written with a change, claimed by the dispatcher,
delivered at least once."""

from __future__ import annotations

from datetime import datetime
from typing import cast
from uuid import UUID

from psycopg import AsyncConnection, Connection
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool

_COLUMNS = (
    "event_id, athlete_id, subject_id, event_type, payload, data_class, status, "
    "attempts, next_attempt_at, last_error, created_at"
)

_INSERT_SQL = (
    f"INSERT INTO domain_events (athlete_id, subject_id, event_type, payload, data_class) "
    f"VALUES (%s, %s, %s, %s::jsonb, %s) RETURNING {_COLUMNS}"
)

# SKIP UPDATE keeps a second dispatcher from waiting on rows this one holds.
_CLAIM_SQL = (
    f"SELECT {_COLUMNS} FROM domain_events "
    "WHERE status = 'pending' AND next_attempt_at <= now() "
    "ORDER BY next_attempt_at LIMIT %s FOR UPDATE SKIP LOCKED"
)

_DELIVERED_SQL = (
    "UPDATE domain_events SET status = 'delivered', delivered_at = now(), "
    "attempts = attempts + 1 WHERE event_id = %s"
)


def _connect() -> ConnectionContext:
    return get_pool().connection()


class DomainEventRepo:
    async def record(
        self,
        conn: AsyncConnection[DictRow],
        *,
        subject_id: UUID,
        event_type: str,
        payload: str,
        data_class: str,
        athlete_id: UUID | None = None,
    ) -> UUID:
        """Write one pending event on the caller's connection."""
        async with conn.cursor() as cur:
            _ = await cur.execute(
                _INSERT_SQL, (athlete_id, subject_id, event_type, payload, data_class)
            )
            row = await cur.fetchone()
        assert row is not None
        return cast(UUID, row["event_id"])

    def record_sync(
        self,
        conn: Connection,
        *,
        subject_id: UUID,
        event_type: str,
        payload: str,
        data_class: str,
        athlete_id: UUID | None = None,
    ) -> UUID:
        """The sync-connection twin, for code paths that still run on one."""
        with conn.cursor() as cur:
            cur.execute(_INSERT_SQL, (athlete_id, subject_id, event_type, payload, data_class))
            row = cur.fetchone()
        assert row is not None
        return cast(UUID, row[0])

    async def claim_due(self, conn: AsyncConnection[DictRow], limit: int) -> list[DictRow]:
        """Lock and return up to ``limit`` pending events whose attempt is due."""
        async with conn.cursor() as cur:
            _ = await cur.execute(_CLAIM_SQL, (limit,))
            return list(await cur.fetchall())

    async def mark_delivered(self, conn: AsyncConnection[DictRow], event: DictRow) -> None:
        """Record a delivery. ``account_deleted`` is removed instead: served, done."""
        async with conn.cursor() as cur:
            if event["event_type"] == "account_deleted":
                _ = await cur.execute(
                    "DELETE FROM domain_events WHERE event_id = %s", (event["event_id"],)
                )
                return
            _ = await cur.execute(_DELIVERED_SQL, (event["event_id"],))

    async def mark_failed(
        self,
        conn: AsyncConnection[DictRow],
        event_id: UUID,
        *,
        error: str,
        attempts: int,
        retry_at: datetime | None,
    ) -> None:
        """Count the attempt; schedule the next one or give up.

        Giving up leaves ``next_attempt_at`` as it was: the column is NOT NULL
        and a failed event is never due again.
        """
        async with conn.cursor() as cur:
            if retry_at is None:
                _ = await cur.execute(
                    "UPDATE domain_events SET status = 'failed', attempts = %s, last_error = %s "
                    "WHERE event_id = %s",
                    (attempts, error, event_id),
                )
                return
            _ = await cur.execute(
                "UPDATE domain_events SET status = 'pending', attempts = %s, last_error = %s, "
                "next_attempt_at = %s WHERE event_id = %s",
                (attempts, error, retry_at, event_id),
            )
