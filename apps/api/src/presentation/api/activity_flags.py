"""Endpoints for ignoring, deleting and restoring activities.

Split from ``activities.py`` (which is at the repository's file-size limit)
and kept together because the operations are one story: an activity can be
taken out of the numbers temporarily (ignore), hidden entirely (delete), or
brought back either way (un-ignore / restore).

Both flags are excluded from derived numbers by the ``activity_compute`` view,
so every mutation here ends with a recompute — otherwise the stored PMC and
daily facts would keep describing a set of activities that no longer counts.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict

from application.activities.changes import (
    ActivityNotFoundError,
    set_ignored,
    set_ignored_bulk,
    set_race_flag,
    soft_delete_activity,
)
from application.activities.changes import (
    restore_activity as restore_soft_deleted,
)
from application.activities.ignore import list_ignored, list_trashed
from infrastructure.auth.models import Athlete
from infrastructure.repositories.activity import ActivityRepo
from presentation.api.activities import get_activity_repo
from presentation.api.schemas import RaceFlagResponse
from presentation.api.schemas_core import (
    BulkIgnoreRequest,
    BulkIgnoreResult,
    FlaggedActivity,
    IgnoreResult,
    RestoreResult,
)
from presentation.auth.deps import get_current_athlete
from presentation.errors import NotFoundError

router = APIRouter(prefix="/activities", tags=["activities"])

# Literal paths must be declared before ``/{activity_id}`` in the including
# router: FastAPI matches in registration order, so a later "/ignored" would be
# captured as an activity id and answer 404.
router.tags = ["activities"]


class RaceFlagUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    is_race: bool


@router.patch("/{activity_id}/race", response_model=RaceFlagResponse)
async def update_race_flag(
    activity_id: str,
    payload: RaceFlagUpdate,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> RaceFlagResponse:
    try:
        await set_race_flag(athlete.id, activity_id, payload.is_race)
    except ActivityNotFoundError as error:
        raise NotFoundError("activity not found") from error
    return RaceFlagResponse(activity_id=activity_id, is_race=payload.is_race)


@router.get("/ignored", response_model=list[FlaggedActivity])
async def get_ignored_activities(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> list[FlaggedActivity]:
    """Activities excluded from the numbers but still visible in lists."""
    return [FlaggedActivity.model_validate(row) for row in await list_ignored(athlete.id)]


@router.get("/trash", response_model=list[FlaggedActivity])
async def get_trashed_activities(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> list[FlaggedActivity]:
    """Soft-deleted activities, restorable."""
    return [FlaggedActivity.model_validate(row) for row in await list_trashed(athlete.id)]


@router.delete("/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_activity(
    activity_id: str,
    athlete: Athlete = Depends(get_current_athlete),
    repo: ActivityRepo = Depends(get_activity_repo),
) -> None:
    """Soft-delete: keep the row with ``deleted_at`` set.

    The athlete can restore it and the sync will not re-import it. Derived
    numbers exclude it immediately (they read ``activity_compute``).
    """
    # 软删除与「哪些派生数字失效」在同一事务里登记：活动已经退出统计，
    # 负荷、PMC、分类、目标进度和调整建议都不能再按旧的样子留着。
    try:
        await soft_delete_activity(athlete.id, activity_id)
    except ActivityNotFoundError as error:
        if await repo.exists(activity_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="activity belongs to another athlete"
            ) from error
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="activity not found"
        ) from error


@router.post("/{activity_id}/ignore", response_model=IgnoreResult)
async def ignore_activity(
    activity_id: str,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> IgnoreResult:
    """Exclude an activity from load, PMC, records and zone statistics.

    Unlike deletion the activity stays visible in lists, so the athlete can see
    where it went and undo the choice.
    """
    return await _set_ignored(athlete.id, activity_id, True)


@router.delete("/{activity_id}/ignore", response_model=IgnoreResult)
async def unignore_activity(
    activity_id: str,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> IgnoreResult:
    """Return an ignored activity to the numbers."""
    return await _set_ignored(athlete.id, activity_id, False)


@router.post("/{activity_id}/restore", response_model=RestoreResult)
async def restore_activity(
    activity_id: str,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> RestoreResult:
    """Undo a soft delete."""
    try:
        change = await restore_soft_deleted(athlete.id, activity_id)
    except ActivityNotFoundError as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="activity is not in the trash",
        ) from error
    return RestoreResult(
        activity_id=activity_id,
        deleted=False,
        recompute_status="queued",
        recompute_generation=change.generation,
    )


@router.post("/ignore", response_model=BulkIgnoreResult)
async def ignore_activities_bulk(
    payload: BulkIgnoreRequest,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> BulkIgnoreResult:
    """Ignore or un-ignore several activities at once.

    Bulk ignoring is the common case: a sync tends to deliver a batch of walks
    or commutes together, and clearing them one at a time is tedious.
    """
    change = await set_ignored_bulk(athlete.id, payload.activity_ids, payload.ignored)
    updated = change.updated
    return BulkIgnoreResult(
        updated=updated,
        ignored=payload.ignored,
        recompute_status="queued" if updated else None,
        recompute_generation=change.generation if updated else None,
    )


async def _set_ignored(athlete_id: UUID, activity_id: str, ignored: bool) -> IgnoreResult:
    try:
        change = await set_ignored(athlete_id, activity_id, ignored)
    except ActivityNotFoundError as error:
        raise NotFoundError("activity not found") from error
    return IgnoreResult(
        activity_id=activity_id,
        ignored=bool(change.ignored),
        recompute_status="queued",
        recompute_generation=change.generation,
    )
