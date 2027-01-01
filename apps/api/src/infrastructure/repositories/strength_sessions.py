"""Single-transaction strength session persistence (manual or watch-linked)."""

from __future__ import annotations

from domain.run_classification.runner_naming import build_run_profile

import json
import uuid
from contextlib import nullcontext
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from uuid import UUID
from zoneinfo import ZoneInfo

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.repositories.strength_repository_helpers import connect, row_dict


@dataclass(frozen=True, slots=True)
class SessionSetInput:
    weight_kg: float | None
    reps: int
    duration_s: int | None
    rpe: float | None
    set_type: str | None
    rest_seconds: int | None
    is_per_side: bool
    completed: bool


@dataclass(frozen=True, slots=True)
class SessionExerciseInput:
    exercise_id: int
    order_index: int
    notes: str | None
    sets: list[SessionSetInput]


@dataclass(frozen=True, slots=True)
class StrengthSessionInput:
    day: date
    name: str | None
    duration_s: int | None
    rpe: int | None
    notes: str | None
    exercises: list[SessionExerciseInput]


def _epley_1rm(weight_kg: float | None, reps: int) -> float | None:
    if weight_kg is None or weight_kg <= 0 or reps <= 0:
        return None
    if reps == 1:
        return round(weight_kg, 2)
    return round(weight_kg * (1.0 + reps / 30.0), 2)


def _local_midday_utc(day: date, tz_name: str | None) -> datetime:
    try:
        tz = ZoneInfo(tz_name or "Asia/Shanghai")
    except ValueError:
        tz = ZoneInfo("Asia/Shanghai")
    return datetime.combine(day, time(12, 0), tzinfo=tz).astimezone(UTC)


def _compute_volume(exercises: list[SessionExerciseInput]) -> tuple[int, float]:
    total_sets = 0
    total_volume = 0.0
    for ex in exercises:
        for s in ex.sets:
            if not s.completed:
                continue
            total_sets += 1
            side_mult = 2.0 if s.is_per_side else 1.0
            if s.weight_kg is not None and s.weight_kg > 0 and s.reps > 0:
                total_volume += s.weight_kg * s.reps * side_mult
    return total_sets, round(total_volume, 1)


class StrengthSessionRepo:
    """Atomic read/write operations for structured strength sessions."""

    async def get_session_detail(
        self, athlete_id: UUID, activity_id: str
    ) -> dict[str, object] | None:
        act_sql = (
            "SELECT activity_id, start_time, sport, source, name, duration_s, "
            "avg_hr, rpe, source_training_load, raw_data "
            "FROM activity_summary "
            "WHERE activity_id = %s AND athlete_id = %s AND deleted_at IS NULL "
            "ORDER BY start_time DESC LIMIT 1"
        )
        ex_sql = (
            "SELECT we.id, we.exercise_id, we.order_index, we.notes, "
            "el.name_cn, el.name_en, el.category, el.equipment, "
            "el.runner_tier, el.runner_chain, el.metric_mode, el.is_unilateral, "
            "(el.gif_path IS NOT NULL OR el.thumb_path IS NOT NULL) AS has_media "
            "FROM workout_exercises we "
            "JOIN exercise_library el ON el.id = we.exercise_id "
            "WHERE we.activity_id = %s AND we.athlete_id = %s "
            "ORDER BY we.order_index, we.id"
        )
        sets_sql = (
            "SELECT ws.id, ws.workout_exercise_id, ws.set_number, ws.weight_kg, "
            "ws.reps, ws.duration_s, ws.is_per_side, ws.rpe, ws.set_type, "
            "ws.rest_seconds, ws.completed, ws.estimated_1rm_kg "
            "FROM workout_sets ws "
            "JOIN workout_exercises we ON we.id = ws.workout_exercise_id "
            "WHERE we.activity_id = %s AND we.athlete_id = %s "
            "ORDER BY ws.workout_exercise_id, ws.set_number, ws.id"
        )
        async with connect() as conn:
            act_row = await (await conn.execute(act_sql, (activity_id, athlete_id))).fetchone()
            if act_row is None:
                return None
            act = row_dict(act_row)
            prof = build_run_profile(act)
            if prof.get("display_title"):
                act["name"] = str(prof["display_title"])
            ex_rows = [
                row_dict(r)
                for r in await (await conn.execute(ex_sql, (activity_id, athlete_id))).fetchall()
            ]
            set_rows = [
                row_dict(r)
                for r in await (
                    await conn.execute(sets_sql, (activity_id, athlete_id))
                ).fetchall()
            ]

        sets_by_ex: dict[int, list[dict[str, object]]] = {}
        for sr in set_rows:
            ex_pk = int(str(sr["workout_exercise_id"]))
            sets_by_ex.setdefault(ex_pk, []).append(sr)
        for ex in ex_rows:
            ex["sets"] = sets_by_ex.get(int(str(ex["id"])), [])
        act["exercises"] = ex_rows
        return act

    async def save_session(
        self,
        athlete_id: UUID,
        payload: StrengthSessionInput,
        *,
        activity_id: str | None = None,
        connection: AsyncConnection[DictRow] | None = None,
    ) -> dict[str, object] | None:
        ex_ids = sorted({ex.exercise_id for ex in payload.exercises})
        context = nullcontext(connection) if connection is not None else connect()
        async with context as conn:
            async with conn.transaction():
                if ex_ids:
                    chk = await conn.execute(
                        "SELECT id FROM exercise_library WHERE id = ANY(%s)",
                        (ex_ids,),
                    )
                    found = {int(str(row_dict(r)["id"])) for r in await chk.fetchall()}
                    missing = [eid for eid in ex_ids if eid not in found]
                    if missing:
                        raise ValueError(f"动作 ID 不存在: {missing[0]}")

                tz_row = await (
                    await conn.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
                ).fetchone()
                tz_raw = row_dict(tz_row).get("timezone") if tz_row is not None else None
                tz_name = str(tz_raw) if tz_raw else "Asia/Shanghai"

                target_id = activity_id
                if target_id is None:
                    target_id = f"manual-str-{uuid.uuid4().hex[:12]}"
                    start_dt = _local_midday_utc(payload.day, tz_name)
                    raw_blob = json.dumps(
                        {
                            "name": payload.name or "力量训练",
                            "notes": payload.notes,
                            "manual": True,
                        },
                        ensure_ascii=False,
                    )
                    await conn.execute(
                        "INSERT INTO activity_summary "
                        "(activity_id, athlete_id, start_time, sport, source, name, "
                        "duration_s, rpe, raw_data) "
                        "VALUES (%s, %s, %s, 'weight_training', 'manual', %s, %s, %s, %s::jsonb)",
                        (
                            target_id,
                            athlete_id,
                            start_dt,
                            payload.name or "力量训练",
                            payload.duration_s,
                            payload.rpe,
                            raw_blob,
                        ),
                    )
                else:
                    existing = await (
                        await conn.execute(
                            "SELECT activity_id, start_time, source, duration_s "
                            "FROM activity_summary "
                            "WHERE activity_id = %s AND athlete_id = %s AND deleted_at IS NULL "
                            "FOR UPDATE",
                            (target_id, athlete_id),
                        )
                    ).fetchone()
                    if existing is None:
                        return None
                    existing_dict = row_dict(existing)
                    source_val = str(existing_dict.get("source") or "")
                    existing_dur = existing_dict.get("duration_s")
                    next_dur = (
                        payload.duration_s
                        if source_val == "manual" or existing_dur is None
                        else existing_dur
                    )
                    await conn.execute(
                        "UPDATE activity_summary "
                        "SET name = COALESCE(%s, name), "
                        "    rpe = COALESCE(%s, rpe), "
                        "    duration_s = %s "
                        "WHERE activity_id = %s AND athlete_id = %s AND deleted_at IS NULL",
                        (payload.name, payload.rpe, next_dur, target_id, athlete_id),
                    )
                    await conn.execute(
                        "DELETE FROM workout_exercises WHERE activity_id = %s AND athlete_id = %s",
                        (target_id, athlete_id),
                    )

                for idx, ex in enumerate(payload.exercises):
                    ex_cur = await conn.execute(
                        "INSERT INTO workout_exercises "
                        "(activity_id, athlete_id, exercise_id, order_index, notes) "
                        "VALUES (%s, %s, %s, %s, %s) RETURNING id",
                        (target_id, athlete_id, ex.exercise_id, idx, ex.notes),
                    )
                    ex_pk_row = await ex_cur.fetchone()
                    if ex_pk_row is None:
                        continue
                    we_id = int(str(row_dict(ex_pk_row)["id"]))
                    for set_num, s in enumerate(ex.sets, start=1):
                        safe_reps = max(1, s.reps)
                        est_1rm = _epley_1rm(s.weight_kg, safe_reps)
                        await conn.execute(
                            "INSERT INTO workout_sets "
                            "(workout_exercise_id, athlete_id, set_number, weight_kg, reps, "
                            "duration_s, is_per_side, rpe, set_type, rest_seconds, "
                            "completed, estimated_1rm_kg) "
                            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                            (
                                we_id,
                                athlete_id,
                                set_num,
                                s.weight_kg,
                                safe_reps,
                                s.duration_s,
                                s.is_per_side,
                                s.rpe,
                                s.set_type or "working",
                                s.rest_seconds,
                                s.completed,
                                est_1rm,
                            ),
                        )

        total_sets, total_volume = _compute_volume(payload.exercises)
        return {
            "activity_id": target_id,
            "date": payload.day,
            "name": payload.name or "力量训练",
            "exercise_count": len(payload.exercises),
            "total_sets": total_sets,
            "total_volume_kg": total_volume,
        }
