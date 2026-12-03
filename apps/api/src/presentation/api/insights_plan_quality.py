"""Plan-quality score and an explicit, completeness-aware load comparison."""

from datetime import date
from math import isfinite
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from domain.insights.plan_quality import compute_plan_quality
from domain.insights.session_domains import aggregate_domain_seconds, domain_share
from domain.time import today_in_zone
from infrastructure.auth.models import Athlete
from presentation.api.analytics_insight_contracts import PlanQualityResponse
from presentation.api.insights_helpers import _date_range, _insight_inputs, _quality_message
from presentation.auth.deps import get_current_athlete

router = APIRouter()


def _tss_summary(rows: list[dict[str, object]], key: str) -> tuple[float, bool]:
    measured: list[float] = []
    for row in rows:
        value = row.get(key)
        if isinstance(value, bool) or not isinstance(value, int | float):
            continue
        if isfinite(value) and value >= 0:
            measured.append(float(value))
    return sum(measured), len(measured) == len(rows)


@router.get("/plan-quality", response_model=PlanQualityResponse)
async def get_plan_quality(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
) -> PlanQualityResponse:
    range_start, range_end = _date_range(start, end, today_in_zone(athlete.timezone))
    events, activities, classifications = await _insight_inputs(athlete.id, range_start, range_end)
    quality = compute_plan_quality(
        events, activities, range_start, range_end, classifications, timezone=athlete.timezone
    )
    seconds = aggregate_domain_seconds(classifications)
    planned_tss, planned_complete = _tss_summary(events, "predicted_tss")
    actual_tss, actual_complete = _tss_summary(activities, "tss")
    return PlanQualityResponse.model_validate(
        {
            **quality,
            "message": _quality_message(quality),
            # Keep v1's numeric keys for older callers; comparisons use the nullable totals.
            "weekly_tss": actual_tss,
            "target_tss": planned_tss,
            "load_comparison": {
                "actual_tss": actual_tss if actual_complete else None,
                "planned_tss": planned_tss if planned_complete and events else None,
            },
            "key_sessions_completed": len(activities),
            "key_sessions_total": len(events),
            "concerns": quality["risks"] or quality["recommendations"],
            "work_domain_seconds": seconds,
            "work_domain_share": domain_share(seconds),
        }
    )
