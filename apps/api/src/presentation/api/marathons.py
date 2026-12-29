"""Marathon event catalog search and periodic sync endpoints."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field

from application.marathons.live_refresh import ensure_projected_editions, refresh_event_live
from application.marathons.sync_service import ensure_catalog_seeded, sync_marathon_catalog
from infrastructure.auth.models import Athlete
from infrastructure.repositories.marathons import MarathonCatalogRepo
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/marathons", tags=["marathons"])


class MarathonEditionItem(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    edition_id: str
    event_key: str
    year: int
    race_date: date | None = None
    date_status: str
    distances: list[str] = Field(default_factory=list)
    registration_url: str | None = None
    source: str
    synced_at: datetime


class MarathonEventItem(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    event_key: str
    name_zh: str
    name_en: str | None = None
    country_code: str
    country_zh: str
    province_zh: str | None = None
    city_zh: str
    lat: float | None = None
    lng: float | None = None
    certifications: list[str] = Field(default_factory=list)
    series: list[str] = Field(default_factory=list)
    distances: list[str] = Field(default_factory=list)
    typical_month: int | None = None
    official_url: str | None = None
    elevation_m: int | None = None
    elevation_gain_m: int | None = None
    course_profile: str | None = None
    course_summary: str | None = None
    cutoff_hours: float | None = None
    source: str
    synced_at: datetime
    next_edition: MarathonEditionItem | None = None
    editions: list[MarathonEditionItem] = Field(default_factory=list)


class MarathonSyncRunItem(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    run_id: str
    source: str
    status: str
    events_upserted: int
    editions_upserted: int
    error_message: str | None = None
    started_at: datetime
    finished_at: datetime | None = None


class MarathonSyncStatusResponse(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    total_events: int
    total_editions: int
    last_run: MarathonSyncRunItem | None = None


class MarathonSyncTriggerResponse(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    status: str
    events_upserted: int
    editions_upserted: int
    remote_feed_status: str
    remote_error: str | None = None


def get_marathon_repo() -> MarathonCatalogRepo:
    return MarathonCatalogRepo()


@router.get("", response_model=list[MarathonEventItem])
async def list_marathons(
    _athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[MarathonCatalogRepo, Depends(get_marathon_repo)],
    q: Annotated[str | None, Query()] = None,
    country_code: Annotated[str | None, Query()] = None,
    series: Annotated[str | None, Query()] = None,
    certification: Annotated[str | None, Query()] = None,
    distance: Annotated[str | None, Query()] = None,
    upcoming_only: Annotated[bool, Query()] = False,
) -> list[MarathonEventItem]:
    await ensure_catalog_seeded(repo)
    rows = await repo.list_events(
        q=q,
        country_code=country_code,
        series=series,
        certification=certification,
        distance=distance,
        upcoming_only=upcoming_only,
    )
    items: list[MarathonEventItem] = []
    for row in rows:
        editions = row.get("editions")
        if isinstance(editions, list):
            row["editions"] = ensure_projected_editions(row, editions)
        items.append(MarathonEventItem.model_validate(row))
    return items


@router.get("/sync-status", response_model=MarathonSyncStatusResponse)
async def get_marathon_sync_status(
    _athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[MarathonCatalogRepo, Depends(get_marathon_repo)],
) -> MarathonSyncStatusResponse:
    await ensure_catalog_seeded(repo)
    status_data = await repo.get_sync_status()
    return MarathonSyncStatusResponse.model_validate(status_data)


@router.post("/sync", response_model=MarathonSyncTriggerResponse)
async def trigger_marathon_sync(
    _athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[MarathonCatalogRepo, Depends(get_marathon_repo)],
) -> MarathonSyncTriggerResponse:
    report = await sync_marathon_catalog(repo=repo)
    return MarathonSyncTriggerResponse.model_validate(report)


class MarathonLiveRefreshResponse(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    event_key: str
    status: str
    editions_updated: int
    message: str


@router.post("/{event_key}/refresh", response_model=MarathonLiveRefreshResponse)
async def refresh_marathon_live(
    event_key: str,
    _athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[MarathonCatalogRepo, Depends(get_marathon_repo)],
) -> MarathonLiveRefreshResponse:
    await ensure_catalog_seeded(repo)
    report = await refresh_event_live(event_key, repo)
    return MarathonLiveRefreshResponse.model_validate({"event_key": event_key, **report})
