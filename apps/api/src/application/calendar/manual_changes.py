"""The athlete's own calendar edits, and the signal each one becomes.

Every edit lands atomically and, on the same connection, records a
``plan_manually_changed`` event: an explicit behaviour signal (CIM class 2).
The agent needs it to retire a proposal written for the old slot of a moved
long run — a calendar update that never reaches the cognitive plane is exactly
the failure the CIM document calls out.

Only user-facing edits come through here. Webhook sync and draft commits also
write ``training_calendar`` by their own paths; those are not "manual".
"""

from __future__ import annotations

from typing import Final
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.events.outbox import record_domain_event
from application.plan.plan_lock import bump_plan_version, lock_athlete_plan
from domain.generated.agent_events import DomainEvent
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.calendar import CalendarRepo

# What the agent reasons about. Completion bookkeeping (actual_logged_at,
# completed_*, linked_activity_id) is deliberately not part of the signal.
TRACKED_FIELDS: Final[tuple[str, ...]] = (
    "start_time",
    "category",
    "sport_type",
    "name",
    "predicted_tss",
    "predicted_distance_m",
    "training_type",
    "workout_prescription",
    "status",
)


class CalendarMutations:
    """Create, rewrite, delete and restore on the athlete's behalf, announcing each."""

    def __init__(self, repo: CalendarRepo | None = None) -> None:
        self.repo = repo if repo is not None else CalendarRepo()

    async def create(self, athlete_id: UUID, event: dict[str, object]) -> dict[str, object]:
        await open_pool()
        async with get_pool().connection() as conn:
            await lock_athlete_plan(conn, athlete_id)
            row = await self.repo.create(athlete_id, event, conn=conn)
            await _record(conn, athlete_id, str(row["event_id"]), "created", _diff(None, row))
            _ = await bump_plan_version(conn, athlete_id)
        return row

    async def update(
        self, athlete_id: UUID, event_id: str, patch: dict[str, object]
    ) -> dict[str, object] | None:
        await open_pool()
        async with get_pool().connection() as conn:
            await lock_athlete_plan(conn, athlete_id)
            before = await self.repo.get_by_id(athlete_id, event_id, conn=conn, for_update=True)
            if before is None:
                return None
            after = await self.repo.update(athlete_id, event_id, patch, conn=conn)
            if after is None:
                return None
            diff = _diff(before, after)
            if diff:
                await _record(conn, athlete_id, event_id, "updated", diff)
            _ = await bump_plan_version(conn, athlete_id)
        return after

    async def delete(self, athlete_id: UUID, event_id: str) -> bool:
        await open_pool()
        async with get_pool().connection() as conn:
            await lock_athlete_plan(conn, athlete_id)
            before = await self.repo.get_by_id(athlete_id, event_id, conn=conn, for_update=True)
            if not await self.repo.delete(athlete_id, event_id, conn=conn):
                return False
            after = dict(before or {}) | {"status": "deleted"}
            await _record(conn, athlete_id, event_id, "deleted", _diff(before, after))
            _ = await bump_plan_version(conn, athlete_id)
        return True

    async def restore(self, athlete_id: UUID, event_id: str) -> dict[str, object] | None:
        await open_pool()
        async with get_pool().connection() as conn:
            await lock_athlete_plan(conn, athlete_id)
            after = await self.repo.restore(athlete_id, event_id, conn=conn)
            if after is None:
                return None
            # The row was deleted, so its prior state is known: deleted and undone.
            before = dict(after) | {"status": "deleted", "done": False}
            await _record(conn, athlete_id, event_id, "restored", _diff(before, after))
            _ = await bump_plan_version(conn, athlete_id)
        return after


async def _record(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    event_id: str,
    change: str,
    diff: dict[str, object],
) -> None:
    await record_domain_event(
        conn,
        athlete_id,
        DomainEvent.PLAN_MANUALLY_CHANGED,
        {"event_id": event_id, "change": change, "diff": diff},
    )


def _diff(before: dict[str, object] | None, after: dict[str, object] | None) -> dict[str, object]:
    """``{field: {before, after}}`` over the tracked fields whose value changed."""
    changed: dict[str, object] = {}
    for field in TRACKED_FIELDS:
        previous = before.get(field) if before is not None else None
        current = after.get(field) if after is not None else None
        if previous != current and (previous is not None or current is not None):
            changed[field] = {"before": previous, "after": current}
    return changed
