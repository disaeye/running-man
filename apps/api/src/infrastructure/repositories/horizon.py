"""PostgreSQL read queries for CIM Signal #4 horizon evaluation."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from domain.workout.horizon_signals import PlannedDaySession, RaceHorizon

DEFAULT_HORIZON_LIMIT = 200

_LIST_ATHLETES_SQL = """
SELECT DISTINCT sub.athlete_id
FROM (
    SELECT athlete_id
      FROM goals
     WHERE type = 'event' AND terminated_at IS NULL AND deleted_at IS NULL
       AND target_date IS NOT NULL
       AND target_date >= CURRENT_DATE - interval '1 day'
    UNION
    SELECT athlete_id
      FROM training_calendar
     WHERE status = 'planned' AND done = false
       AND start_time >= now() - interval '7 days'
       AND start_time <= now() + interval '30 days'
) AS sub
ORDER BY sub.athlete_id
LIMIT %s
"""

_YESTERDAY_UNFINISHED_SQL = """
SELECT event_id,
       (start_time AT TIME ZONE %s)::date AS local_day,
       start_time AS scheduled_at,
       COALESCE(training_type, 'easy') AS training_type,
       COALESCE(name, '') AS name
  FROM training_calendar
 WHERE athlete_id = %s
   AND category = 'workout'
   AND status = 'planned'
   AND done = false
   AND (start_time AT TIME ZONE %s)::date = %s
 ORDER BY start_time
"""

_LATEST_ACTIVITY_SQL = """
SELECT MAX(start_time) AS latest_activity_at
  FROM activity_compute
 WHERE athlete_id = %s
"""

_LATEST_WELLNESS_SQL = """
SELECT MAX(day) AS latest_wellness_day
  FROM health_wellness
 WHERE athlete_id = %s
"""

_UPCOMING_RACES_SQL = """
SELECT goal_id, title, target_date
  FROM goals
 WHERE athlete_id = %s
   AND type = 'event'
   AND terminated_at IS NULL
   AND deleted_at IS NULL
   AND target_date IS NOT NULL
   AND target_date >= %s
 ORDER BY target_date
"""


class HorizonRepo:
    """Read-only queries assembling facts needed for horizon evaluation."""

    async def list_active_athletes(
        self, conn: AsyncConnection[DictRow], limit: int = DEFAULT_HORIZON_LIMIT
    ) -> list[UUID]:
        async with conn.cursor() as cur:
            _ = await cur.execute(_LIST_ATHLETES_SQL, (max(1, limit),))
            rows = await cur.fetchall()
        return [UUID(str(row["athlete_id"])) for row in rows]

    async def load_athlete_timezone(
        self, conn: AsyncConnection[DictRow], athlete_id: UUID
    ) -> str | None:
        async with conn.cursor() as cur:
            _ = await cur.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
            row = await cur.fetchone()
        if row is None:
            return None
        tz = row.get("timezone")
        return str(tz) if isinstance(tz, str) and tz.strip() else "UTC"

    async def load_snapshot_facts(
        self,
        conn: AsyncConnection[DictRow],
        athlete_id: UUID,
        timezone: str,
        local_day: date,
    ) -> tuple[list[PlannedDaySession], datetime | None, date | None, list[RaceHorizon]]:
        yesterday = local_day - timedelta(days=1)
        async with conn.cursor() as cur:
            _ = await cur.execute(
                _YESTERDAY_UNFINISHED_SQL, (timezone, athlete_id, timezone, yesterday)
            )
            unfinished_rows = await cur.fetchall()
            _ = await cur.execute(_LATEST_ACTIVITY_SQL, (athlete_id,))
            act_row = await cur.fetchone()
            _ = await cur.execute(_LATEST_WELLNESS_SQL, (athlete_id,))
            well_row = await cur.fetchone()
            _ = await cur.execute(_UPCOMING_RACES_SQL, (athlete_id, local_day))
            race_rows = await cur.fetchall()

        unfinished = [
            PlannedDaySession(
                event_id=str(row["event_id"]),
                local_day=cast(date, row["local_day"]),
                scheduled_at=cast(datetime, row["scheduled_at"]),
                training_type=str(row["training_type"]),
                name=str(row["name"]),
            )
            for row in unfinished_rows
        ]
        latest_act = (
            cast(datetime | None, act_row["latest_activity_at"])
            if act_row is not None
            else None
        )
        latest_well = (
            cast(date | None, well_row["latest_wellness_day"])
            if well_row is not None
            else None
        )
        races = [
            RaceHorizon(
                goal_id=UUID(str(row["goal_id"])),
                title=str(row["title"]),
                target_date=cast(date, row["target_date"]),
            )
            for row in race_rows
        ]
        return unfinished, latest_act, latest_well, races
