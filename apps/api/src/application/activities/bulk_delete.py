"""Clear imported records and enqueue their derived refresh atomically."""

from uuid import UUID

from application.computation.invalidation import record_invalidation
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from domain.ingestion import IngestionError, canonical_source
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.source_cleanup import clear_rejections, clear_wellness


def bulk_delete_sources(source: str) -> list[str]:
    key = source.strip()
    if key == "upload":
        return ["fit", "gpx", "tcx"]
    try:
        return [canonical_source(key)]
    except IngestionError:
        return [key]


async def clear_activities(
    athlete_id: UUID,
    repo: ActivityRepo,
    integrations: UserIntegrationRepo,
    source: str | None,
) -> int:
    """Preserve the existing source-clear policy while making the write atomic."""
    sources = bulk_delete_sources(source) if source else None
    await open_pool()
    async with get_pool().connection() as conn:
        if sources is None:
            await repo.delete_all(athlete_id, conn=conn)
        else:
            for key in sources:
                await repo.delete_by_source(athlete_id, key, conn=conn)
        # Wellness field ownership is not yet split by source.
        if sources is None or "intervals_icu" in sources:
            await clear_wellness(conn, athlete_id)
            await integrations.clear_sync_state(
                athlete_id, None if sources is None else "intervals_icu", conn=conn
            )
        await clear_rejections(conn, athlete_id, sources)
        return await record_invalidation(
            conn, athlete_id, ACTIVITY_CHANGE_SCOPES,
            "clear:all" if sources is None else "clear:source",
        )
