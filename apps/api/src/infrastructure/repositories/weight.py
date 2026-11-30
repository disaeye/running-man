"""Weight tracking repository — uses health_wellness table, weight column only.

body_fat_pct is accepted by the API but not persisted (column TBD).
"""

from __future__ import annotations

from contextlib import nullcontext
from datetime import date, timedelta
from typing import Any, cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from domain.time import today_in_zone
from infrastructure.db.pool import ConnectionContext, get_pool


def _scope(conn: AsyncConnection[DictRow] | None = None) -> ConnectionContext:
    """The caller's connection when there is one, a pooled one otherwise."""
    if conn is not None:
        return cast(ConnectionContext, nullcontext(conn))
    return get_pool().connection()

MIN_FOR_TREND = 2


class WeightRepo:
    """Repository for weight entries backed by the health_wellness table."""

    async def _timezone(self, athlete_id: UUID) -> str | None:
        """The athlete's IANA zone, or None when the profile has none.

        None is the domain's "fall back to UTC" input, so a profile with no zone
        still gets a definite day rather than an error.
        """
        async with get_pool().connection() as conn:
            cur = conn.cursor()
            await cur.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
            row = await cur.fetchone()
        value = row["timezone"] if row else None
        return value if isinstance(value, str) and value.strip() else None

    async def list_entries(
        self,
        athlete_id: UUID,
        start: date,
        end: date,
    ) -> list[dict[str, Any]]:
        query = """
            SELECT day, COALESCE(weight_manual, weight) AS weight
            FROM health_wellness
            WHERE athlete_id = %s AND day BETWEEN %s AND %s
              AND COALESCE(weight_manual, weight) IS NOT NULL
            ORDER BY day
        """
        async with get_pool().connection() as conn:
            cur = conn.cursor()
            await cur.execute(query, (athlete_id, start, end))
            rows = await cur.fetchall()
        return [
            {"date": str(r["day"]), "weight_kg": float(r["weight"]), "body_fat_pct": None}
            for r in rows
        ]

    async def upsert_entry(
        self,
        athlete_id: UUID,
        day: date,
        weight_kg: float,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> dict[str, Any]:
        """Insert or update weight for a given athlete + day. Returns the saved entry.

        With ``conn`` the write joins the caller's transaction, so the note
        about what the weight invalidates commits with it.
        """
        query = """
            INSERT INTO health_wellness (day, athlete_id, weight_manual)
            VALUES (%s, %s, %s)
            ON CONFLICT (day, athlete_id)
            DO UPDATE SET weight_manual = EXCLUDED.weight_manual
            RETURNING day, COALESCE(weight_manual, weight) AS weight
        """
        async with _scope(conn) as connection:
            cur = connection.cursor()
            await cur.execute(query, (day, athlete_id, weight_kg))
            r = await cur.fetchone()
        if r is None:
            # fallback — shouldn't happen with RETURNING
            return {"date": str(day), "weight_kg": weight_kg, "body_fat_pct": None}
        return {"date": str(r["day"]), "weight_kg": float(r["weight"]), "body_fat_pct": None}

    async def delete_entry(
        self,
        athlete_id: UUID,
        day: date,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> bool:
        """Set weight to NULL for the given athlete + day. Returns True if a row was affected."""
        query = """
            UPDATE health_wellness
            SET weight_manual = NULL
            WHERE athlete_id = %s AND day = %s
        """
        async with _scope(conn) as connection:
            cur = connection.cursor()
            await cur.execute(query, (athlete_id, day))
            return cur.rowcount > 0

    async def get_trend_stats(self, athlete_id: UUID) -> dict[str, Any]:
        """30-day trend: current, avg, min, max, and net change.

        Returns None for all fields when no data exists in the window.
        """
        # `health_wellness.day` is a day key already bucketed on the athlete's
        # zone, so the window has to start from the same clock. Comparing it
        # against the host's date would drop the athlete's most recent reading
        # for part of every day east of Greenwich.
        today = today_in_zone(await self._timezone(athlete_id))
        thirty_days_ago = today - timedelta(days=30)
        query = """
            SELECT day, COALESCE(weight_manual, weight) AS weight
            FROM health_wellness
            WHERE athlete_id = %s AND day >= %s AND COALESCE(weight_manual, weight) IS NOT NULL
            ORDER BY day DESC
        """
        async with get_pool().connection() as conn:
            cur = conn.cursor()
            await cur.execute(query, (athlete_id, thirty_days_ago))
            rows = await cur.fetchall()

        weights = [float(r["weight"]) for r in rows if r["weight"] is not None]
        if not weights:
            return {
                "current": None,
                "avg_30d": None,
                "trend_30d": None,
                "min_30d": None,
                "max_30d": None,
            }

        current = weights[0]  # most recent
        avg = sum(weights) / len(weights)
        trend = round(current - weights[-1], 1) if len(weights) >= MIN_FOR_TREND else 0.0
        return {
            "current": current,
            "avg_30d": round(avg, 1),
            "trend_30d": trend,
            "min_30d": min(weights),
            "max_30d": max(weights),
        }
