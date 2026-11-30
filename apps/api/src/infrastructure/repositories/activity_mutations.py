"""The writes that change what the athlete's record says.

Every method here takes an optional ``conn``. With it, the write runs on the
caller's connection and takes part in the caller's transaction, so the change
and the note about what it invalidates commit together. Without it, the write
commits on its own.

The SQL lives here rather than in the application layer: this is the
infrastructure's job. The application layer decides *what* a change
invalidates; this module only performs it.
"""

from __future__ import annotations

from typing import Any, Final, LiteralString

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool, open_pool

_SOFT_DELETE_SQL: Final[LiteralString] = """
UPDATE activity_summary SET deleted_at = now()
WHERE athlete_id = %s AND activity_id = %s AND deleted_at IS NULL
RETURNING activity_id
"""

_SET_RACE_SQL: Final[LiteralString] = """
UPDATE activity_summary SET is_race = %s
WHERE athlete_id = %s AND activity_id = %s RETURNING activity_id
"""

_SET_IGNORED_SQL: Final[LiteralString] = """
UPDATE activity_summary
SET ignored_at = CASE WHEN %s THEN now() ELSE NULL END
WHERE athlete_id = %s AND activity_id = %s
RETURNING ignored_at
"""

_SET_IGNORED_BULK_SQL: Final[LiteralString] = """
UPDATE activity_summary
SET ignored_at = CASE WHEN %s THEN now() ELSE NULL END
WHERE athlete_id = %s AND activity_id = ANY(%s)
RETURNING activity_id
"""

_RESTORE_SQL: Final[LiteralString] = """
UPDATE activity_summary
SET deleted_at = NULL
WHERE athlete_id = %s AND activity_id = %s AND deleted_at IS NOT NULL
RETURNING activity_id
"""

_SET_RPE_SQL: Final[LiteralString] = """
UPDATE activity_summary SET rpe = %s
WHERE athlete_id = %s AND activity_id = %s RETURNING activity_id
"""

_SYNC_LINKED_RPE_SQL: Final[LiteralString] = """
UPDATE training_calendar SET completed_rpe = %s
WHERE athlete_id = %s AND linked_activity_id = %s
"""

_ACTIVITY_DAY_SQL: Final[LiteralString] = """
SELECT (a.start_time AT TIME ZONE ath.timezone)::date AS day
FROM activity_summary a JOIN athletes ath ON ath.id = a.athlete_id
WHERE a.athlete_id = %s AND a.activity_id = %s
"""

_ACTIVITY_DAYS_SQL: Final[LiteralString] = """
SELECT (a.start_time AT TIME ZONE ath.timezone)::date AS day
FROM activity_summary a JOIN athletes ath ON ath.id = a.athlete_id
WHERE a.athlete_id = %s AND a.activity_id = ANY(%s)
"""


def _connect() -> ConnectionContext:
    return get_pool().connection()


class ActivityMutationRepo:
    """The writes that change the athlete's record."""

    async def soft_delete(
        self,
        athlete_id: Any,
        activity_id: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> bool:
        """Hide an activity from the record, keeping the row.

        Re-deleting an already-deleted activity is not an error and reports
        no change, so a repeated request cannot be mistaken for a successful
        one on a different activity.
        """
        return await _run(
            conn,
            _SOFT_DELETE_SQL,
            (athlete_id, activity_id),
            lambda row: row is not None,
        )

    async def set_race(
        self,
        athlete_id: Any,
        activity_id: str,
        is_race: bool,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> bool:
        """Mark an activity as a race."""
        return await _run(
            conn,
            _SET_RACE_SQL,
            (is_race, athlete_id, activity_id),
            lambda row: row is not None,
        )

    async def set_ignored(
        self,
        athlete_id: Any,
        activity_id: str,
        ignored: bool,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> bool:
        """Set or clear the ignore flag of one activity."""
        return await _run(
            conn,
            _SET_IGNORED_SQL,
            (ignored, athlete_id, activity_id),
            lambda row: row is not None,
        )

    async def set_ignored_bulk(
        self,
        athlete_id: Any,
        activity_ids: list[str],
        ignored: bool,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> list[str]:
        """Set the ignore flag of several activities."""
        updated: list[str] = []
        await _run(
            conn,
            _SET_IGNORED_BULK_SQL,
            (ignored, athlete_id, activity_ids),
            lambda row: None,
            collect=updated,
        )
        return updated

    async def restore(
        self,
        athlete_id: Any,
        activity_id: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> bool:
        """Undo a soft delete."""
        return await _run(
            conn,
            _RESTORE_SQL,
            (athlete_id, activity_id),
            lambda row: row is not None,
        )

    async def set_rpe(
        self,
        athlete_id: Any,
        activity_id: str,
        rpe: int | None,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> bool:
        """Record the perceived exertion the athlete reported.

        The linked planned session carries the same value, so the plan and the
        activity do not disagree about how hard the session was.
        """
        if conn is None:
            await open_pool()
            async with _connect() as own_conn:
                return await self.set_rpe(athlete_id, activity_id, rpe, own_conn)

        async with conn.cursor() as cur:
            await cur.execute(_SET_RPE_SQL, (rpe, athlete_id, activity_id))
            if await cur.fetchone() is None:
                return False
            await cur.execute(_SYNC_LINKED_RPE_SQL, (rpe, athlete_id, activity_id))
            return True

    async def activity_day(
        self, athlete_id: Any, activity_id: str
    ) -> Any:
        """The athlete's local day of an activity, or None when it is unknown."""
        await open_pool()
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(_ACTIVITY_DAY_SQL, (athlete_id, activity_id))
            row = await cur.fetchone()
        if row is None:
            return None
        return row["day"] if isinstance(row, dict) else row[0]

    async def activity_days(self, athlete_id: Any, activity_ids: list[str]) -> list[Any]:
        """The athlete's local days of several activities."""
        await open_pool()
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(_ACTIVITY_DAYS_SQL, (athlete_id, activity_ids))
            rows = await cur.fetchall()
        days: list[Any] = []
        for row in rows:
            value = row["day"] if isinstance(row, dict) else row[0]
            if value is not None:
                days.append(value)
        return days


async def _run(
    conn: AsyncConnection[DictRow] | None,
    sql: LiteralString,
    params: tuple[Any, ...],
    read: Any,
    collect: list[str] | None = None,
) -> Any:
    """Run one write, on the caller's connection when there is one.

    ``read`` turns the returned row into the value the caller wants.
    ``collect`` receives every returned row instead, for the bulk writes.
    """
    if conn is not None:
        async with conn.cursor() as cur:
            _ = await cur.execute(sql, params)
            rows = await cur.fetchall()
        if collect is not None:
            collect.extend(_ids(rows))
            return None
        return read(rows[0] if rows else None)
    await open_pool()
    async with _connect() as own_conn, own_conn.cursor() as cur:
        _ = await cur.execute(sql, params)
        rows = await cur.fetchall()
        await own_conn.commit()
    if collect is not None:
        collect.extend(_ids(rows))
        return None
    return read(rows[0] if rows else None)


def _ids(rows: list[Any]) -> list[str]:
    return [str(row["activity_id"] if isinstance(row, dict) else row[0]) for row in rows]
