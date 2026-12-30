from __future__ import annotations

from contextlib import nullcontext
from datetime import date
from typing import cast
from uuid import UUID

import psycopg
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool


def last_wellness_day(conn: psycopg.Connection, athlete_id: int | str) -> date | None:
    """Newest stored wellness day, so an incremental refresh starts from it."""
    with conn.cursor() as cur:
        _ = cur.execute(
            "SELECT max(day) FROM health_wellness WHERE athlete_id = %s",
            (athlete_id,),
        )
        row = cur.fetchone()
    return row[0] if row and row[0] is not None else None


def _connect(conn: AsyncConnection[DictRow] | None = None) -> ConnectionContext:
    """The caller's connection when there is one, a pooled one otherwise."""
    if conn is not None:
        return cast(ConnectionContext, nullcontext(conn))
    return get_pool().connection()


class WellnessRepo:
    async def list_range(self, athlete_id: UUID, start: date, end: date) -> list[dict[str, object]]:
        query = """
        SELECT day, resting_hr, COALESCE(weight_manual, weight) AS weight, sleep_secs,
               sleep_score, sleep_quality, avg_sleeping_hr,
               deep_sleep_s, rem_sleep_s, light_sleep_s, awake_sleep_s,
               fatigue, COALESCE(soreness_manual, soreness) AS soreness, hrv, hrv_sdnn,
               vo2max, steps, spo2, respiration_rate, body_fat_pct, skin_temp_deviation,
               stress, mood, motivation, readiness AS source_readiness, comments
        FROM health_wellness WHERE athlete_id = %s AND day BETWEEN %s AND %s ORDER BY day
        """
        async with _connect() as conn:
            cur = conn.cursor()
            _ = await cur.execute(query, (athlete_id, start, end))
            return [dict(row) for row in await cur.fetchall()]

    async def latest_vo2max(
        self, athlete_id: UUID, start: date, end: date
    ) -> tuple[date, float] | None:
        """The latest non-null VO₂max, stored once per athlete and local day."""
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT day, vo2max FROM health_wellness
                WHERE athlete_id = %s AND day BETWEEN %s AND %s AND vo2max IS NOT NULL
                  AND EXISTS (
                      SELECT 1 FROM current_metric_definitions
                      WHERE metric_key = 'vo2max' AND unit = 'ml_kg_min'
                  )
                ORDER BY day DESC
                LIMIT 1
                """,
                (athlete_id, start, end),
            )
            row = await cur.fetchone()
        if row is None:
            return None
        return cast(date, row["day"]), float(row["vo2max"])

    async def update_soreness(
        self,
        athlete_id: UUID,
        day: date,
        soreness: int | None,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> dict[str, object]:
        """Record how sore the athlete was on a day.

        With ``conn`` the write joins the caller's transaction, so the note
        about what the reading invalidates commits with it.
        """
        async with _connect(conn) as connection:
            cur = connection.cursor()
            _ = await cur.execute(
                """INSERT INTO health_wellness (athlete_id, day, soreness_manual)
                   VALUES (%s, %s, %s)
                   ON CONFLICT (athlete_id, day)
                   DO UPDATE SET soreness_manual = EXCLUDED.soreness_manual
                   RETURNING day, resting_hr, COALESCE(weight_manual, weight) AS weight,
                             sleep_secs, sleep_score, sleep_quality, avg_sleeping_hr,
                             deep_sleep_s, rem_sleep_s, light_sleep_s, awake_sleep_s,
                             fatigue, COALESCE(soreness_manual, soreness) AS soreness,
                             hrv, hrv_sdnn, vo2max, steps, spo2, respiration_rate,
                             body_fat_pct, skin_temp_deviation, stress, mood, motivation,
                             readiness AS source_readiness, comments""",
                (athlete_id, day, soreness),
            )
            row = await cur.fetchone()
            if row is None:
                raise RuntimeError("酸痛度保存后未返回记录")
            return dict(row)

    async def readiness_range(
        self, athlete_id: UUID, start: date, end: date,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> list[dict[str, object]]:
        query = """
        SELECT day, resting_hr, sleep_secs, sleep_score, fatigue,
               COALESCE(soreness_manual, soreness) AS soreness, hrv, readiness
        FROM health_wellness WHERE athlete_id = %s AND day BETWEEN %s AND %s ORDER BY day
        """
        async with _connect(conn) as connection:
            cur = connection.cursor()
            _ = await cur.execute(query, (athlete_id, start, end))
            return [dict(row) for row in await cur.fetchall()]

    async def sleep_range(
        self, athlete_id: UUID, start: date, end: date
    ) -> list[dict[str, object]]:
        query = """
        SELECT day, sleep_secs, sleep_score, sleep_quality, avg_sleeping_hr,
               deep_sleep_s, rem_sleep_s, light_sleep_s, awake_sleep_s
        FROM health_wellness
        WHERE athlete_id = %s AND day BETWEEN %s AND %s ORDER BY day
        """
        async with _connect() as conn:
            cur = conn.cursor()
            _ = await cur.execute(query, (athlete_id, start, end))
            return [dict(row) for row in await cur.fetchall()]
