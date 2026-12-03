"""Strength exercise catalog search, preset templates, and kinetic-chain analytics routes."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query

from infrastructure.auth.models import Athlete
from infrastructure.repositories.strength_catalog import ExerciseCatalogRepo
from infrastructure.repositories.strength_kinetic_analytics import StrengthKineticAnalyticsRepo
from presentation.api.strength_v2_schemas import (
    ExerciseCatalogItem,
    ExerciseCatalogResponse,
    KineticChainAnalyticsResponse,
    StrengthTemplatesResponse,
)
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/strength", tags=["strength"])


@dataclass(slots=True)
class CatalogQuery:
    q: str | None = Query(default=None, max_length=120)
    scope: str = Query(default="runner", pattern="^(runner|all)$")
    category: str | None = Query(default=None, max_length=30)
    equipment: str | None = Query(default=None, max_length=40)
    chain: str | None = Query(default=None, max_length=30)
    limit: int = Query(default=40, ge=1, le=100)
    offset: int = Query(default=0, ge=0)


def _catalog_repo() -> ExerciseCatalogRepo:
    return ExerciseCatalogRepo()


def _kinetic_repo() -> StrengthKineticAnalyticsRepo:
    return StrengthKineticAnalyticsRepo()


@router.get("/catalog", response_model=ExerciseCatalogResponse)
async def search_exercise_catalog(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[ExerciseCatalogRepo, Depends(_catalog_repo)],
    filters: Annotated[CatalogQuery, Depends()],
) -> ExerciseCatalogResponse:
    _ = athlete
    rows, total_matching, runner_count, all_count = await repo.search_catalog(
        q=filters.q,
        scope=filters.scope,
        category=filters.category,
        equipment=filters.equipment,
        chain=filters.chain,
        limit=filters.limit,
        offset=filters.offset,
    )
    items = [ExerciseCatalogItem.model_validate(r) for r in rows]
    return ExerciseCatalogResponse(
        items=items,
        total_matching=total_matching,
        runner_count=runner_count,
        all_count=all_count,
        offset=filters.offset,
        limit=filters.limit,
    )


@router.get("/templates", response_model=StrengthTemplatesResponse)
async def list_strength_templates(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[ExerciseCatalogRepo, Depends(_catalog_repo)],
) -> StrengthTemplatesResponse:
    _ = athlete
    templates = await repo.list_resolved_templates()
    return StrengthTemplatesResponse.model_validate({"templates": templates})


@router.get("/analytics/kinetic-chains", response_model=KineticChainAnalyticsResponse)
async def get_kinetic_chain_analytics(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[StrengthKineticAnalyticsRepo, Depends(_kinetic_repo)],
    days: int = Query(default=28, ge=7, le=365),
    from_date: date | None = None,
    to_date: date | None = None,
) -> KineticChainAnalyticsResponse:
    if from_date is None and to_date is None:
        summary = await repo.get_kinetic_summary(athlete.id, days=days)
    elif from_date is None or to_date is None or from_date > to_date:
        raise HTTPException(status_code=422, detail="Provide both dates in ascending order")
    else:
        summary = await repo.get_kinetic_summary(athlete.id, date_range=(from_date, to_date))
    return KineticChainAnalyticsResponse.model_validate(summary)
