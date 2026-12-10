"""A change to the raw data, and the recompute it asks for, in one transaction.

Every derived number is computed from the athlete's raw record. When that
record changes, two things have to happen: the change itself, and a note
that the derived numbers are now stale. The old design did them as two
requests: the change committed, and then a second call asked for a
recompute. If the process died in between, the raw data was already changed
and nothing recorded that the derived numbers were out of line.

This module is the one place that writes both, on one connection:

* the change and the note commit together, or neither does;
* the note says *what* is stale (the scopes) and *when* (the window of the
  athlete's local days), so the recompute does not have to guess.

The recompute request itself is written in the same transaction. The worker
picks it up afterwards and clears the note when it has brought the numbers
back in line.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import date
from uuid import UUID

from psycopg import AsyncConnection, Connection
from psycopg.rows import DictRow

from domain.derived_scopes import DerivedScope
from infrastructure.db.plan_lock import bump_plan_version, lock_athlete_plan
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo, mark_dirty_ranges_sync
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo, enqueue_recompute_sync

# The raw write a change performs, on the connection the change owns.
RawWrite = Callable[[AsyncConnection[DictRow]], Awaitable[None]]


async def write_and_invalidate(
    athlete_id: UUID,
    scopes: frozenset[DerivedScope] | set[DerivedScope],
    trigger: str,
    write: RawWrite,
    *,
    day_from: date | None = None,
    day_to: date | None = None,
) -> int:
    """Write the raw change, note what it invalidated, and ask for the recompute.

    All three happen on one connection and one transaction, so they stand or
    fall together: a committed change always records that the derived numbers
    are stale, and a failed change records nothing.

    ``write`` receives the connection and must not commit it: this function
    owns the transaction and commits once the note and the request are on the
    same rows.

    A change that reaches no derived number (a name, a birth date) asks for
    no recompute: the generation it returns is then zero.

    Returns the generation of the recompute request, so a caller can tell the
    athlete which pass will bring the numbers back in line.
    """
    await open_pool()
    async with get_pool().connection() as conn:
        await lock_athlete_plan(conn, athlete_id)
        await write(conn)
        generation = await record_invalidation(
            conn,
            athlete_id,
            scopes,
            trigger,
            day_from=day_from,
            day_to=day_to,
        )
        if scopes:
            _ = await bump_plan_version(conn, athlete_id)
        await conn.commit()
    return generation


async def record_invalidation(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    scopes: frozenset[DerivedScope] | set[DerivedScope],
    trigger: str,
    *,
    day_from: date | None = None,
    day_to: date | None = None,
) -> int:
    """Note what a change invalidated and ask for the recompute.

    For a caller that already owns the transaction and has already written
    the raw rows on it. The note and the request join that transaction, so the
    change and the record that the derived numbers are stale stand or fall
    together.
    """
    if not scopes:
        # A change that reaches no derived number needs no recompute.
        return 0
    # Match completion's lock order: queue row first, then dirty ranges.
    generation = await RecomputeJobRepo().enqueue(athlete_id, trigger, conn)
    _ = await DirtyRangeRepo().mark(conn, athlete_id, scopes, day_from, day_to)
    return generation


def record_invalidation_sync(
    conn: Connection,
    athlete_id: UUID,
    scopes: frozenset[DerivedScope],
    trigger: str,
    *,
    day_from: date | None = None,
    day_to: date | None = None,
) -> int:
    """Register an invalidation on a sync writer's connection, without committing."""
    if not scopes:
        return 0
    generation = enqueue_recompute_sync(conn, athlete_id, trigger)
    mark_dirty_ranges_sync(conn, athlete_id, scopes, day_from, day_to)
    return generation
