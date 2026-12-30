"""Raw records removed when clearing an activity source."""

from __future__ import annotations

from typing import LiteralString
from uuid import UUID

from psycopg import AsyncConnection, sql
from psycopg.rows import DictRow


async def clear_rejections(
    conn: AsyncConnection[DictRow], athlete_id: UUID, sources: list[str] | None
) -> None:
    async with conn.cursor() as cur:
        if sources is None:
            await cur.execute("DELETE FROM source_records WHERE athlete_id = %s", (athlete_id,))
        else:
            await cur.execute(
                "DELETE FROM source_records WHERE athlete_id = %s AND source = ANY(%s)",
                (athlete_id, sources),
            )


_DOUBLE = ("weight", "hrv", "hrv_sdnn", "vo2max", "respiration_rate", "carbs_g",
           "protein_g", "fat_g", "body_fat_pct", "skin_temp_deviation")
_TEXT = ("comments",)
# Every other provider column is a small counter: SMALLINT, or INTEGER for steps,
# sleep and kilocalories.
_WELLNESS_TYPES = {
    **dict.fromkeys(_DOUBLE, "double precision"),
    **dict.fromkeys(_TEXT, "text"),
    **dict.fromkeys(
        ("steps", "sleep_secs", "kcal_consumed", "deep_sleep_s", "rem_sleep_s", "light_sleep_s",
         "awake_sleep_s", "active_kcal", "resting_kcal"),
        "integer",
    ),
    **dict.fromkeys(
        ("resting_hr", "sleep_score", "sleep_quality", "avg_sleeping_hr", "spo2", "systolic_bp",
         "diastolic_bp", "hydration", "menstrual_phase", "menstrual_phase_predicted", "fatigue",
         "soreness", "stress", "mood", "motivation", "readiness", "injury_status",
         "floors_climbed"),
        "smallint",
    ),
    "custom_fields": "jsonb",
}
# The literal type names are SQL keywords with no identifier characters.
assert all(ctype.replace(" ", "").isalpha() for ctype in _WELLNESS_TYPES.values())
# Each entry is an operator applied to a type keyword, so it composes as literal SQL.
# Typed literals: psycopg composes only literal SQL, so the cast expressions are fixed.
_NULL_EXPRESSIONS: dict[str, LiteralString] = {
    "double precision": "NULL::double precision",
    "text": "NULL::text",
    "integer": "NULL::integer",
    "smallint": "NULL::smallint",
    "jsonb": "NULL::jsonb",
}
_NULLS = tuple(sql.SQL(_NULL_EXPRESSIONS[ctype]) for ctype in _WELLNESS_TYPES.values())
_UPSTREAM_COLUMNS = tuple(_WELLNESS_TYPES)

# The athlete's own entries are not the provider's to remove.
_CLEAR_UPSTREAM_WELLNESS_SQL = sql.SQL("""
UPDATE health_wellness SET ({columns}) = ({nulls})
WHERE athlete_id = %(athlete_id)s
""").format(
    columns=sql.SQL(", ").join(sql.Identifier(column) for column in _UPSTREAM_COLUMNS),
    nulls=sql.SQL(", ").join(_NULLS),
)

# A statement cannot delete rows a data-modifying CTE just updated, so the
# empty days are removed in a second statement of the same transaction.
_DELETE_EMPTY_WELLNESS_SQL = sql.SQL("""
DELETE FROM health_wellness
WHERE athlete_id = %(athlete_id)s
  AND ({columns}) IS NULL
""").format(
    columns=sql.SQL(", ").join(
        sql.Identifier(column)
        for column in (*_UPSTREAM_COLUMNS, "weight_manual", "soreness_manual")
    ),
)


async def clear_wellness(conn: AsyncConnection[DictRow], athlete_id: UUID) -> None:
    """Null the provider's readings; drop a day only when the athlete left nothing on it."""
    async with conn.cursor() as cur:
        await cur.execute(_CLEAR_UPSTREAM_WELLNESS_SQL, {"athlete_id": athlete_id})
        await cur.execute(_DELETE_EMPTY_WELLNESS_SQL, {"athlete_id": athlete_id})
