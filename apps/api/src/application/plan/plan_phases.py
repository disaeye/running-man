"""Keeping a goal's training phases in step with its plan.

A phase is referenced by the milestones that were checked against it, so it
cannot simply be deleted when the plan changes: deleting it broke the foreign
key and made the whole regeneration fail. Phases are therefore retired — the
row stays, the plan stops reading it.

What happens to the phases of a goal when its plan is generated again:

* a phase the new plan still covers keeps its row, and therefore its
  milestone references, and only its dates are updated.
* the phase that reaches into today ends yesterday. From now on the plan
  belongs to the phases that follow; the part that already happened is
  history.
* a phase that lies entirely in the future leaves the plan. It is retired
  rather than deleted, so a milestone that points at it keeps pointing at
  the phase it describes.
* a phase that already ended stays exactly as it was. It is history.

Retirement does not stop a milestone from being verified. The milestone
answers "did the athlete cover this window", and the window is history
whether or not the phase is still part of the plan.
"""

from __future__ import annotations

from datetime import date, timedelta
from uuid import UUID

from psycopg import AsyncConnection, AsyncCursor
from psycopg.rows import DictRow

from domain.workout.periodization import Phase

# The phase that reaches into today ends yesterday: from now on the plan
# belongs to the phases that follow.
_TRIM_PHASE_SQL = """
UPDATE training_phases
SET end_date = %s
WHERE phase_id = %s
"""

# A phase that lies entirely in the future leaves the plan. It is retired,
# not deleted: a milestone may still point at one of them.
_RETIRE_PHASES_SQL = """
UPDATE training_phases
SET retired_at = now()
WHERE athlete_id = %s AND goal_id = %s
  AND phase_id = ANY(%s)
  AND retired_at IS NULL
"""

_UPDATE_PHASE_SQL = """
UPDATE training_phases
SET start_date = %s,
    end_date = %s,
    target_weekly_distance_m = %s
WHERE phase_id = %s
"""

_INSERT_PHASE_SQL = """
INSERT INTO training_phases (
    athlete_id, goal_id, name, start_date, end_date, target_weekly_tss,
    target_weekly_distance_m
) VALUES (%s, %s, %s, %s, %s, NULL, %s)
"""

_SELECT_PHASES_SQL = """
SELECT phase_id, name, start_date, end_date
FROM training_phases
WHERE athlete_id = %s AND goal_id = %s AND retired_at IS NULL
ORDER BY start_date, phase_id
"""


async def sync_phases(
    athlete_id: UUID,
    goal_id: UUID,
    phases: list[Phase],
    today: date,
    db_conn: AsyncConnection[DictRow],
) -> None:
    """Make the goal's phases match the plan.

    A phase the plan still has keeps its row — and therefore its milestone
    references — and only its dates are updated. A phase the plan no longer
    has leaves the plan: retired if it was still ahead, closed off yesterday
    if it reached into today.
    """
    desired = [phase for phase in phases if phase.end_date >= today]
    async with db_conn.cursor() as cur:
        existing = await _in_force_phases(cur, athlete_id, goal_id)
        reused: set[str] = set()
        for phase in desired:
            current = _phase_to_reuse(existing, phase.name, reused)
            if current is None:
                _ = await cur.execute(
                    _INSERT_PHASE_SQL,
                    (
                        athlete_id,
                        goal_id,
                        phase.name,
                        max(phase.start_date, today),
                        phase.end_date,
                        phase.target_weekly_distance_m,
                    ),
                )
                continue
            reused.add(str(current["phase_id"]))
            _ = await cur.execute(
                _UPDATE_PHASE_SQL,
                (
                    max(phase.start_date, today),
                    phase.end_date,
                    phase.target_weekly_distance_m,
                    current["phase_id"],
                ),
            )
        await _close_and_retire(cur, athlete_id, goal_id, existing, reused, today)


async def _in_force_phases(
    cur: AsyncCursor[DictRow], athlete_id: UUID, goal_id: UUID
) -> list[DictRow]:
    _ = await cur.execute(_SELECT_PHASES_SQL, (athlete_id, goal_id))
    return list(await cur.fetchall())


def _phase_to_reuse(existing: list[DictRow], name: str, reused: set[str]) -> DictRow | None:
    """The in-force phase of this name that the plan should keep using.

    The one that reaches into today comes first: it is the phase the athlete
    is living in, and its milestones are about the window that is running.
    """
    candidates = [
        row
        for row in existing
        if str(row["name"]) == name and str(row["phase_id"]) not in reused
    ]
    if not candidates:
        return None
    return sorted(candidates, key=lambda row: str(row["start_date"]))[-1]


async def _close_and_retire(
    cur: AsyncCursor[DictRow],
    athlete_id: UUID,
    goal_id: UUID,
    existing: list[DictRow],
    reused: set[str],
    today: date,
) -> None:
    """Retire the future phases the plan no longer has, close the current one."""
    future: list[str] = []
    for row in existing:
        phase_id = str(row["phase_id"])
        if phase_id in reused:
            continue
        start = row["start_date"]
        end = row["end_date"]
        if isinstance(start, date) and isinstance(end, date) and start >= today:
            future.append(phase_id)
            continue
        if isinstance(end, date) and end >= today and isinstance(start, date) and start < today:
            # The phase reached into today: it ends yesterday, and it stays in
            # force as the record of the weeks that already happened.
            _ = await cur.execute(_TRIM_PHASE_SQL, (today - timedelta(days=1), phase_id))
    if future:
        _ = await cur.execute(_RETIRE_PHASES_SQL, (athlete_id, goal_id, future))
