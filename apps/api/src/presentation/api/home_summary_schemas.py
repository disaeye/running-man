from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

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
from presentation.api.athlete_grade import AthleteGradeResponse
from presentation.api.gear import ShoeResponse
from presentation.api.goal_schemas import GoalResponse
from presentation.api.insights_ability import AbilitySnapshotResponse
from presentation.api.plan_adjustment_responses import AdjustmentListResponse
from presentation.api.plan_state_contracts import ActivePlanResponse
from presentation.api.schemas import (
    ActivityStatsResponse,
    ActivitySummary,
    AthleteMe,
    CalendarEvent,
    ThresholdHistoryEntry,
)
from presentation.api.strength_v2_schemas import KineticChainAnalyticsResponse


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
