"""比赛结案的读取与写入：候选活动匹配、成绩落库。"""

from __future__ import annotations

from datetime import date
from uuid import UUID

from infrastructure.db.plan_lock import bump_plan_version, lock_athlete_plan
from infrastructure.db.pool import ConnectionContext
from infrastructure.repositories.goals import _GOAL_FIELDS, _connect, _row

GoalList = list[dict[str, object]]

_RACE_CANDIDATES_SQL = """
SELECT a.activity_id, a.start_time, a.sport, a.name, a.distance_m, a.duration_s,
       a.is_race
FROM activity_compute a
JOIN athletes ath ON ath.id = a.athlete_id
WHERE a.athlete_id = %s
  AND (a.start_time AT TIME ZONE COALESCE(ath.timezone, 'UTC'))::date
      BETWEEN %s - 1 AND %s + 1
  AND (
      a.is_race
      OR (%s IS NOT NULL AND a.distance_m IS NOT NULL
          AND a.distance_m BETWEEN %s * 0.9 AND %s * 1.1)
  )
  AND NOT EXISTS (
      SELECT 1 FROM goals g
      WHERE g.race_activity_id = a.activity_id AND g.goal_id <> %s
  )
ORDER BY a.start_time
"""

_SPORT_EXISTS_SQL = "SELECT 1 FROM sport_definitions WHERE sport_key = %s"

# 结案即终止：目标不再有效，它生成但从未执行的课随之退出计划。比赛已经结束，
# 这些课不能再被推荐、提醒或计入计划负荷。撤课与结案在同一事务里完成，
# 目标与它的计划因此不可能对「计划是否还有效」各说各话。
_RECORD_RESULT_SQL = f"""
UPDATE goals SET status = 'achieved', race_actual_time_s = %s,
race_activity_id = %s, terminated_at = now(), updated_at = now()
WHERE athlete_id = %s AND goal_id = %s AND status <> 'abandoned'
RETURNING {_GOAL_FIELDS}
"""

_WITHDRAW_SESSIONS_SQL = """
WITH withdrawn AS (
    UPDATE training_calendar AS session
    SET status = 'cancelled',
        deleted_by = 'goal_terminated'
    WHERE session.athlete_id = %s
      AND session.plan_goal_id = %s
      AND session.status = 'planned'
      AND session.done = false
      AND (
        session.start_time AT TIME ZONE (SELECT timezone FROM athletes WHERE id = %s)
      )::date >= (
        now() AT TIME ZONE (SELECT timezone FROM athletes WHERE id = %s)
      )::date
    RETURNING session.event_id
)
SELECT count(*)::int AS withdrawn FROM withdrawn
"""


class GoalRaceRepo:
    """比赛目标的生命周期收尾：验证、候选、结案。"""

    async def sport_exists(self, sport_key: str) -> bool:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(_SPORT_EXISTS_SQL, (sport_key,))
            return await cur.fetchone() is not None

    async def race_candidates(
        self, athlete_id: UUID, goal_id: UUID, race_day: date, race_distance_m: float | None
    ) -> GoalList:
        """比赛日 ±1 天内可结案的活动：标了比赛，或距离落在目标 ±10%。"""
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                _RACE_CANDIDATES_SQL,
                (
                    athlete_id,
                    race_day,
                    race_day,
                    race_distance_m,
                    race_distance_m,
                    race_distance_m,
                    goal_id,
                ),
            )
            rows = await cur.fetchall()
        return [_row(row) for row in rows]

    async def record_race_result(
        self,
        athlete_id: UUID,
        goal_id: UUID,
        finish_time_s: int | None,
        activity_id: str | None,
    ) -> dict[str, object] | None:
        """写入实际完赛成绩并结案目标，同时撤下目标尚未执行的课。"""
        async with _connect() as conn:
            await lock_athlete_plan(conn, athlete_id)
            async with conn.cursor() as cur:
                _ = await cur.execute(
                    _RECORD_RESULT_SQL, (finish_time_s, activity_id, athlete_id, goal_id)
                )
                row = await cur.fetchone()
                if row is None:
                    return None
                _ = await cur.execute(
                    _WITHDRAW_SESSIONS_SQL, (athlete_id, goal_id, athlete_id, athlete_id)
                )
            _ = await bump_plan_version(conn, athlete_id)
        return _row(row)


def race_repo_connect() -> ConnectionContext:
    """暴露连接上下文给需要同库协作的调用方。"""
    return _connect()
