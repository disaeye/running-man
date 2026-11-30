"""Changing what the athlete's record says, and what that invalidates.

Every change here follows the same shape: the raw rows are written and the
derived numbers that read them are marked stale **in one transaction**. The
old shape wrote the raw rows, committed, and asked for a recompute in a
second request. A process that died between the two left the raw data
changed and the derived numbers quietly out of line.

The scopes are the vocabulary in :mod:`domain.derived_scopes`. They say what
has to be recomputed, not how:

* ignoring or deleting an activity changes what the athlete's record counts,
  so it invalidates the load facts, the physiology estimate, the session
  classification, the goal progress and the proposed adjustments;
* the perceived exertion of an activity only reaches the classification that
  reads it, so it invalidates that alone.

The window is the athlete's local days the change can reach. A change with no
window (a threshold that applies from today on) is unbounded: it reaches
every day the new threshold governs.

Each change returns the generation of the recompute request it made, so the
caller can tell the athlete which pass will bring the numbers back in line.
The writes themselves belong to
:mod:`infrastructure.repositories.activity_mutations`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.computation.invalidation import write_and_invalidate
from domain.derived_scopes import (
    ACTIVITY_CHANGE_SCOPES,
    RACE_FLAG_CHANGE_SCOPES,
    REPORTED_CHANGE_SCOPES,
)
from infrastructure.repositories.activity_mutations import ActivityMutationRepo

_ACTIVITY_DAY_SCOPES = ACTIVITY_CHANGE_SCOPES


@dataclass(frozen=True, slots=True)
class ActivityChange:
    """The result of one change: what it did, and which pass will catch up."""

    generation: int
    ignored: bool | None = None
    # The activity ids the change actually touched. Empty when the change
    # matched no row, so the caller can tell "nothing to do" from "done".
    updated: list[str] = field(default_factory=list)


class ActivityNotFoundError(Exception):
    """Raised when the activity does not belong to the athlete."""


async def set_ignored(athlete_id: UUID, activity_id: str, ignored: bool) -> ActivityChange:
    """Set or clear the ignore flag, and say what that invalidates.

    The flag decides whether the activity counts. Every number computed from
    the athlete's record has to be brought back in line with the new answer.
    """
    repo = ActivityMutationRepo()
    day = await repo.activity_day(athlete_id, activity_id)

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        if not await repo.set_ignored(athlete_id, activity_id, ignored, conn):
            raise ActivityNotFoundError(activity_id)

    generation = await write_and_invalidate(
        athlete_id,
        _ACTIVITY_DAY_SCOPES,
        "ignore:activity" if ignored else "unignore:activity",
        _write,
        day_from=day,
        day_to=day,
    )
    return ActivityChange(generation=generation, ignored=ignored)


async def set_ignored_bulk(
    athlete_id: UUID, activity_ids: list[str], ignored: bool
) -> ActivityChange:
    """Set the flag for several activities, and invalidate what that touches."""
    if not activity_ids:
        return ActivityChange(generation=0)
    repo = ActivityMutationRepo()
    days = await repo.activity_days(athlete_id, activity_ids)
    updated: list[str] = []

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        nonlocal updated
        updated = await repo.set_ignored_bulk(athlete_id, activity_ids, ignored, conn)

    generation = await write_and_invalidate(
        athlete_id,
        _ACTIVITY_DAY_SCOPES,
        "ignore:bulk",
        _write,
        day_from=min(days) if days else None,
        day_to=max(days) if days else None,
    )
    return ActivityChange(generation=generation, updated=updated)


async def soft_delete_activity(athlete_id: UUID, activity_id: str) -> ActivityChange:
    """Hide an activity from the record, and invalidate what counted it.

    The row stays, so the athlete can restore it and the sync will not
    re-import it. What changes is that the numbers no longer count it, and
    that is recorded in the same transaction.
    """
    repo = ActivityMutationRepo()
    day = await repo.activity_day(athlete_id, activity_id)

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        if not await repo.soft_delete(athlete_id, activity_id, conn):
            raise ActivityNotFoundError(activity_id)

    generation = await write_and_invalidate(
        athlete_id,
        _ACTIVITY_DAY_SCOPES,
        "delete:activity",
        _write,
        day_from=day,
        day_to=day,
    )
    return ActivityChange(generation=generation)


async def restore_activity(athlete_id: UUID, activity_id: str) -> ActivityChange:
    """Undo a soft delete, and bring the numbers that excluded it back in line."""
    repo = ActivityMutationRepo()
    day = await repo.activity_day(athlete_id, activity_id)

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        if not await repo.restore(athlete_id, activity_id, conn):
            raise ActivityNotFoundError(activity_id)

    generation = await write_and_invalidate(
        athlete_id,
        _ACTIVITY_DAY_SCOPES,
        "restore:activity",
        _write,
        day_from=day,
        day_to=day,
    )
    return ActivityChange(generation=generation)


async def set_reported_rpe(
    athlete_id: UUID, activity_id: str, rpe: int | None
) -> ActivityChange:
    """Record what the athlete reported about an activity.

    The perceived exertion reaches the session classification and nothing
    else: the load facts are computed from the streams, not from the report.
    """
    repo = ActivityMutationRepo()

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        if not await repo.set_rpe(athlete_id, activity_id, rpe, conn):
            raise ActivityNotFoundError(activity_id)

    generation = await write_and_invalidate(
        athlete_id,
        REPORTED_CHANGE_SCOPES,
        "activity:rpe",
        _write,
    )
    return ActivityChange(generation=generation)


async def set_race_flag(
    athlete_id: UUID, activity_id: str, is_race: bool
) -> ActivityChange:
    """Mark an activity as a race, and refresh what reads that mark."""
    repo = ActivityMutationRepo()

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        if not await repo.set_race(athlete_id, activity_id, is_race, conn):
            raise ActivityNotFoundError(activity_id)

    generation = await write_and_invalidate(
        athlete_id,
        RACE_FLAG_CHANGE_SCOPES,
        "activity:race",
        _write,
    )
    return ActivityChange(generation=generation)
