"""Commit a parsed upload and its recompute request as one file-level write."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from uuid import UUID

from application.computation.invalidation import record_invalidation
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.activity_models import UploadRow


@dataclass(frozen=True, slots=True)
class UploadChange:
    row: dict[str, object]
    generation: int


def _upload_window(upserted: UploadRow) -> tuple[date, date] | None:
    """The local days the upload can have changed, or ``None`` for the whole history.

    A fresh activity touches only its own day. A re-upload can also replace an
    existing row, and the upsert reports that row's previous local day, so both
    days are covered. The days come back from the upsert statement itself, so
    no extra round trip is needed. If the current day is missing the range
    cannot be bounded and the caller invalidates everything.
    """
    current = upserted.local_day
    if current is None:
        return None
    previous = upserted.previous_local_day
    if previous is None:
        return current, current
    return min(current, previous), max(current, previous)


async def record_upload(
    athlete_id: UUID,
    repo: ActivityRepo,
    summary: dict[str, object],
    streams: Sequence[dict[str, object]],
    laps: list[dict[str, object]],
) -> UploadChange:
    await open_pool()
    async with get_pool().connection() as conn:
        upserted = await repo.upsert_upload(athlete_id, summary, streams, conn=conn)
        row = upserted.row
        if laps and not row.get("deduplicated"):
            await repo.upsert_laps(athlete_id, str(row["activity_id"]), laps, conn=conn)
        # The upsert can replace an existing activity, which may move it to
        # another day. Its previous local day bounds the change to the one or
        # two days involved; an unbounded range is only the fallback.
        window = _upload_window(upserted)
        generation = await record_invalidation(
            conn,
            athlete_id,
            ACTIVITY_CHANGE_SCOPES,
            "upload",
            day_from=window[0] if window else None,
            day_to=window[1] if window else None,
        )
    return UploadChange(row, generation)
