"""A hand-written activity, and what its arrival invalidates.

A manual activity is an input like any other: the load facts, the physiology
estimate and the classification are computed from it, and until something
recomputes them the athlete's numbers do not know about it.

So the activity and the request for that recompute are written together. The
activity lives in the athlete's record whether or not anybody recomputes, but
the request is what makes the derived numbers catch up, and a request that
never reaches the queue leaves the record and the numbers disagreeing.

The scopes are the activity-level ones: a new activity changes the load of
its day, so it reaches the load facts, the physiology estimate, the session
classification, the goal progress and the proposed adjustments.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.computation.invalidation import write_and_invalidate
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES, DerivedScope
from infrastructure.repositories.activity_manual import create_manual_activity

# What one hand-written activity invalidates over the day it happened on.
_ACTIVITY_DAY_SCOPES = frozenset[DerivedScope](ACTIVITY_CHANGE_SCOPES)


@dataclass(frozen=True, slots=True)
class ManualActivityChange:
    """The saved activity and the pass that will bring the numbers in line."""

    row: dict[str, object]
    generation: int


async def record_manual_activity(
    athlete_id: UUID,
    activity: dict[str, object],
    local_day: date,
    event_link: dict[str, object] | None = None,
) -> ManualActivityChange:
    """Store a hand-written activity and ask for the recompute it needs.

    The insert and the request share one transaction, so the athlete never
    ends up with an activity that no recompute knows about.

    ``local_day`` is the athlete's own day of the activity, which the caller
    works out from the athlete's timezone and the activity's start. The
    invalidation covers that day alone: the activity adds to the load of its
    day and to no other.
    """
    saved: dict[str, object] = {}

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        row = await create_manual_activity(athlete_id, activity, event_link, conn)
        saved.update(row)

    generation = await write_and_invalidate(
        athlete_id,
        _ACTIVITY_DAY_SCOPES,
        "manual_activity",
        _write,
        day_from=local_day,
        day_to=local_day,
    )
    return ManualActivityChange(row=saved, generation=generation)

