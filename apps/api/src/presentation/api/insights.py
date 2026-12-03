from collections.abc import Sequence
from datetime import date, datetime, timedelta
from typing import Annotated, cast

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict

from application.computation.orchestration import enqueue_activity_recompute
from application.insights import service as insights_service
from application.thresholds.effective import resolve_effective_thresholds
from domain.insights.hard_days import detect_consecutive_hard_days
from domain.insights.prs import (
    compute_ride_prs,
    compute_run_prs,
    is_ride_sport,
    is_run_sport,
)
from domain.insights.sampled_hr_zones import sampled_hr_distribution
from domain.insights.taper import assess_taper
from domain.insights.weekly_progress import compute_weekly_progress
from domain.insights.zone_schemes import scheme_for
from domain.insights.zones import ZoneOverrideLike, weekly_breakdown
from domain.time import today_in_zone
from infrastructure.auth.models import Athlete
from infrastructure.repositories.insight_reads import InsightReadRepo
from infrastructure.repositories.thresholds import ThresholdRepo
from infrastructure.repositories.zone_overrides import list_overrides
from infrastructure.repositories.zone_scheme import get_hr_scheme
from presentation.api import insights_plan_quality
from presentation.api.analytics_insight_contracts import (
    HardDayRangeResponse,
    IntensityDistributionResponse,
    RecomputeResponse,
    RidePersonalRecordResponse,
    RunPersonalRecordResponse,
    TaperResponse,
    TrainingRecommendationResponse,
    WeeklyProgressResponse,
)
from presentation.api.insights_activity_queries import _all_activities
from presentation.api.insights_contracts import intensity_distribution_item
from presentation.api.insights_helpers import (
    _activities_with_power,
    _ctl_value,
    _daily_loads_for_range,
    _date_range,
    _insight_inputs,
    _positive_int,
    _power_streams_for_activities,
    _ride_record,
    _run_record,
    _tss_value,
    _zone_seconds,
    _zones_at,
)
from presentation.api.readiness_contract import ReadinessResponse, build_readiness_response
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/insights", tags=["insights"])
router.include_router(insights_plan_quality.router)

RECOMPUTE_MAX_DAYS = 365


class RecomputeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    from_date: date | None = None
    to_date: date | None = None


@router.get("/intensity-distribution", response_model=list[IntensityDistributionResponse])
async def get_intensity_distribution(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> list[IntensityDistributionResponse]:
    """Weekly time-in-zone for running activities.

    Running only: the zone boundaries come from running thresholds, so a ride
    or a strength session bucketed with them would report intensities it never
    reached. Time is counted only between adjacent valid heart-rate samples
    up to 30 seconds apart, never inferred from the full activity duration.
    """
    range_start, range_end = _date_range(start, end, today_in_zone(athlete.timezone))
    _, all_activities, classifications = await _insight_inputs(athlete.id, range_start, range_end)
    activities = [row for row in all_activities if is_run_sport(str(row.get("sport")))]
    seconds_by_activity = await InsightReadRepo().heart_rate_interval_seconds(
        athlete.id, activities
    )
    if not seconds_by_activity:
        return []
    thresholds = await ThresholdRepo().history(athlete.id)
    effective = await resolve_effective_thresholds(athlete.id)
    overrides = cast(Sequence[ZoneOverrideLike], await list_overrides(athlete.id))
    scheme = scheme_for(await get_hr_scheme(athlete.id))
    fallback_hr_max = _positive_int(effective.hr_max.value)
    fallback_resting_hr = _positive_int(effective.resting_hr.value)
    distributions = []
    for row in activities:
        seconds = seconds_by_activity.get(str(row["activity_id"]))
        timestamp = row.get("start_time")
        if not seconds or not isinstance(timestamp, datetime):
            continue
        zones = _zones_at(
            thresholds,
            scheme,
            timestamp,
            athlete.timezone,
            overrides,
            fallback_hr_max,
            fallback_resting_hr,
        )
        if distribution := sampled_hr_distribution(timestamp, seconds, zones, athlete.timezone):
            distributions.append(distribution)
    weekly = weekly_breakdown(distributions, classifications)
    return [
        intensity_distribution_item(row, _zone_seconds(cast(dict[str, float], row["by_zone"])))
        for row in weekly
    ]


@router.get(
    "/personal-records",
    response_model=list[RunPersonalRecordResponse | RidePersonalRecordResponse],
)
async def get_personal_records(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    sport: str | None = Query(default=None),
) -> list[RunPersonalRecordResponse | RidePersonalRecordResponse]:
    activities = await _all_activities(athlete.id, sport)
    records: list[RunPersonalRecordResponse | RidePersonalRecordResponse] = []
    run_activities = [row for row in activities if is_run_sport(str(row.get("sport")))]
    ride_activities = [row for row in activities if is_ride_sport(str(row.get("sport")))]
    if sport is None or any(is_run_sport(str(row.get("sport"))) for row in activities):
        records.extend(
            RunPersonalRecordResponse.model_validate(_run_record(row))
            for row in compute_run_prs(run_activities)
        )
    if sport is None or any(is_ride_sport(str(row.get("sport"))) for row in activities):
        powers = await _power_streams_for_activities(athlete.id, ride_activities)
        ride_prs = compute_ride_prs(_activities_with_power(ride_activities, powers))
        records.extend(
            RidePersonalRecordResponse.model_validate(_ride_record(row)) for row in ride_prs
        )
    return records


@router.get("/weekly-progress", response_model=list[WeeklyProgressResponse])
async def get_weekly_progress(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> list[WeeklyProgressResponse]:
    range_start, range_end = _date_range(start, end, today_in_zone(athlete.timezone))
    events, activities, classifications = await _insight_inputs(athlete.id, range_start, range_end)
    weekly_progress = compute_weekly_progress(
        events, activities, range_start, range_end, classifications, timezone=athlete.timezone
    )
    return [WeeklyProgressResponse.model_validate(row) for row in weekly_progress]


@router.get("/taper", response_model=TaperResponse)
async def get_taper(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
    race_date: Annotated[date | None, Query(alias="race_date")] = None,
) -> TaperResponse:
    range_start, range_end = _date_range(start, end, today_in_zone(athlete.timezone))
    loads = await _daily_loads_for_range(athlete.id, range_start, range_end)
    assessment = assess_taper(loads, race_date)
    return TaperResponse(
        is_tapering=assessment.is_tapering,
        freshness_ok=assessment.freshness_ok,
        recommended_reduction_pct=assessment.recommended_reduction_pct,
        days_to_race=assessment.days_to_race,
    )


@router.get("/hard-days", response_model=list[HardDayRangeResponse])
async def get_hard_days(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> list[HardDayRangeResponse]:
    range_start, range_end = _date_range(start, end, today_in_zone(athlete.timezone))
    loads = await _daily_loads_for_range(athlete.id, range_start, range_end)
    tss_values = [_tss_value(row) for row in loads]
    ctl_values = [_ctl_value(row) for row in loads]
    runs = detect_consecutive_hard_days(tss_values, ctl_values)
    return [
        HardDayRangeResponse(start_index=start_idx, end_index=end_idx)
        for start_idx, end_idx in runs
    ]


@router.get("/readiness", response_model=ReadinessResponse)
async def get_readiness(
    target_day: Annotated[date, Query(alias="date")],
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> ReadinessResponse:
    assessment = await insights_service.readiness_assessment(athlete.id, target_day)
    return build_readiness_response(
        target_day,
        assessment.readiness,
        assessment.wellness,
        assessment.loads,
    )


@router.get("/recommendation", response_model=TrainingRecommendationResponse)
async def get_recommendation(
    target_day: Annotated[date, Query(alias="date")],
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> TrainingRecommendationResponse:
    recommendation = await insights_service.training_recommendation(athlete.id, target_day)
    return TrainingRecommendationResponse.model_validate(recommendation)


@router.post("/recompute", response_model=RecomputeResponse)
async def recompute_insights(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    body: RecomputeRequest | None = None,
) -> RecomputeResponse:
    # A recompute job rebuilds every derived fact for the athlete, so it takes
    # no range. A supplied range is therefore only ever validated, never
    # forwarded, and the defaults below exist to make a one-sided request
    # checkable rather than to scope the work.
    now = today_in_zone(athlete.timezone)
    from_date = body.from_date if body and body.from_date else now - timedelta(days=90)
    to_date = body.to_date if body and body.to_date else now

    if (to_date - from_date).days > RECOMPUTE_MAX_DAYS:
        raise HTTPException(status_code=400, detail="Date range cannot exceed 365 days")
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="`to` must not precede `from`")

    generation = await enqueue_activity_recompute(athlete.id, "manual")
    return RecomputeResponse(
        recompute_status="queued",
        recompute_generation=generation,
    )
