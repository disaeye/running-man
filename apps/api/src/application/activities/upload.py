"""Commit a parsed upload and its recompute request as one file-level write."""

from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from application.computation.invalidation import record_invalidation
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.activity import ActivityRepo


@dataclass(frozen=True, slots=True)
class UploadChange:
    row: dict[str, object]
    generation: int


async def record_upload(
    athlete_id: UUID,
    repo: ActivityRepo,
    summary: dict[str, object],
    streams: Sequence[dict[str, object]],
    laps: list[dict[str, object]],
) -> UploadChange:
    await open_pool()
    async with get_pool().connection() as conn:
        row = await repo.upsert_upload(athlete_id, summary, streams, conn=conn)
        if laps and not row.get("deduplicated"):
            await repo.upsert_laps(athlete_id, str(row["activity_id"]), laps, conn=conn)
        # The current upsert can replace an existing activity (even when it
        # reports a duplicate). Until it returns both dates, cover both with
        # an unbounded range rather than leaving the old day stale.
        generation = await record_invalidation(conn, athlete_id, ACTIVITY_CHANGE_SCOPES, "upload")
    return UploadChange(row, generation)
