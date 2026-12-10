"""Deterministic prescription and pace-anchor resolution helpers for R1 materialization."""

from __future__ import annotations

from datetime import date
from typing import Final, cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_errors import DraftMissingError
from application.plan.plan_events import threshold_pace_midpoint
from application.plan.training_paces import (
    TrainingPaceStep,
    goal_training_paces,
    pace_anchors,
    pace_step_for_date,
    training_pace_history,
)
from domain.workout.plan_evidence import (
    format_plan_expression,
    plan_science_payload,
    session_science,
    work_quality_target,
)
from domain.workout.prescription import PACE_KEYS, session_distance_m, workout_segments
from domain.workout.tss_estimate import estimate_session_tss

MIN_FALLBACK_DISTANCE_M: Final = 1000.0
METERS_PER_KM: Final = 1000.0
SECONDS_PER_MIN: Final = 60.0

_RECENT_PACE_SQL: Final = """
SELECT COALESCE(SUM(a.duration_s), 0) AS total_s,
       COALESCE(SUM(a.distance_m), 0) AS total_m
FROM activity_compute a
WHERE a.athlete_id = %s AND a.is_race = false
  AND a.distance_m > 0 AND a.duration_s > 0
  AND translate(lower(a.sport), '_- ', '') IN (
      'run', 'trailrun', 'virtualrun', 'treadmillrun', 'indoorrun'
  )
  AND a.start_time >= now() - interval '42 days'
"""


async def _recent_run_pace_step(
    athlete_id: UUID, conn: AsyncConnection[DictRow]
) -> TrainingPaceStep | None:
    async with conn.cursor() as cur:
        _ = await cur.execute(_RECENT_PACE_SQL, (athlete_id,))
        row = await cur.fetchone()
    if row is None:
        return None
    total_s = float(cast(float | int, row["total_s"]) or 0.0)
    total_m = float(cast(float | int, row["total_m"]) or 0.0)
    if total_m < MIN_FALLBACK_DISTANCE_M or total_s <= 0.0:
        return None
    avg = total_s / (total_m / METERS_PER_KM)
    paces: dict[str, dict[str, float]] = {
        "easy": {"min": float(round(avg * 0.95)), "max": float(round(avg * 1.05))},
        "threshold": {"min": float(round(avg * 0.86)), "max": float(round(avg * 0.90))},
        "interval": {"min": float(round(avg * 0.79)), "max": float(round(avg * 0.83))},
    }
    return TrainingPaceStep(
        effective_from=date.min,
        paces=paces,
        intensity_anchor="recent-run-avg-pace",
        algorithm_version="activity-pace-fallback-v1",
        source_refs=("recent-run-avg-pace",),
    )


async def resolve_pace_step(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    goal: dict[str, object],
    event_day: date,
) -> TrainingPaceStep:
    """Resolve authoritative pace anchor for an athlete on ``event_day``."""
    history = await training_pace_history(athlete_id, event_day, conn)
    step = pace_step_for_date(history, event_day)
    if step is not None:
        return step
    goal_steps = goal_training_paces(goal)
    if goal_steps:
        return goal_steps[0]
    fallback = await _recent_run_pace_step(athlete_id, conn)
    if fallback is not None:
        return fallback
    raise DraftMissingError("缺少有效配速锚点（阈值、比赛目标或近期跑步记录均缺失），无法生成处方")


def build_prescription(
    training_type: str, duration_min: int, pace_step: TrainingPaceStep
) -> tuple[dict[str, object], float | None]:
    """Deterministically materialize full segments, distance, and TSS from a pace anchor."""
    pace_key = PACE_KEYS[training_type]
    pair = pace_step.paces.get(pace_key)
    if not pair or "min" not in pair or "max" not in pair:
        raise DraftMissingError(f"缺少 {pace_key} 配速区间，无法生成处方")
    pace_min = round(pair["min"])
    pace_max = round(pair["max"])
    segments = workout_segments(training_type, duration_min, pace_min, pace_max)
    distance_m = session_distance_m(segments, pace_min, pace_max)
    if distance_m is None or distance_m <= 0:
        mean_pace = (pace_min + pace_max) / 2.0
        distance_m = round((duration_min * SECONDS_PER_MIN / mean_pace) * METERS_PER_KM, 1)
    eff = pace_step.effective_from.isoformat() if pace_step.effective_from != date.min else None
    science = session_science(
        training_type,
        duration_min,
        pace_step.paces,
        pace_effective_from=eff,
        pace_source_refs=pace_step.source_refs,
        pace_anchor_model=pace_step.intensity_anchor,
        pace_anchors=cast(dict[str, object], pace_anchors(pace_step)),
    )
    t_mid = threshold_pace_midpoint(pace_step.paces)
    mean_pace = (pace_min + pace_max) / 2.0
    tss = estimate_session_tss(duration_min, mean_pace, t_mid) if t_mid and t_mid > 0 else None
    payload: dict[str, object] = {
        "version": 1,
        "type": training_type,
        "duration_min": duration_min,
        "pace_min_s_km": pace_min,
        "pace_max_s_km": pace_max,
        "predicted_distance_m": distance_m,
        **({"predicted_tss": tss} if tss is not None else {}),
        "segments": list(segments),
        **plan_science_payload(science),
        "quality_target": work_quality_target(segments),
        "display_line": format_plan_expression(science, segments),
    }
    return payload, tss
