"""Athlete profile: stable identity fields plus current thresholds.

Thresholds come from ``athlete_thresholds`` (time-versioned) rather than from
columns on ``athletes``. The merge below is deliberate about precedence:

* a value the athlete recorded wins;
* failing that, a measured value from their own data is offered as a fallback
  (resting HR from a wellness upload, maximum observed HR from an activity);
* failing that, the field is ``null`` — never a hard-coded default, because a
  plausible-looking invented threshold silently drives zone boundaries, TSS and
  training advice.

A write to ``PUT /athletes/me`` records a threshold step on the athlete's
local day and fills missing thresholds without overwriting earlier readings.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from application.athletes.profile_changes import update_profile
from application.thresholds.effective import (
    effective_from_inputs,
    load_threshold_inputs,
)
from domain.thresholds.resolver import ThresholdField
from infrastructure.auth.models import Athlete
from infrastructure.repositories.thresholds import ThresholdRepo
from presentation.api.schemas import AthleteMe, ThresholdHistoryEntry
from presentation.api.schemas_core import AthleteProfileUpdate
from presentation.auth.deps import get_current_athlete

router = APIRouter(prefix="/athletes", tags=["athletes"])

_PROFILE_COLS = (
    "name",
    "timezone",
    "dob",
    "sex",
    "weekly_training_days",
    "max_session_duration_min",
    "preferred_sport",
    "height_cm",
)
_THRESHOLD_COLS: tuple[ThresholdField, ...] = (
    "hr_max",
    "resting_hr",
    "lthr",
    "threshold_pace",
)


@router.get("/me/thresholds", response_model=list[ThresholdHistoryEntry])
async def threshold_history(
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> list[ThresholdHistoryEntry]:
    history = await ThresholdRepo().history(athlete.id)
    return [
        ThresholdHistoryEntry(
            effective_from=step.effective_from,
            hr_max=step.hr_max,
            resting_hr=step.resting_hr,
            lthr=step.lthr,
            threshold_pace=step.threshold_pace,
            source=step.source,
        )
        for step in history
    ]


@router.get("/me", response_model=AthleteMe)
async def me(athlete: Annotated[Athlete, Depends(get_current_athlete)]) -> AthleteMe:
    inputs = await load_threshold_inputs(athlete.id)
    thresholds = effective_from_inputs(inputs)
    row = inputs.profile or {}
    data: dict[str, object] = dict(row)
    data["id"] = str(athlete.id)
    data.setdefault("email", athlete.email)
    data.update({field: getattr(thresholds, field).value for field in _THRESHOLD_COLS})
    return AthleteMe.model_validate(data)


@router.put("/me", response_model=AthleteMe)
async def update_me(
    body: AthleteProfileUpdate,
    athlete: Annotated[Athlete, Depends(get_current_athlete)],
) -> AthleteMe:
    supplied = body.model_dump(exclude_unset=True)
    notif_prefs = supplied.pop("notification_prefs", None)
    profile_values: dict[str, object] = {
        column: supplied[column] for column in _PROFILE_COLS if column in supplied
    }
    if notif_prefs is not None:
        profile_values["notification_prefs"] = notif_prefs
    threshold_values: dict[str, object] = {
        field: supplied[field] for field in _THRESHOLD_COLS if supplied.get(field) is not None
    }
    await update_profile(athlete.id, profile_values, threshold_values)
    return await me(athlete)
