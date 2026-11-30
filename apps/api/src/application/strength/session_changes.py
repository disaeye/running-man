"""Save a strength session and register the affected derived results."""

from datetime import date
from uuid import UUID

from application.computation.invalidation import record_invalidation
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.strength import StrengthRepo
from infrastructure.repositories.strength_sessions import StrengthSessionInput, StrengthSessionRepo


async def save_strength_session(
    athlete_id: UUID,
    repo: StrengthSessionRepo,
    payload: StrengthSessionInput,
    *,
    activity_id: str | None = None,
) -> dict[str, object] | None:
    await open_pool()
    async with get_pool().connection() as conn, conn.transaction():
        saved = await repo.save_session(
            athlete_id, payload, activity_id=activity_id, connection=conn
        )
        if saved is not None:
            # An attached watch activity retains its stored date, which can
            # differ from the editor's date. Cover the full range for now.
            await record_invalidation(
                conn, athlete_id, ACTIVITY_CHANGE_SCOPES, "strength_session"
            )
        return saved


async def create_strength_workout(
    athlete_id: UUID, repo: StrengthRepo, day: date, name: str | None
) -> str:
    await open_pool()
    async with get_pool().connection() as conn:
        activity_id = await repo.create_workout(athlete_id, day, name, conn=conn)
        await record_invalidation(conn, athlete_id, ACTIVITY_CHANGE_SCOPES, "strength:create")
        return activity_id


async def delete_strength_workout(athlete_id: UUID, repo: StrengthRepo, activity_id: str) -> bool:
    await open_pool()
    async with get_pool().connection() as conn:
        deleted = await repo.delete_workout(activity_id, athlete_id, conn=conn)
        if deleted:
            await record_invalidation(conn, athlete_id, ACTIVITY_CHANGE_SCOPES, "strength:delete")
        return deleted
