"""Weight tracking endpoints — backed by health_wellness.weight column."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field

from application.athletes.changes import clear_weight, record_weight
from infrastructure.auth.models import Athlete
from infrastructure.repositories.weight import WeightRepo
from presentation.api.analytics_health_contracts import (
    WeightDeleteResponse,
    WeightEntryResponse,
    WeightListResponse,
    WeightTrendResponse,
)
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/weight", tags=["weight"])


class WeightUpsert(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    date: date
    weight_kg: float = Field(gt=0, le=500)
    body_fat_pct: float | None = Field(default=None, ge=1, le=80)


def get_weight_repo() -> WeightRepo:
    return WeightRepo()


@router.get("", response_model=WeightListResponse)
async def list_weight(
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[WeightRepo, Depends(get_weight_repo)],
) -> WeightListResponse:
    """List weight entries in a date range plus 30-day trend stats."""
    entries = await repo.list_entries(athlete.id, start, end)
    stats = await repo.get_trend_stats(athlete.id)
    return WeightListResponse(
        entries=[WeightEntryResponse.model_validate(entry) for entry in entries],
        stats=WeightTrendResponse.model_validate(stats),
    )


@router.post("", response_model=WeightEntryResponse, status_code=status.HTTP_201_CREATED)
async def upsert_weight(
    body: WeightUpsert,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[WeightRepo, Depends(get_weight_repo)],
) -> WeightEntryResponse:
    """Create or update a weight entry for the authenticated athlete on a given day."""
    change = await record_weight(athlete.id, body.date, body.weight_kg, repo)
    if change.row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="weight entry not found")
    return WeightEntryResponse.model_validate(change.row)


@router.delete("/{target_date}", response_model=WeightDeleteResponse)
async def delete_weight(
    target_date: date,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[WeightRepo, Depends(get_weight_repo)],
) -> WeightDeleteResponse:
    """Delete (nullify) weight for a given date."""
    change = await clear_weight(athlete.id, target_date, repo)
    if change.row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="weight entry not found")
    return WeightDeleteResponse(status="deleted")
