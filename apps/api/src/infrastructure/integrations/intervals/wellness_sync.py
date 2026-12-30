"""Wellness sync: fetch daily wellness from Intervals.icu and upsert to health_wellness."""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Mapping
from typing import cast

import psycopg

from infrastructure.db.plan_lock import bump_plan_version_sync, lock_athlete_plan_sync
from infrastructure.integrations.intervals.client import IntervalsClient, JsonObject

_MIN_TOTAL_SLEEP_FOR_UNIT_CHECK_S = 1800
_MAX_HOURS_IN_DAY = 24
_MAX_MINS_IN_DAY = 1440
_MAX_STAGE_SUM_MINS_FALLBACK = 960


def _to_int(value: object) -> object:
    if isinstance(value, int | float | str):
        return round(float(value))
    return value


def _to_float(value: object) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return None
    return None


def _to_str(value: object) -> object:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


_MENSTRUAL_PHASE_CODES: dict[str, int] = {
    "PERIOD": 1,
    "FOLLICULAR": 2,
    "OVULATION": 3,
    "LUTEAL": 4,
}


def _to_phase(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        name = value.strip().upper()
        if not name:
            return None
        return _MENSTRUAL_PHASE_CODES.get(name)
    return _to_int(value)


_WELLNESS_FIELDS: tuple[tuple[str, tuple[str, ...], Callable[[object], object] | None], ...] = (
    ("weight", ("weight",), None),
    ("resting_hr", ("restingHR",), _to_int),
    ("hrv", ("hrv",), None),
    ("hrv_sdnn", ("hrvSDNN",), None),
    ("vo2max", ("vo2max",), None),
    ("steps", ("steps",), _to_int),
    ("sleep_secs", ("sleepSecs",), _to_int),
    ("sleep_score", ("sleepScore",), _to_int),
    ("sleep_quality", ("sleepQuality",), _to_int),
    ("avg_sleeping_hr", ("avgSleepingHR",), _to_int),
    ("spo2", ("spO2",), _to_int),
    ("respiration_rate", ("respiration", "RespRate"), None),
    ("systolic_bp", ("systolic",), _to_int),
    ("diastolic_bp", ("diastolic",), _to_int),
    ("kcal_consumed", ("kcalConsumed",), _to_int),
    ("carbs_g", ("carbs", "carbohydrates"), None),
    ("protein_g", ("protein",), None),
    ("fat_g", ("fat", "fatTotal"), None),
    ("hydration", ("hydration",), _to_int),
    ("body_fat_pct", ("bodyFat",), None),
    ("menstrual_phase", ("menstrualPhase",), _to_phase),
    ("menstrual_phase_predicted", ("menstrualPhasePredicted",), _to_phase),
    ("fatigue", ("fatigue",), _to_int),
    ("soreness", ("soreness",), _to_int),
    ("stress", ("stress",), _to_int),
    ("mood", ("mood",), _to_int),
    ("motivation", ("motivation",), _to_int),
    ("injury_status", ("injury",), _to_int),
    ("readiness", ("readiness",), _to_int),
    ("comments", ("comments",), _to_str),
    (
        "skin_temp_deviation",
        ("TemperatureDeviation", "temperatureDeviation", "skinTempDeviation"),
        _to_float,
    ),
    ("active_kcal", ("ActiveEnergy", "activeEnergy", "activeKcal"), _to_int),
    ("resting_kcal", ("RestingEnergy", "restingEnergy", "restingKcal"), _to_int),
    ("floors_climbed", ("FloorsClimbed", "floorsClimbed", "floors"), _to_int),
)

_SLEEP_STAGE_KEYS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("deep_sleep_s", ("DeepSleep", "deepSleep", "deep_sleep", "DeepSleepSecs", "deep_sleep_s")),
    ("rem_sleep_s", ("REMSleep", "RemSleep", "remSleep", "rem_sleep", "REMSleepSecs")),
    ("light_sleep_s", ("LightSleep", "lightSleep", "light_sleep", "LightSleepSecs")),
    ("awake_sleep_s", ("AwakeTime", "AwakeSleep", "awakeTime", "awake_time", "awake_sleep_s")),
)

_METADATA_KEYS: frozenset[str] = frozenset(
    {
        "id",
        "updated",
        "ctl",
        "atl",
        "rampRate",
        "ctlLoad",
        "atlLoad",
        "sportInfo",
        "locked",
        "atl_load",
        "ctl_load",
    }
)

_KNOWN_API_KEYS: frozenset[str] = (
    _METADATA_KEYS
    | {key for _col, keys, _cast in _WELLNESS_FIELDS for key in keys}
    | {key for _col, keys in _SLEEP_STAGE_KEYS for key in keys}
)


def _field_value(
    record: Mapping[str, object],
    api_keys: tuple[str, ...],
    cast_value: Callable[[object], object] | None,
) -> object:
    for key in api_keys:
        value = record.get(key)
        if value is not None:
            return cast_value(value) if cast_value is not None else value
    return None


def _sleep_stage_multiplier(stage_vals: list[float], sleep_secs: object) -> float:
    if not stage_vals:
        return 1.0
    stage_sum = sum(stage_vals)
    total_s = _to_float(sleep_secs)
    if total_s is not None and total_s >= _MIN_TOTAL_SLEEP_FOR_UNIT_CHECK_S:
        if stage_sum <= _MAX_HOURS_IN_DAY and stage_sum * 3600 <= total_s * 1.35:
            return 3600.0
        if (
            stage_sum <= _MAX_MINS_IN_DAY
            and stage_sum * 60 <= total_s * 1.35
            and stage_sum < total_s * 0.15
        ):
            return 60.0
        return 1.0
    if stage_sum <= _MAX_HOURS_IN_DAY and any(v % 1 != 0 for v in stage_vals):
        return 3600.0
    if stage_sum <= _MAX_STAGE_SUM_MINS_FALLBACK:
        return 60.0
    return 1.0


_SLEEP_STAGE_PATTERNS: tuple[tuple[str, ...], ...] = (
    ("deepsleep", "sleepdeep"),
    ("remsleep", "sleeprem"),
    ("lightsleep", "sleeplight", "coresleep", "sleepcore"),
    ("awaketime", "awakesleep", "sleepawake"),
)


def _norm_key(key: str) -> str:
    return re.sub(r"[^a-z]", "", key.lower())


def _first_nonneg_float(
    record: Mapping[str, object], keys: tuple[str, ...], patterns: tuple[str, ...]
) -> float | None:
    for key in keys:
        candidate = record.get(key)
        if candidate is None:
            continue
        parsed = _to_float(candidate)
        if parsed is not None and parsed >= 0:
            return parsed
    for key, candidate in record.items():
        if candidate is None or key in _METADATA_KEYS:
            continue
        nk = _norm_key(key)
        if any(pat in nk for pat in patterns):
            parsed = _to_float(candidate)
            if parsed is not None and parsed >= 0:
                return parsed
    return None


def _extract_sleep_stages(
    record: Mapping[str, object], sleep_secs: object
) -> list[int | None]:
    """Extract Deep/REM/Light/Awake sleep durations in seconds (auto-detecting s/min/h)."""
    raw = [
        _first_nonneg_float(record, keys, patterns)
        for (_col, keys), patterns in zip(_SLEEP_STAGE_KEYS, _SLEEP_STAGE_PATTERNS, strict=True)
    ]
    stage_vals = [v for v in raw[:3] if v is not None and v > 0]
    multiplier = _sleep_stage_multiplier(stage_vals, sleep_secs)
    return [round(v * multiplier) if v is not None else None for v in raw]


def _extract_custom_fields(record: Mapping[str, object]) -> str | None:
    """Preserve any additional Intervals.icu custom wellness fields in JSONB."""
    extras: dict[str, object] = {}
    for key, value in record.items():
        if key in _KNOWN_API_KEYS or value is None:
            continue
        if isinstance(value, str | int | float | bool):
            extras[key] = value
    return json.dumps(extras, ensure_ascii=False) if extras else None


def _wellness_params(athlete_id: int | str, record: JsonObject) -> list[object]:
    params: list[object] = [cast(str, record["id"]), athlete_id]
    sleep_secs: object = None
    for column, api_keys, cast_value in _WELLNESS_FIELDS:
        val = _field_value(record, api_keys, cast_value)
        if column == "sleep_secs":
            sleep_secs = val
        params.append(val)
    params.extend(_extract_sleep_stages(record, sleep_secs))
    params.append(_extract_custom_fields(record))
    return params


def _upsert_sql() -> str:
    columns = [
        "day",
        "athlete_id",
        *(column for column, _keys, _cast in _WELLNESS_FIELDS),
        *(column for column, _keys in _SLEEP_STAGE_KEYS),
        "custom_fields",
    ]
    column_list = ", ".join(columns)
    placeholders = ", ".join(["%s"] * len(columns))
    updates = ", ".join(f"{column} = EXCLUDED.{column}" for column in columns[2:])
    return (
        f"INSERT INTO health_wellness ({column_list})\n"
        f"VALUES ({placeholders})\n"
        f"ON CONFLICT (day, athlete_id) DO UPDATE SET\n{updates}"
    )


_UPSERT_SQL = _upsert_sql()


async def sync_wellness(
    athlete_id: int | str,
    client: IntervalsClient,
    db: psycopg.Connection,
    oldest: str,
    newest: str,
) -> int:
    """Fetch wellness from Intervals.icu and upsert to health_wellness."""
    records = await client.get_wellness(str(athlete_id), oldest, newest)
    if not records:
        return 0

    lock_athlete_plan_sync(db, athlete_id)  # type: ignore[arg-type]
    upserted = 0
    with db.cursor() as cur:
        for record in records:
            day = record.get("id")
            if not day:
                continue
            cur.execute(_UPSERT_SQL, tuple(_wellness_params(athlete_id, record)))
            upserted += cur.rowcount

    if upserted > 0:
        bump_plan_version_sync(db, athlete_id)  # type: ignore[arg-type]
    return upserted
