"""The durable record of which derived numbers a raw change invalidated.

The table lives in the change's own transaction: a committed change always
leaves a dirty range behind, and a rolled-back change never does. That is the
whole point of the table — before it, a change could commit its raw rows and
then fail to ask for a recompute, leaving the derived numbers stale with
nothing to show for it.

A range is a scope plus a window of the athlete's local days. A null bound
means "unbounded": the change reaches every day before (or after) it.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from psycopg import AsyncConnection, Connection
from psycopg.rows import DictRow

from domain.derived_scopes import DerivedScope
from infrastructure.db.pool import get_pool, open_pool

_MARK_SQL = """
INSERT INTO derived_dirty_ranges (athlete_id, scope, day_from, day_to)
VALUES (%s, %s, %s, %s)
ON CONFLICT DO NOTHING
"""

# The partial index permits one open-ended range per athlete and scope.
# PostgreSQL's LEAST/GREATEST ignore NULL, so handle infinite bounds explicitly.
_MERGE_OPEN_RANGE_SQL = """
INSERT INTO derived_dirty_ranges (athlete_id, scope, day_from, day_to)
VALUES (%s, %s, %s, %s)
ON CONFLICT (athlete_id, scope) WHERE day_from IS NULL OR day_to IS NULL
DO UPDATE SET
    day_from = CASE
        WHEN derived_dirty_ranges.day_from IS NULL OR EXCLUDED.day_from IS NULL THEN NULL
        ELSE LEAST(derived_dirty_ranges.day_from, EXCLUDED.day_from)
    END,
    day_to = CASE
        WHEN derived_dirty_ranges.day_to IS NULL OR EXCLUDED.day_to IS NULL THEN NULL
        ELSE GREATEST(derived_dirty_ranges.day_to, EXCLUDED.day_to)
    END
"""

_SELECT_SQL = """
SELECT scope, day_from, day_to
FROM derived_dirty_ranges
WHERE athlete_id = %s
ORDER BY scope, day_from NULLS FIRST, day_to NULLS FIRST
"""

_CLEAR_SQL = "DELETE FROM derived_dirty_ranges WHERE athlete_id = %s"


@dataclass(frozen=True, slots=True)
class DirtyRange:
    """One invalidation: a scope over a window of local days."""

    scope: DerivedScope
    day_from: date | None
    day_to: date | None

    @property
    def unbounded(self) -> bool:
        """Whether the invalidation reaches every day of one direction."""
        return self.day_from is None or self.day_to is None


def mark_dirty_ranges_sync(
    conn: Connection,
    athlete_id: UUID,
    scopes: frozenset[DerivedScope],
    day_from: date | None = None,
    day_to: date | None = None,
) -> None:
    """Mark changes on a synchronous writer's connection without committing."""
    query = _MERGE_OPEN_RANGE_SQL if day_from is None or day_to is None else _MARK_SQL
    with conn.cursor() as cur:
        for scope in sorted(scopes):
            cur.execute(query, (athlete_id, scope, day_from, day_to))


class DirtyRangeRepo:
    """Reading and writing the invalidation ledger."""

    async def mark(
        self,
        conn: AsyncConnection[DictRow],
        athlete_id: UUID,
        scopes: frozenset[DerivedScope] | set[DerivedScope],
        day_from: date | None = None,
        day_to: date | None = None,
    ) -> int:
        """Record that these scopes are stale over these days.

        Runs on the caller's connection, so the note and the change it belongs
        to commit together or not at all.
        """
        if not scopes:
            return 0
        query = _MERGE_OPEN_RANGE_SQL if day_from is None or day_to is None else _MARK_SQL
        async with conn.cursor() as cur:
            written = 0
            for scope in sorted(scopes):
                _ = await cur.execute(query, (athlete_id, scope, day_from, day_to))
                written += cur.rowcount
        return written

    async def pending(self, athlete_id: UUID) -> list[DirtyRange]:
        """The invalidations recorded for an athlete."""
        await open_pool()
        async with get_pool().connection() as conn, conn.cursor() as cur:
            _ = await cur.execute(_SELECT_SQL, (athlete_id,))
            rows = await cur.fetchall()
        return [
            DirtyRange(
                scope=str(row["scope"]),  # type: ignore[arg-type]
                day_from=row["day_from"],
                day_to=row["day_to"],
            )
            for row in rows
        ]

    async def clear(self, conn: AsyncConnection[DictRow], athlete_id: UUID) -> int:
        """Forget the recorded invalidations: they have been dealt with."""
        async with conn.cursor() as cur:
            _ = await cur.execute(_CLEAR_SQL, (athlete_id,))
            return cur.rowcount
