"""Record health edits and invalidate their dependent results atomically."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.computation.invalidation import write_and_invalidate
from domain.derived_scopes import HEALTH_CHANGE_SCOPES
from infrastructure.repositories.weight import WeightRepo
from infrastructure.repositories.wellness import WellnessRepo


@dataclass(frozen=True, slots=True)
class HealthChange:
    """What one health change did.

    ``row`` is the saved row, or None when the change matched nothing (a
    weight entry that was not there to delete). ``generation`` is the pass
    that will bring the derived numbers back in line.
    """

    row: dict[str, object] | None
    generation: int


async def record_weight(
    athlete_id: UUID,
    day: date,
    weight_kg: float,
    repo: WeightRepo | None = None,
) -> HealthChange:
    """Record the athlete's weight for a day.

    The weight and the note about what it invalidates are written on one
    connection: the weight is the progress source of the weight goal, so the
    goal progress and the recovery signals have to be brought back in line
    with it, and a change that lands without that record is a change nobody
    knows to recompute.
    """
    repository = repo or WeightRepo()
    saved: dict[str, object] = {}

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        row = await repository.upsert_entry(athlete_id, day, weight_kg, conn)
        saved.update(row)

    generation = await write_and_invalidate(
        athlete_id,
        HEALTH_CHANGE_SCOPES,
        "weight",
        _write,
        day_from=day,
        day_to=day,
    )
    return HealthChange(row=saved or None, generation=generation)


async def clear_weight(
    athlete_id: UUID,
    day: date,
    repo: WeightRepo | None = None,
) -> HealthChange:
    """Remove the athlete's weight for a day.

    The row is None when there was no weight entry to remove: the caller
    answers "nothing to delete" rather than pretending it deleted something.
    """
    repository = repo or WeightRepo()
    removed = False

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        nonlocal removed
        removed = await repository.delete_entry(athlete_id, day, conn)

    generation = await write_and_invalidate(
        athlete_id,
        HEALTH_CHANGE_SCOPES,
        "weight:clear",
        _write,
        day_from=day,
        day_to=day,
    )
    return HealthChange(row={"deleted": True} if removed else None, generation=generation)


async def record_soreness(
    athlete_id: UUID,
    day: date,
    soreness: int | None,
    repo: WellnessRepo | None = None,
) -> HealthChange:
    """Record how sore the athlete was on a day."""
    repository = repo or WellnessRepo()
    saved: dict[str, object] = {}

    async def _write(conn: AsyncConnection[DictRow]) -> None:
        row = await repository.update_soreness(athlete_id, day, soreness, conn)
        saved.update(row)

    generation = await write_and_invalidate(
        athlete_id,
        HEALTH_CHANGE_SCOPES,
        "wellness:soreness",
        _write,
        day_from=day,
        day_to=day,
    )
    return HealthChange(row=saved or None, generation=generation)
