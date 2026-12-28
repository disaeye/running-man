"""Runner's Marathon Passport API: stamps across 5k/10k/half/marathon and progress."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from application.marathons.sync_service import ensure_catalog_seeded
from domain.race.passport import build_passport_summary, stamp_from_row
from infrastructure.auth.models import Athlete
from infrastructure.repositories.marathons import MarathonCatalogRepo
from presentation.api.race_results_contracts import DistanceCategory
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/passport", tags=["passport"])


class PassportDistanceCount(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    distance_category: DistanceCategory
    count: int


class PassportLitCity(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    city_zh: str
    province_zh: str | None = None
    country_zh: str | None = None
    country_code: str | None = None
    lat: float | None = None
    lng: float | None = None
    count: int


class PassportPersonalBest(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    distance_category: DistanceCategory
    time_s: int | None = None
    event_name: str | None = None
    race_date: date | None = None
    result_id: str | None = None


class PassportSeriesProgress(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    series_key: str
    title: str
    completed_count: int
    total_count: int
    completed_event_keys: list[str] = Field(default_factory=list)
    target_event_keys: list[str] = Field(default_factory=list)


class PassportStampItem(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    id: str
    event_name: str
    distance_category: DistanceCategory
    time_s: int
    race_date: date
    a1_certified: bool
    activity_id: str | None = None
    marathon_event_key: str | None = None
    marathon_edition_id: str | None = None
    bib_number: str | None = None
    gun_time_s: int | None = None
    notes: str | None = None
    country_code: str | None = None
    country_zh: str | None = None
    province_zh: str | None = None
    city_zh: str | None = None
    lat: float | None = None
    lng: float | None = None
    certifications: list[str] = Field(default_factory=list)
    series: list[str] = Field(default_factory=list)
    created_at: datetime


class MarathonPassportResponse(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    total_finishes: int
    counts_by_distance: list[PassportDistanceCount] = Field(default_factory=list)
    a1_certified_count: int
    countries_count: int
    provinces_count: int
    cities_count: int
    lit_cities: list[PassportLitCity] = Field(default_factory=list)
    personal_bests: list[PassportPersonalBest] = Field(default_factory=list)
    series_progress: list[PassportSeriesProgress] = Field(default_factory=list)
    stamps: list[PassportStampItem] = Field(default_factory=list)


def get_marathon_repo() -> MarathonCatalogRepo:
    return MarathonCatalogRepo()


@router.get("", response_model=MarathonPassportResponse)
async def get_marathon_passport(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[MarathonCatalogRepo, Depends(get_marathon_repo)],
) -> MarathonPassportResponse:
    await ensure_catalog_seeded(repo)
    rows = await repo.list_passport_rows(athlete.id)
    summary = build_passport_summary([stamp_from_row(row) for row in rows])
    stamps: list[PassportStampItem] = []
    for row in rows:
        item = dict(row)
        item["certifications"] = (
            row["certifications"] if isinstance(row.get("certifications"), list) else []
        )
        item["series"] = row["series"] if isinstance(row.get("series"), list) else []
        stamps.append(PassportStampItem.model_validate(item))
    return MarathonPassportResponse.model_validate({**summary, "stamps": stamps})
