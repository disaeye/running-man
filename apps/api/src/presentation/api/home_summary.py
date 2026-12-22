from __future__ import annotations

import asyncio
from datetime import date, datetime, time, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict

from domain.time import today_in_zone
from infrastructure.auth.models import Athlete
from infrastructure.db.pool import get_pool
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.activity_stats import ActivityStatsRepo
from infrastructure.repositories.calendar import CalendarRepo
from infrastructure.repositories.gear import GearRepo
from infrastructure.repositories.goals import GoalsRepo
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.pmc import PmcRepo
from infrastructure.repositories.wellness import WellnessRepo
from presentation.api.activities import list_activities as read_activities
from presentation.api.activity_stats import get_activity_stats
from presentation.api.analytics_analysis_contracts import (
    CoachCaveatResponse,
    CoachContextReadinessResponse,
    CoachFreshnessEntryResponse,
    CoachPlanAdherenceResponse,
    CoachRecentLoadResponse,
    CoachRecommendationResponse,
    CoachRecoverySignalsResponse,
    RacePredictionResponse,
)
from presentation.api.analytics_health_contracts import WellnessEntryResponse
from presentation.api.analytics_insight_contracts import (
    PlanQualityResponse,
    RidePersonalRecordResponse,
    RunPersonalRecordResponse,
)
from presentation.api.analytics_performance_contracts import PmcPointResponse
from presentation.api.athlete_grade import AthleteGradeResponse, athlete_grade
from presentation.api.athletes import me, threshold_history
from presentation.api.calendar import list_events
from presentation.api.coach_context import get_coach_context
from presentation.api.gear import ShoeResponse, list_shoes
from presentation.api.goal_schemas import GoalResponse
from presentation.api.goals import list_goals
from presentation.api.insights import get_intensity_distribution
from presentation.api.insights_ability import AbilitySnapshotResponse, get_ability_current
from presentation.api.integrations import get_integration
from presentation.api.plan_adjustment_responses import AdjustmentListResponse
from presentation.api.plan_adjustments import list_adjustments
from presentation.api.plan_state import get_active_plan
from presentation.api.plan_state_contracts import ActivePlanResponse
from presentation.api.pmc import get_pmc
from presentation.api.race import _fetch_running_activities, get_effort_references, get_predict
from presentation.api.schemas import (
    ActivityStatsResponse,
    ActivitySummary,
    AthleteMe,
    CalendarEvent,
    ThresholdHistoryEntry,
)
from presentation.api.strength_v2_schemas import KineticChainAnalyticsResponse
from presentation.auth.deps import get_current_athlete


class DatedVo2maxResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    value: float
    day: date


class HomeIntegrationSummary(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    connected: bool
    last_sync_at: datetime | None = None
    last_sync_status: str | None = None


class HomeDataFreshnessSummary(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    activities: CoachFreshnessEntryResponse | None = None
    wellness: CoachFreshnessEntryResponse | None = None


class HomeCoachContextSummary(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    data_freshness: HomeDataFreshnessSummary
    recent_load: CoachRecentLoadResponse
    recovery_signals: CoachRecoverySignalsResponse
    plan_adherence: CoachPlanAdherenceResponse
    missing_data_caveats: list[CoachCaveatResponse]
    recommendation: CoachRecommendationResponse
    readiness: CoachContextReadinessResponse


class HomeIntensityDistributionPoint(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    bucket: date
    zone_seconds: list[int]
    distribution_type: str


class HomeSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    today: date
    profile: AthleteMe
    grade: AthleteGradeResponse
    lifetime: ActivityStatsResponse
    integration: HomeIntegrationSummary
    ability: AbilitySnapshotResponse
    thresholds: list[ThresholdHistoryEntry]
    records: list[RunPersonalRecordResponse | RidePersonalRecordResponse]
    coach_context: HomeCoachContextSummary
    wellness_90d: list[WellnessEntryResponse]
    latest_vo2max: DatedVo2maxResponse | None = None
    pmc_14d: list[PmcPointResponse]
    today_activities: list[ActivitySummary]
    today_events: list[CalendarEvent]
    intensity_28d: list[HomeIntensityDistributionPoint]
    plan_quality_28d: PlanQualityResponse
    kinetic_chains_14d: KineticChainAnalyticsResponse
    goals: list[GoalResponse]
    active_plan: ActivePlanResponse
    prediction: RacePredictionResponse
    shoes: list[ShoeResponse]
    adjustments: AdjustmentListResponse


router = APIRouter(prefix="/home", tags=["home"])

_EMPTY_PLAN_QUALITY = PlanQualityResponse(
    grade="B",
    score=0,
    strengths=[],
    risks=[],
    recommendations=[],
    message="",
    weekly_tss=0.0,
    target_tss=0.0,
    load_comparison=None,
    key_sessions_completed=0,
    key_sessions_total=0,
    concerns=[],
)
_EMPTY_KINETIC_CHAINS = KineticChainAnalyticsResponse(
    window_days=14,
    total_hard_sets=0,
    total_volume_kg=0.0,
    chains=[],
    exercises=[],
)
_EMPTY_PREDICTION = RacePredictionResponse(
    predictions=[],
    basis=None,
    confidence=None,
    data_sufficient=False,
)


async def _load_wellness_90d(
    athlete_id: object, start: date, end: date
) -> list[WellnessEntryResponse]:
    rows = await WellnessRepo().list_range(UUID(str(athlete_id)), start, end)
    return [WellnessEntryResponse.model_validate(row) for row in rows]


async def _load_latest_vo2max(athlete_id: object, end: date) -> DatedVo2maxResponse | None:
    latest = await WellnessRepo().latest_vo2max(UUID(str(athlete_id)), date(1970, 1, 1), end)
    if latest is None:
        return None
    day, value = latest
    return DatedVo2maxResponse(day=day, value=value)


@router.get("/summary", response_model=HomeSummaryResponse)
async def get_home_summary(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    target_day: Annotated[date | None, Query(alias="date")] = None,
) -> HomeSummaryResponse:
    target = target_day or today_in_zone(athlete.timezone)
    start_90 = target - timedelta(days=89)
    start_28 = target - timedelta(days=27)
    dt_start = datetime.combine(target, time.min)
    dt_end = datetime.combine(target, time.max)
    pool = get_pool()

    batch_a = asyncio.gather(
        me(athlete),
        athlete_grade(athlete),
        get_activity_stats(None, None, None, athlete, ActivityStatsRepo()),
        get_integration("intervals_icu", athlete, UserIntegrationRepo(), pool),
        get_ability_current(athlete),
        threshold_history(athlete),
    )
    batch_b = asyncio.gather(
        get_coach_context(target, athlete, PmcRepo(), CalendarRepo(), pool),
        _load_wellness_90d(athlete.id, start_90, target),
        _load_latest_vo2max(athlete.id, target),
        get_pmc(target - timedelta(days=13), target, None, athlete, PmcRepo()),
        read_activities(target, target, athlete, ActivityRepo()),
    )
    batch_c = asyncio.gather(
        list_events(dt_start, dt_end, athlete, CalendarRepo()),
        get_intensity_distribution(athlete, start_28, target),
        list_goals(athlete, GoalsRepo()),
        get_active_plan(athlete, None),
        list_shoes(athlete, GearRepo()),
        list_adjustments(athlete, None),
    )

    (
        (profile, grade, lifetime, raw_integration, ability, thresholds),
        (raw_coach, wellness_90d, latest_vo2max, pmc_14d, today_activities),
        (today_events, raw_intensity_28d, goals, active_plan, shoes, adjustments),
    ) = await asyncio.gather(batch_a, batch_b, batch_c)

    has_active_race_goal = any(
        g.status == "active" and g.race_distance_m is not None for g in goals
    )
    if has_active_race_goal:
        run_acts, refs = await asyncio.gather(
            _fetch_running_activities(athlete.id),
            get_effort_references(athlete),
        )
        prediction = await get_predict(run_acts, refs)
    else:
        prediction = _EMPTY_PREDICTION

    integration = HomeIntegrationSummary(
        connected=raw_integration.connected,
        last_sync_at=raw_integration.last_sync_at,
        last_sync_status=raw_integration.last_sync_status,
    )
    coach_context = HomeCoachContextSummary(
        data_freshness=HomeDataFreshnessSummary(
            activities=raw_coach.data_freshness.get("activities"),
            wellness=raw_coach.data_freshness.get("wellness"),
        ),
        recent_load=raw_coach.recent_load,
        recovery_signals=raw_coach.recovery_signals,
        plan_adherence=raw_coach.plan_adherence,
        missing_data_caveats=raw_coach.missing_data_caveats,
        recommendation=raw_coach.recommendation,
        readiness=raw_coach.readiness,
    )
    intensity_28d = [
        HomeIntensityDistributionPoint(
            bucket=item.bucket,
            zone_seconds=list(item.zone_seconds),
            distribution_type=item.distribution_type,
        )
        for item in raw_intensity_28d
    ]

    return HomeSummaryResponse(
        today=target,
        profile=profile,
        grade=grade,
        lifetime=lifetime,
        integration=integration,
        ability=ability,
        thresholds=thresholds,
        records=[],
        coach_context=coach_context,
        wellness_90d=wellness_90d,
        latest_vo2max=latest_vo2max,
        pmc_14d=pmc_14d,
        today_activities=today_activities,
        today_events=today_events,
        intensity_28d=intensity_28d,
        plan_quality_28d=_EMPTY_PLAN_QUALITY,
        kinetic_chains_14d=_EMPTY_KINETIC_CHAINS,
        goals=goals,
        active_plan=active_plan,
        prediction=prediction,
        shoes=shoes,
        adjustments=adjustments,
    )
