import statistics
from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from application.athletes.changes import record_soreness
from infrastructure.auth.models import Athlete
from infrastructure.repositories.wellness import WellnessRepo
from presentation.api.analytics_health_contracts import (
    SleepAggregatesResponse,
    SleepAnalysisResponse,
    SleepNightResponse,
    WellnessEntryResponse,
)
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/wellness", tags=["wellness"])


def get_wellness_repo() -> WellnessRepo:
    return WellnessRepo()


class WellnessRatingUpdate(BaseModel):
    day: date
    soreness: int | None = Field(default=None, ge=1, le=4)


SLEEP_TARGET_SECS = 7 * 3600  # 7-hour target per night
MIN_SAMPLES_FOR_STDEV = 2


def _has_positive_num(value: object) -> bool:
    return isinstance(value, (int, float)) and value > 0


def _has_sleep_record(row: dict[str, object]) -> bool:
    return any(
        _has_positive_num(row.get(key))
        for key in ("sleep_secs", "deep_sleep_s", "rem_sleep_s", "light_sleep_s")
    )


@router.get("", response_model=list[WellnessEntryResponse], deprecated=True)
async def get_wellness(
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> list[WellnessEntryResponse]:
    rows = await WellnessRepo().list_range(athlete.id, start, end)
    return [WellnessEntryResponse.model_validate(row) for row in rows]


@router.put("/ratings", response_model=WellnessEntryResponse)
async def update_wellness_rating(
    payload: WellnessRatingUpdate,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    repo: Annotated[WellnessRepo, Depends(get_wellness_repo)],
) -> WellnessEntryResponse:
    change = await record_soreness(athlete.id, payload.day, payload.soreness, repo)
    if change.row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="wellness entry not found"
        )
    return WellnessEntryResponse.model_validate(change.row)


async def _fetch_sleep_data(athlete_id: UUID, start: date, end: date) -> list[dict[str, object]]:
    """Fetch sleep-related columns from health_wellness for a date range."""
    return await WellnessRepo().sleep_range(athlete_id, start, end)


def _compute_sleep_aggregates(
    rows: list[dict[str, object]],
) -> dict[str, object | None]:
    """Compute 7-day sleep aggregates from the last 7 nights with measured sleep."""
    valid_values = [
        float(v)
        for r in rows
        if isinstance((v := r.get("sleep_secs")), (int, float)) and v > 0
    ]
    values = valid_values[-7:]
    if not values:
        return {
            "avg_total_sleep_7d": None,
            "sleep_debt_7d": None,
            "consistency_score": None,
        }
    avg_val = sum(values) / len(values)
    debt = sum(v - SLEEP_TARGET_SECS for v in values)
    if len(values) >= MIN_SAMPLES_FOR_STDEV:
        cv = statistics.stdev(values) / avg_val
        consistency = max(0, min(100, round(100 - cv * 100)))
    else:
        consistency = None
    return {
        "avg_total_sleep_7d": round(avg_val),
        "sleep_debt_7d": round(debt),
        "consistency_score": consistency,
    }


@router.get("/sleep", response_model=SleepAnalysisResponse, deprecated=True)
async def get_sleep_analysis(
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> SleepAnalysisResponse:
    """Dedicated sleep analysis endpoint returning per-night breakdown + 7d aggregates.

    Filters out wellness rows that contain no sleep duration or sleep stages (for
    example a same-day row created by steps/weight before sleep has synced) so
    sleep charts and 7-day aggregates never display blank nights or diluted means.
    """
    rows = await _fetch_sleep_data(athlete.id, start, end)
    sleep_rows = [row for row in rows if _has_sleep_record(row)]
    nights = [
        SleepNightResponse.model_validate(
            {
                "date": row["day"],
                "sleep_start": row.get("sleep_start"),
                "sleep_end": row.get("sleep_end"),
                "total_sleep_s": row.get("sleep_secs"),
                "deep_sleep_s": row.get("deep_sleep_s"),
                "rem_sleep_s": row.get("rem_sleep_s"),
                "light_sleep_s": row.get("light_sleep_s"),
                "awake_count": None,
                "sleep_score": row.get("sleep_score"),
                "awake_sleep_s": row.get("awake_sleep_s"),
                "sleep_quality": row.get("sleep_quality"),
                "avg_sleeping_hr": row.get("avg_sleeping_hr"),
                "sleep_stages": row.get("sleep_stages"),
                "sleep_source": row.get("sleep_source"),
            }
        )
        for row in sleep_rows
    ]
    aggregates = SleepAggregatesResponse.model_validate(_compute_sleep_aggregates(sleep_rows))
    return SleepAnalysisResponse(nights=nights, aggregates=aggregates)
