from __future__ import annotations

from datetime import date, datetime, time
from uuid import UUID, uuid5
from zoneinfo import ZoneInfo

from domain.workout.plan_evidence import plan_science_payload, work_quality_target
from domain.workout.plan_generator import PlannedDay
from domain.workout.prescription import session_distance_m

PLAN_NAMESPACE = UUID("cb6e2c29-61e6-43ff-ae44-2da0224a93c8")


def event_record(
    athlete_id: UUID,
    goal_id: UUID,
    sport: str,
    event_day: date,
    day: PlannedDay,
    phase_name: str,
    timezone: ZoneInfo,
    predicted_tss: float | None = None,
) -> dict[str, object]:
    event_id = f"plan:{goal_id}:{uuid5(PLAN_NAMESPACE, f'{goal_id}:{event_day.isoformat()}')}"
    start_time = datetime.combine(event_day, time(hour=6), tzinfo=timezone)
    name = f"{day.description}（{day.duration_min} 分钟）" if day.duration_min else day.description
    science_payload = plan_science_payload(day.science) if day.science else {}
    prescription = {
        "version": 1,
        "type": day.workout_type,
        "duration_min": day.duration_min,
        "pace_min_s_km": day.pace_min_s_km,
        "pace_max_s_km": day.pace_max_s_km,
        "segments": list(day.workout_segments),
        "phase": phase_name,
        **science_payload,
        "quality_target": work_quality_target(day.workout_segments),
        "display_line": day.display_line,
    }
    # 目标距离：从步骤与配速区间算出。没有配速时算不出距离，
    # 课表因此不声明距离目标，而不是给一个编出来的数字。
    distance_m = session_distance_m(day.workout_segments, day.pace_min_s_km, day.pace_max_s_km)
    return {
        "event_id": event_id,
        "athlete_id": athlete_id,
        "start_time": start_time,
        "name": name,
        "predicted_tss": predicted_tss,
        "predicted_distance_m": distance_m,
        "sport_type": sport,
        "plan_goal_id": goal_id,
        "plan_source": "generator",
        "training_type": day.workout_type,
        "workout_prescription": prescription,
        "preview": {
            "event_id": event_id,
            "date": event_day.isoformat(),
            "name": name,
            "training_type": day.workout_type,
            "category": "workout",
            "duration_min": day.duration_min,
            "predicted_tss": predicted_tss,
            "predicted_distance_m": distance_m,
            "pace_min_s_km": day.pace_min_s_km,
            "pace_max_s_km": day.pace_max_s_km,
            "segments": list(day.workout_segments),
            "phase": phase_name,
            **science_payload,
            "quality_target": work_quality_target(day.workout_segments),
            "display_line": day.display_line,
        },
    }


def race_event_record(
    athlete_id: UUID,
    goal_id: UUID,
    sport: str,
    event_day: date,
    title: str,
    race_distance_m: float,
    timezone: ZoneInfo,
) -> dict[str, object]:
    event_id = f"plan:{goal_id}:{uuid5(PLAN_NAMESPACE, f'{goal_id}:{event_day.isoformat()}')}"
    start_time = datetime.combine(event_day, time(hour=6), tzinfo=timezone)
    name = f"比赛日 · {title}"
    return {
        "event_id": event_id,
        "athlete_id": athlete_id,
        "start_time": start_time,
        "name": name,
        "predicted_tss": None,
        "predicted_distance_m": race_distance_m,
        "sport_type": sport,
        "category": "workout",
        "plan_goal_id": goal_id,
        "plan_source": "generator",
        "training_type": "race",
        "workout_prescription": None,
        "preview": {
            "event_id": event_id,
            "date": event_day.isoformat(),
            "name": name,
            "training_type": "race",
            "category": "workout",
            "duration_min": 0,
            "predicted_distance_m": race_distance_m,
            "pace_min_s_km": None,
            "pace_max_s_km": None,
            "segments": [],
            "phase": "race",
        },
    }


# 计划写入（替换、阶段、课表）已移至 plan_writes.py。
