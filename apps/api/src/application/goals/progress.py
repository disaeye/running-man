"""按目标类型计算进度并驱动达成判定（含阶段里程碑核验）。

距离与时长按目标的 unit 换算后累计；坚持按本地训练日去重计数；体重读
窗口内最近一条记录。比赛目标不自动累计（达成由比赛结案写入）。
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date
from typing import cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from domain.time import today_in_zone
from infrastructure.db.pool import get_pool, open_pool

# 比赛目标没有可累计的量：达成由「记录比赛结果」写入。
MANUAL_GOAL_TYPES = {"event"}

# 单位换算：原始聚合值（米 / 秒）除以系数得到目标单位。
_DISTANCE_DIVISORS = {"km": 1000.0, "m": 1.0}
_DURATION_DIVISORS = {"min": 60.0, "h": 3600.0, "s": 1.0}

_GOAL_FIELDS = """
goal_id, athlete_id, type::text AS type, title, target_value, current_value, unit::text AS unit,
direction::text AS direction, start_date, sport_key, is_primary, baseline_value,
target_date, race_distance_m, race_target_time_s, race_actual_time_s, race_activity_id,
status::text AS status, g.created_at, g.updated_at,
(g.created_at AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date AS created_day,
(now() AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date AS local_today
"""


def _row(row: object) -> dict[str, object]:
    values = dict(cast(Mapping[str, object], row))
    return {
        key: value.decode() if isinstance(value, bytes) else value for key, value in values.items()
    }


def _window(goal: dict[str, object]) -> tuple[date, date]:
    """统计窗口：起算日（缺省创建日）到目标日（缺省今天）。"""
    start = goal.get("start_date")
    if not isinstance(start, date):
        start = cast(date, goal["created_day"])
    end = goal.get("target_date")
    if not isinstance(end, date):
        end = cast(date, goal["local_today"])
    return start, end


async def refresh_goal_progress(
    athlete_id: UUID, goal_id: UUID, db_conn: AsyncConnection[DictRow]
) -> dict[str, object]:
    goal = await _get_goal(athlete_id, goal_id, db_conn)
    if goal is None:
        raise ValueError("goal not found")

    goal_type = str(goal["type"])
    if goal_type in MANUAL_GOAL_TYPES:
        return goal

    current_value = await _current_value(athlete_id, goal, db_conn)
    if current_value is None:
        return goal
    status = _refreshed_status(goal, current_value)
    updated = await _update_goal(athlete_id, goal_id, current_value, status, db_conn)
    if updated is None:
        raise ValueError("goal not found")
    return updated


async def refresh_active_goal_progress(athlete_id: UUID) -> None:
    """活动或健康数据变化后刷新该运动员全部 active 目标与阶段里程碑。"""
    await open_pool()
    async with get_pool().connection() as conn:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT goal_id FROM goals WHERE athlete_id = %s AND status = 'active'",
                (athlete_id,),
            )
            rows = await cur.fetchall()
        for row in rows:
            await refresh_goal_progress(athlete_id, cast(UUID, row["goal_id"]), conn)
        await check_phase_milestones(conn, athlete_id)


async def _get_goal(
    athlete_id: UUID, goal_id: UUID, db_conn: AsyncConnection[DictRow]
) -> dict[str, object] | None:
    query = f"""
    SELECT {_GOAL_FIELDS} FROM goals g
    JOIN athletes ath ON ath.id = g.athlete_id
    WHERE g.athlete_id = %s AND g.goal_id = %s
      AND g.terminated_at IS NULL AND g.deleted_at IS NULL
    """
    async with db_conn.cursor() as cur:
        _ = await cur.execute(query, (athlete_id, goal_id))
        row = await cur.fetchone()
    return _row(row) if row else None


async def _current_value(
    athlete_id: UUID, goal: dict[str, object], db_conn: AsyncConnection[DictRow]
) -> float | None:
    goal_type = str(goal["type"])
    start, end = _window(goal)
    params: dict[str, object] = {
        "athlete_id": athlete_id,
        "sport_key": goal.get("sport_key") or "run",
        "start": start,
        "end": end,
    }
    if goal_type == "distance":
        raw = await accumulated_distance(db_conn, params)
        return raw / _divisor(_DISTANCE_DIVISORS, goal.get("unit"), "km")
    if goal_type == "time":
        raw = await accumulated_duration(db_conn, params)
        return raw / _divisor(_DURATION_DIVISORS, goal.get("unit"), "min")
    if goal_type == "consistency":
        return await distinct_training_days(db_conn, params)
    if goal_type == "weight":
        return await latest_weight(db_conn, params)
    return None


def _divisor(table: dict[str, float], unit: object, default: str) -> float:
    key = str(unit).strip().lower() if isinstance(unit, str) else default
    return table.get(key, table[default])


def _refreshed_status(goal: dict[str, object], current_value: float) -> str | None:
    """方向感知的达成判定；未达成返回 None，保持原状态。"""
    target_value = cast(float | int | None, goal.get("target_value"))
    if target_value is None:
        return None
    target = float(target_value)
    if str(goal.get("direction")) == "decrease":
        return "achieved" if current_value <= target else None
    return "achieved" if current_value >= target else None


async def _update_goal(
    athlete_id: UUID,
    goal_id: UUID,
    current_value: float,
    status: str | None,
    db_conn: AsyncConnection[DictRow],
) -> dict[str, object] | None:
    query = """
    UPDATE goals SET current_value = %s, status = COALESCE(%s::varchar, status),
    updated_at = now()
    WHERE athlete_id = %s AND goal_id = %s
    RETURNING goal_id, athlete_id, type::text AS type, title, target_value,
              current_value, unit::text AS unit, direction::text AS direction,
              start_date, sport_key, is_primary, baseline_value, target_date,
              race_distance_m, race_target_time_s, race_actual_time_s,
              race_activity_id, status::text AS status, created_at, updated_at
    """
    async with db_conn.cursor() as cur:
        _ = await cur.execute(query, (current_value, status, athlete_id, goal_id))
        row = await cur.fetchone()
    return _row(row) if row else None


_ACCUMULATE_SQL = """
SELECT COALESCE(SUM(a.distance_m), 0) AS raw_value
FROM activity_compute a
JOIN athletes ath ON ath.id = a.athlete_id
JOIN sport_definitions goal_sport ON goal_sport.sport_key = %(sport_key)s
JOIN sport_definitions act_sport ON act_sport.sport_key = a.sport
WHERE a.athlete_id = %(athlete_id)s
  AND act_sport.family = goal_sport.family
  AND (a.start_time AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date
      BETWEEN %(start)s AND %(end)s
"""

_DURATION_SQL = """
SELECT COALESCE(SUM(a.duration_s), 0) AS raw_value
FROM activity_compute a
JOIN athletes ath ON ath.id = a.athlete_id
JOIN sport_definitions goal_sport ON goal_sport.sport_key = %(sport_key)s
JOIN sport_definitions act_sport ON act_sport.sport_key = a.sport
WHERE a.athlete_id = %(athlete_id)s
  AND act_sport.family = goal_sport.family
  AND (a.start_time AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date
      BETWEEN %(start)s AND %(end)s
"""

_CONSISTENCY_SQL = """
SELECT COUNT(DISTINCT (a.start_time AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date)
       AS raw_value
FROM activity_compute a
JOIN athletes ath ON ath.id = a.athlete_id
JOIN sport_definitions goal_sport ON goal_sport.sport_key = %(sport_key)s
JOIN sport_definitions act_sport ON act_sport.sport_key = a.sport
WHERE a.athlete_id = %(athlete_id)s
  AND act_sport.family = goal_sport.family
  AND (a.start_time AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date
      BETWEEN %(start)s AND %(end)s
"""

_LATEST_WEIGHT_SQL = """
SELECT COALESCE(weight_manual, weight) AS raw_value
FROM health_wellness
WHERE athlete_id = %(athlete_id)s
  AND COALESCE(weight_manual, weight) IS NOT NULL
  AND day BETWEEN %(start)s AND %(end)s
ORDER BY day DESC
LIMIT 1
"""

_PHASE_DISTANCE_SQL = """
SELECT COALESCE(SUM(a.distance_m), 0) AS raw_value
FROM activity_compute a
JOIN athletes ath ON ath.id = a.athlete_id
JOIN sport_definitions goal_sport ON goal_sport.sport_key = %s
JOIN sport_definitions act_sport ON act_sport.sport_key = a.sport
WHERE a.athlete_id = %s
  AND act_sport.family = goal_sport.family
  AND (a.start_time AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date
      BETWEEN %s AND %s
"""


async def accumulated_distance(conn: AsyncConnection[DictRow], params: dict[str, object]) -> float:
    async with conn.cursor() as cur:
        _ = await cur.execute(_ACCUMULATE_SQL, params)
        row = await cur.fetchone()
    return _number(row)


async def accumulated_duration(conn: AsyncConnection[DictRow], params: dict[str, object]) -> float:
    async with conn.cursor() as cur:
        _ = await cur.execute(_DURATION_SQL, params)
        row = await cur.fetchone()
    return _number(row)


async def distinct_training_days(
    conn: AsyncConnection[DictRow], params: dict[str, object]
) -> float:
    async with conn.cursor() as cur:
        _ = await cur.execute(_CONSISTENCY_SQL, params)
        row = await cur.fetchone()
    return _number(row)


async def latest_weight(conn: AsyncConnection[DictRow], params: dict[str, object]) -> float | None:
    """窗口内最近一条体重记录；没有记录时返回 None，保持 current_value 不动。"""
    async with conn.cursor() as cur:
        _ = await cur.execute(_LATEST_WEIGHT_SQL, params)
        row = await cur.fetchone()
    if row is None:
        return None
    value = row.get("raw_value")
    if isinstance(value, int | float) and not isinstance(value, bool):
        return float(value)
    return None


def _number(row: DictRow | None) -> float:
    if row is None:
        return 0.0
    value = row.get("raw_value")
    if isinstance(value, int | float) and not isinstance(value, bool):
        return float(value)
    return 0.0


async def phase_distance_sum(
    conn: AsyncConnection[DictRow], athlete_id: UUID, sport_key: str, window: tuple[date, date]
) -> float:
    """阶段窗口内同运动族的累计距离（米），供里程碑自动核验。"""
    async with conn.cursor() as cur:
        _ = await cur.execute(_PHASE_DISTANCE_SQL, (sport_key, athlete_id, window[0], window[1]))
        row = await cur.fetchone()
    return _number(row)


_PENDING_SQL = """
SELECT m.milestone_id, m.target_value,
       COALESCE(m.unit, g.unit::text) AS unit,
       p.start_date, p.end_date, g.sport_key
FROM milestones m
JOIN training_phases p ON p.phase_id = m.phase_id
JOIN goals g ON g.goal_id = m.goal_id
WHERE g.athlete_id = %s
  AND m.achieved = false
  AND m.phase_id IS NOT NULL
  AND m.target_value IS NOT NULL
  AND p.end_date < %s
  -- 只核验仍在役的阶段：退休的阶段不再自动判定里程碑达成。
  AND p.retired_at IS NULL
"""

_ACHIEVE_SQL = """
UPDATE milestones SET achieved = true, achieved_at = now()
WHERE milestone_id = %s AND achieved = false
"""


async def check_phase_milestones(conn: AsyncConnection[DictRow], athlete_id: UUID) -> None:
    """窗口累计距离达到里程碑目标值时写达成（按目标单位换算 m/km）。

    只处理已结束的阶段：进行中的阶段距离还没走完，核验没有意义。
    """
    async with conn.cursor() as cur:
        _ = await cur.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
        tz_row = await cur.fetchone()
        raw_tz = tz_row.get("timezone") if tz_row else None
        tz = (
            raw_tz.decode()
            if isinstance(raw_tz, bytes | bytearray)
            else (str(raw_tz) if raw_tz else None)
        )
        _ = await cur.execute(_PENDING_SQL, (athlete_id, today_in_zone(tz)))
        rows = await cur.fetchall()
    for row in rows:
        target = _target_value(row.get("target_value"))
        if target is None:
            continue
        unit = str(row.get("unit") or "km").strip().lower()
        target_m = target if unit in {"m", "米"} else target * 1000.0
        start = row.get("start_date")
        end = row.get("end_date")
        if not isinstance(start, date) or not isinstance(end, date):
            continue
        distance_m = await phase_distance_sum(
            conn, athlete_id, str(row.get("sport_key") or "run"), (start, end)
        )
        if distance_m >= target_m:
            async with conn.cursor() as cur:
                _ = await cur.execute(_ACHIEVE_SQL, (row["milestone_id"],))


def _target_value(value: object) -> float | None:
    """里程碑目标值；非数值不参与自动核验。"""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    target = float(value)
    return target if target > 0 else None
