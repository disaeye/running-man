"""Data source routing preferences and Android Health Connect wellness ingestion."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

from application.integrations.source_routing import (
    SourceChoice,
    normalize_source_preferences,
)
from infrastructure.auth.models import Athlete
from infrastructure.db.pool import get_pool
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.wellness import WellnessRepo
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/data-sources", tags=["data-sources"])


class DataSourcePreferencesPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    activities: SourceChoice = "intervals_icu"
    sleep: SourceChoice = "auto"
    recovery: SourceChoice = "auto"
    body: SourceChoice = "auto"


class DataSourceProviderStatus(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    source: Literal["intervals_icu", "health_connect"]
    connected: bool
    last_sync_at: datetime | None = None
    latest_day: date | None = None
    total_days: int = 0
    timeline_days: int = 0


class DataSourcePreferencesResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    preferences: DataSourcePreferencesPayload
    providers: list[DataSourceProviderStatus]


class SleepStageSegmentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stage: Literal["deep", "rem", "light", "awake"]
    start: datetime
    end: datetime
    duration_s: int = Field(ge=0)


class HealthConnectWellnessDayIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: date
    sleep_start: datetime | None = None
    sleep_end: datetime | None = None
    sleep_secs: int | None = Field(default=None, ge=0, le=86400)
    deep_sleep_s: int | None = Field(default=None, ge=0, le=86400)
    rem_sleep_s: int | None = Field(default=None, ge=0, le=86400)
    light_sleep_s: int | None = Field(default=None, ge=0, le=86400)
    awake_sleep_s: int | None = Field(default=None, ge=0, le=86400)
    sleep_stages: list[SleepStageSegmentIn] | None = None
    hrv: float | None = Field(default=None, gt=0, le=400)
    resting_hr: int | None = Field(default=None, ge=25, le=200)
    avg_sleeping_hr: int | None = Field(default=None, ge=25, le=200)
    weight: float | None = Field(default=None, gt=20, le=300)
    steps: int | None = Field(default=None, ge=0, le=200000)
    spo2: int | None = Field(default=None, ge=50, le=100)
    respiration_rate: float | None = Field(default=None, gt=0, le=80)
    active_kcal: int | None = Field(default=None, ge=0, le=20000)
    floors_climbed: int | None = Field(default=None, ge=0, le=500)


class HealthConnectSyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    days: list[HealthConnectWellnessDayIn] = Field(default_factory=list, max_length=120)


class HealthConnectSyncResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    synced_days: int
    sleep_days: int
    sleep_timeline_days: int
    hrv_days: int
    rhr_days: int
    latest_day: date | None = None


async def _build_preferences_response(athlete: Athlete) -> DataSourcePreferencesResponse:
    repo = WellnessRepo()
    raw_prefs = await repo.get_source_preferences(athlete.id)
    prefs = normalize_source_preferences(raw_prefs)
    hc_stats = await repo.health_connect_summary(athlete.id)

    integ = await UserIntegrationRepo().get(athlete.id, "intervals_icu", get_pool())
    icu_connected = bool(integ and integ.get("connected"))
    icu_last_sync = integ.get("last_sync_at") if isinstance(integ, dict) else None

    providers = [
        DataSourceProviderStatus(
            source="intervals_icu",
            connected=icu_connected,
            last_sync_at=icu_last_sync if isinstance(icu_last_sync, datetime) else None,
        ),
        DataSourceProviderStatus(
            source="health_connect",
            connected=hc_stats["total_days"] > 0,
            latest_day=hc_stats["latest_day"],
            total_days=hc_stats["total_days"],
            timeline_days=hc_stats["timeline_days"],
        ),
    ]
    return DataSourcePreferencesResponse(
        preferences=DataSourcePreferencesPayload(**prefs),
        providers=providers,
    )


@router.get("/preferences", response_model=DataSourcePreferencesResponse)
async def get_data_source_preferences(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> DataSourcePreferencesResponse:
    return await _build_preferences_response(athlete)


@router.put("/preferences", response_model=DataSourcePreferencesResponse)
async def update_data_source_preferences(
    payload: DataSourcePreferencesPayload,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> DataSourcePreferencesResponse:
    normalized = normalize_source_preferences(payload.model_dump())
    await WellnessRepo().save_source_preferences(athlete.id, normalized)
    return await _build_preferences_response(athlete)


@router.post("/health-connect/sync", response_model=HealthConnectSyncResponse)
async def sync_health_connect_wellness(
    payload: HealthConnectSyncRequest,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> HealthConnectSyncResponse:
    repo = WellnessRepo()
    prefs = normalize_source_preferences(await repo.get_source_preferences(athlete.id))
    serialized_days = [
        {
            **d.model_dump(exclude={"sleep_stages"}),
            "sleep_stages": (
                [
                    {
                        "stage": seg.stage,
                        "start": seg.start.isoformat(),
                        "end": seg.end.isoformat(),
                        "duration_s": seg.duration_s,
                    }
                    for seg in d.sleep_stages
                ]
                if d.sleep_stages
                else None
            ),
        }
        for d in payload.days
    ]
    result = await repo.upsert_health_connect_days(athlete.id, serialized_days, prefs)
    return HealthConnectSyncResponse(**result)
