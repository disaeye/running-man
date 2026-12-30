from __future__ import annotations

import json
from contextlib import nullcontext
from datetime import date
from typing import Any, cast
from uuid import UUID

import psycopg
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.integrations.source_routing import (
    DataDomain,
    SourceChoice,
    should_primary_overwrite,
)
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


def _merge_field(
    existing: Any,
    incoming: Any,
    *,
    overwrite: bool,
) -> Any:
    if incoming is None:
        return existing
    if existing is None or overwrite:
        return incoming
    return existing


class WellnessRepo:
    async def list_range(self, athlete_id: UUID, start: date, end: date) -> list[dict[str, object]]:
        query = """
        SELECT day, resting_hr, COALESCE(weight_manual, weight) AS weight, sleep_secs,
               sleep_score, sleep_quality, avg_sleeping_hr,
               sleep_start, sleep_end, sleep_stages, sleep_source,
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
        """Record how sore the athlete was on a day."""
        async with _connect(conn) as connection:
            cur = connection.cursor()
            _ = await cur.execute(
                """INSERT INTO health_wellness (athlete_id, day, soreness_manual)
                   VALUES (%s, %s, %s)
                   ON CONFLICT (athlete_id, day)
                   DO UPDATE SET soreness_manual = EXCLUDED.soreness_manual
                   RETURNING day, resting_hr, COALESCE(weight_manual, weight) AS weight,
                             sleep_secs, sleep_score, sleep_quality, avg_sleeping_hr,
                             sleep_start, sleep_end, sleep_stages, sleep_source,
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
        self,
        athlete_id: UUID,
        start: date,
        end: date,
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
               sleep_start, sleep_end, sleep_stages, sleep_source,
               deep_sleep_s, rem_sleep_s, light_sleep_s, awake_sleep_s
        FROM health_wellness
        WHERE athlete_id = %s AND day BETWEEN %s AND %s ORDER BY day
        """
        async with _connect() as conn:
            cur = conn.cursor()
            _ = await cur.execute(query, (athlete_id, start, end))
            return [dict(row) for row in await cur.fetchall()]

    async def get_source_preferences(self, athlete_id: UUID) -> dict[str, object]:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT data_source_preferences FROM athletes WHERE id = %s",
                (athlete_id,),
            )
            row = await cur.fetchone()
        raw = row["data_source_preferences"] if row else None
        return dict(raw) if isinstance(raw, dict) else {}

    async def save_source_preferences(
        self, athlete_id: UUID, preferences: dict[DataDomain, SourceChoice]
    ) -> None:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "UPDATE athletes SET data_source_preferences = %s::jsonb WHERE id = %s",
                (json.dumps(preferences), athlete_id),
            )
            await conn.commit()

    async def health_connect_summary(self, athlete_id: UUID) -> dict[str, Any]:
        query = """
        SELECT
            COUNT(*) FILTER (
                WHERE sleep_source = 'health_connect'
                   OR recovery_source = 'health_connect'
                   OR body_source = 'health_connect'
            ) AS total_days,
            COUNT(*) FILTER (
                WHERE sleep_source = 'health_connect'
                  AND sleep_stages IS NOT NULL
                  AND jsonb_array_length(sleep_stages) > 0
            ) AS timeline_days,
            MAX(day) FILTER (
                WHERE sleep_source = 'health_connect'
                   OR recovery_source = 'health_connect'
                   OR body_source = 'health_connect'
            ) AS latest_day
        FROM health_wellness
        WHERE athlete_id = %s
        """
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(query, (athlete_id,))
            row = await cur.fetchone()
        if not row:
            return {"total_days": 0, "timeline_days": 0, "latest_day": None}
        return {
            "total_days": int(row["total_days"] or 0),
            "timeline_days": int(row["timeline_days"] or 0),
            "latest_day": row["latest_day"],
        }

    async def upsert_health_connect_days(
        self,
        athlete_id: UUID,
        days: list[dict[str, Any]],
        preferences: dict[DataDomain, SourceChoice],
    ) -> dict[str, Any]:
        if not days:
            return {
                "synced_days": 0,
                "sleep_days": 0,
                "sleep_timeline_days": 0,
                "hrv_days": 0,
                "rhr_days": 0,
                "latest_day": None,
            }

        sleep_days = 0
        timeline_days = 0
        hrv_days = 0
        rhr_days = 0
        latest_day: date | None = None

        async with _connect() as conn, conn.cursor() as cur:
            for item in days:
                day_val = cast(date, item["day"])
                if latest_day is None or day_val > latest_day:
                    latest_day = day_val

                _ = await cur.execute(
                    """
                    SELECT sleep_start, sleep_end, sleep_secs, deep_sleep_s, rem_sleep_s,
                           light_sleep_s, awake_sleep_s, sleep_stages, sleep_source,
                           hrv, resting_hr, avg_sleeping_hr, spo2, respiration_rate,
                           recovery_source, weight, steps, active_kcal, floors_climbed,
                           body_source
                    FROM health_wellness
                    WHERE athlete_id = %s AND day = %s
                    """,
                    (athlete_id, day_val),
                )
                ex = await cur.fetchone() or {}

                sleep_ow = should_primary_overwrite(
                    "sleep", "health_connect", cast(str | None, ex.get("sleep_source")), preferences
                )
                rec_ow = should_primary_overwrite(
                    "recovery",
                    "health_connect",
                    cast(str | None, ex.get("recovery_source")),
                    preferences,
                )
                body_ow = should_primary_overwrite(
                    "body", "health_connect", cast(str | None, ex.get("body_source")), preferences
                )

                has_sleep_in = any(
                    item.get(k) is not None
                    for k in (
                        "sleep_secs",
                        "deep_sleep_s",
                        "rem_sleep_s",
                        "light_sleep_s",
                        "sleep_stages",
                    )
                )
                has_rec_in = any(
                    item.get(k) is not None
                    for k in ("hrv", "resting_hr", "avg_sleeping_hr", "spo2", "respiration_rate")
                )
                has_body_in = any(
                    item.get(k) is not None
                    for k in ("weight", "steps", "active_kcal", "floors_climbed")
                )

                if has_sleep_in:
                    sleep_days += 1
                if item.get("sleep_stages"):
                    timeline_days += 1
                if item.get("hrv") is not None:
                    hrv_days += 1
                if item.get("resting_hr") is not None:
                    rhr_days += 1

                merged_stages = _merge_field(
                    ex.get("sleep_stages"), item.get("sleep_stages"), overwrite=sleep_ow
                )
                next_sleep_src = (
                    "health_connect"
                    if has_sleep_in and (sleep_ow or ex.get("sleep_source") is None)
                    else ex.get("sleep_source")
                )
                next_rec_src = (
                    "health_connect"
                    if has_rec_in and (rec_ow or ex.get("recovery_source") is None)
                    else ex.get("recovery_source")
                )
                next_body_src = (
                    "health_connect"
                    if has_body_in and (body_ow or ex.get("body_source") is None)
                    else ex.get("body_source")
                )

                _ = await cur.execute(
                    """
                    INSERT INTO health_wellness (
                        athlete_id, day,
                        sleep_start, sleep_end, sleep_secs,
                        deep_sleep_s, rem_sleep_s, light_sleep_s, awake_sleep_s,
                        sleep_stages, sleep_source,
                        hrv, resting_hr, avg_sleeping_hr, spo2, respiration_rate,
                        recovery_source,
                        weight, steps, active_kcal, floors_climbed,
                        body_source
                    )
                    VALUES (
                        %s, %s,
                        %s, %s, %s,
                        %s, %s, %s, %s,
                        %s::jsonb, %s,
                        %s, %s, %s, %s, %s,
                        %s,
                        %s, %s, %s, %s,
                        %s
                    )
                    ON CONFLICT (athlete_id, day) DO UPDATE SET
                        sleep_start = EXCLUDED.sleep_start,
                        sleep_end = EXCLUDED.sleep_end,
                        sleep_secs = EXCLUDED.sleep_secs,
                        deep_sleep_s = EXCLUDED.deep_sleep_s,
                        rem_sleep_s = EXCLUDED.rem_sleep_s,
                        light_sleep_s = EXCLUDED.light_sleep_s,
                        awake_sleep_s = EXCLUDED.awake_sleep_s,
                        sleep_stages = EXCLUDED.sleep_stages,
                        sleep_source = EXCLUDED.sleep_source,
                        hrv = EXCLUDED.hrv,
                        resting_hr = EXCLUDED.resting_hr,
                        avg_sleeping_hr = EXCLUDED.avg_sleeping_hr,
                        spo2 = EXCLUDED.spo2,
                        respiration_rate = EXCLUDED.respiration_rate,
                        recovery_source = EXCLUDED.recovery_source,
                        weight = EXCLUDED.weight,
                        steps = EXCLUDED.steps,
                        active_kcal = EXCLUDED.active_kcal,
                        floors_climbed = EXCLUDED.floors_climbed,
                        body_source = EXCLUDED.body_source
                    """,
                    (
                        athlete_id,
                        day_val,
                        _merge_field(
                            ex.get("sleep_start"), item.get("sleep_start"), overwrite=sleep_ow
                        ),
                        _merge_field(
                            ex.get("sleep_end"), item.get("sleep_end"), overwrite=sleep_ow
                        ),
                        _merge_field(
                            ex.get("sleep_secs"), item.get("sleep_secs"), overwrite=sleep_ow
                        ),
                        _merge_field(
                            ex.get("deep_sleep_s"), item.get("deep_sleep_s"), overwrite=sleep_ow
                        ),
                        _merge_field(
                            ex.get("rem_sleep_s"), item.get("rem_sleep_s"), overwrite=sleep_ow
                        ),
                        _merge_field(
                            ex.get("light_sleep_s"), item.get("light_sleep_s"), overwrite=sleep_ow
                        ),
                        _merge_field(
                            ex.get("awake_sleep_s"), item.get("awake_sleep_s"), overwrite=sleep_ow
                        ),
                        json.dumps(merged_stages) if merged_stages is not None else None,
                        next_sleep_src,
                        _merge_field(ex.get("hrv"), item.get("hrv"), overwrite=rec_ow),
                        _merge_field(
                            ex.get("resting_hr"), item.get("resting_hr"), overwrite=rec_ow
                        ),
                        _merge_field(
                            ex.get("avg_sleeping_hr"), item.get("avg_sleeping_hr"), overwrite=rec_ow
                        ),
                        _merge_field(ex.get("spo2"), item.get("spo2"), overwrite=rec_ow),
                        _merge_field(
                            ex.get("respiration_rate"),
                            item.get("respiration_rate"),
                            overwrite=rec_ow,
                        ),
                        next_rec_src,
                        _merge_field(ex.get("weight"), item.get("weight"), overwrite=body_ow),
                        _merge_field(ex.get("steps"), item.get("steps"), overwrite=body_ow),
                        _merge_field(
                            ex.get("active_kcal"), item.get("active_kcal"), overwrite=body_ow
                        ),
                        _merge_field(
                            ex.get("floors_climbed"), item.get("floors_climbed"), overwrite=body_ow
                        ),
                        next_body_src,
                    ),
                )
            await conn.commit()

        return {
            "synced_days": len(days),
            "sleep_days": sleep_days,
            "sleep_timeline_days": timeline_days,
            "hrv_days": hrv_days,
            "rhr_days": rhr_days,
            "latest_day": latest_day,
        }
