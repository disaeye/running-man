import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from typing import Final, cast
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import DictRow

from application.computation.runs import ComputationRunResult, ComputationRunSpec
from application.computation.service import (
    ComputationExecution,
    PreparedComputation,
    execute_idempotent_computation,
)
from application.load.pmc_incremental import (
    copy_verified_prefix,
    extend_pmc_tail,
    find_pmc_prefix,
    record_pmc_integrity,
)
from domain.algorithms import algorithm_contract
from domain.generated.algorithms import Algorithm
from domain.load.pmc import build_pmc_series

# Stamped on every PMC fact; read from the contract, never declared here.
ALGORITHM_VERSION: Final = algorithm_contract(Algorithm.PMC).version
COMPUTATION_KIND: Final = "pmc"
PMC_METRIC_UNITS: Final = {
    "daily_tss": "points",
    "ctl": "points",
    "atl": "points",
    "tsb": "points",
    "acwr": "ratio",
}
DAY_BUCKET_VERSION: Final = "tz-aware-day-current-day"
RESULT_SET_VERSION: Final = 1


@dataclass(frozen=True, slots=True)
class PmcFactRecomputeResult(ComputationRunResult):
    pass


@dataclass(frozen=True, slots=True)
class PmcMetricFact:
    day: date
    metric_key: str
    unit: str
    value: float


async def recompute_pmc_facts(
    athlete_id: UUID,
    trigger: str = "manual",
    *,
    dirty_from: date | None = None,
) -> PmcFactRecomputeResult:
    async def prepare(
        conn: psycopg.AsyncConnection[DictRow],
    ) -> PreparedComputation[tuple[date, str, dict[date, float]]]:
        athlete_tz = await _athlete_timezone(conn, athlete_id)
        today = datetime.now(ZoneInfo(athlete_tz)).date()
        daily_tss = await _current_daily_tss(conn, athlete_id, athlete_tz, today)
        return PreparedComputation(
            spec=ComputationRunSpec(
                athlete_id=athlete_id,
                computation_kind=COMPUTATION_KIND,
                algorithm_version=ALGORITHM_VERSION,
                input_fingerprint=_fingerprint_daily_tss(daily_tss, athlete_tz, today),
                input_timezone=athlete_tz,
                trigger=trigger,
                input_window_start=(
                    datetime.combine(min(daily_tss), time.min, tzinfo=UTC) if daily_tss else None
                ),
                input_window_end=datetime.combine(today, time.max, tzinfo=UTC),
            ),
            payload=(today, athlete_tz, daily_tss),
        )

    async def write(
        conn: psycopg.AsyncConnection[DictRow],
        run_id: UUID,
        payload: tuple[date, str, dict[date, float]],
    ) -> int:
        today, athlete_tz, daily_tss = payload
        prefix = await find_pmc_prefix(
            conn,
            athlete_id,
            daily_tss,
            athlete_tz,
            today,
            dirty_from,
            ALGORITHM_VERSION,
            _fingerprint_daily_tss,
        )
        if prefix is not None and not await copy_verified_prefix(conn, athlete_id, prefix, run_id):
            prefix = None
        copied = prefix.rows if prefix else 0
        if prefix is None:
            facts = _pmc_facts_for_daily_tss(daily_tss, today)
        else:
            facts = _facts_from_points(extend_pmc_tail(daily_tss, prefix, today))
        written = copied + await _insert_pmc_facts(conn, athlete_id, run_id, facts)
        await record_pmc_integrity(conn, run_id)
        return written

    result = await execute_idempotent_computation(
        ComputationExecution(
            athlete_id=athlete_id,
            computation_kind=COMPUTATION_KIND,
            prepare=prepare,
            write=write,
        )
    )
    return _pmc_result(result)


async def _athlete_timezone(conn: psycopg.AsyncConnection[DictRow], athlete_id: UUID) -> str:
    async with conn.cursor() as cur:
        _ = await cur.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
        row = await cur.fetchone()
    raw = row["timezone"] if row else None
    timezone = str(raw or "UTC")
    _ = ZoneInfo(timezone)
    return timezone


async def _current_daily_tss(
    conn: psycopg.AsyncConnection[DictRow],
    athlete_id: UUID,
    athlete_tz: str,
    today: date,
) -> dict[date, float]:
    query = """
    SELECT (a.start_time AT TIME ZONE %s)::date AS day, COALESCE(SUM(tss.value), 0) AS tss
    FROM activity_compute AS a
    JOIN current_activity_facts AS tss
      ON tss.athlete_id = a.athlete_id
     AND tss.subject_key = a.activity_id
     AND tss.metric_key = 'tss'
    WHERE a.athlete_id = %s AND (a.start_time AT TIME ZONE %s)::date <= %s
    GROUP BY day
    ORDER BY day
    """
    async with conn.cursor() as cur:
        _ = await cur.execute(query, (athlete_tz, athlete_id, athlete_tz, today))
        rows = await cur.fetchall()
    return {cast(date, row["day"]): float(row["tss"]) for row in rows}


def _fingerprint_daily_tss(daily_tss: dict[date, float], athlete_tz: str, today: date) -> str:
    payload = [{"day": day.isoformat(), "tss": daily_tss[day]} for day in sorted(daily_tss)]
    encoded = json.dumps(
        {
            "bucket": DAY_BUCKET_VERSION,
            "result_set": RESULT_SET_VERSION,
            "tz": athlete_tz,
            "today": today.isoformat(),
            "days": payload,
        },
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    )
    return hashlib.sha256(encoded.encode()).hexdigest()


def _pmc_facts_for_daily_tss(
    daily_tss: dict[date, float], today: date | None = None
) -> tuple[PmcMetricFact, ...]:
    if not daily_tss:
        return ()
    first_day = min(daily_tss)
    last_day = max(daily_tss)
    if today is not None and first_day > today:
        return ()
    daily_tss = {day: value for day, value in daily_tss.items() if day <= (today or last_day)}
    if not daily_tss:
        return ()
    return _facts_from_points(build_pmc_series(daily_tss, end_day=today))


def _facts_from_points(series: list[dict[str, date | float | None]]) -> tuple[PmcMetricFact, ...]:
    facts: list[PmcMetricFact] = []
    for point in series:
        day = cast(date, point["day"])
        facts.extend(
            (
                _fact(day, "daily_tss", _point_float(point, "tss")),
                _fact(day, "ctl", _point_float(point, "ctl")),
                _fact(day, "atl", _point_float(point, "atl")),
                _fact(day, "tsb", _point_float(point, "tsb")),
            )
        )
        acwr = point["acwr"]
        if acwr is not None:
            facts.append(_fact(day, "acwr", cast(float, acwr)))
    return tuple(facts)


def _fact(day: date, metric_key: str, value: float) -> PmcMetricFact:
    return PmcMetricFact(day, metric_key, PMC_METRIC_UNITS[metric_key], float(value))


def _point_float(point: dict[str, date | float | None], key: str) -> float:
    value = point[key]
    assert isinstance(value, float | int), f"{key} missing from PMC point"
    return float(value)


async def _insert_pmc_facts(
    conn: psycopg.AsyncConnection[DictRow],
    athlete_id: UUID,
    run_id: UUID,
    facts: tuple[PmcMetricFact, ...],
) -> int:
    query = """
    INSERT INTO derived_metric_facts (
        athlete_id, subject_type, subject_key, metric_key, unit, value,
        effective_at, algorithm_version, computation_run_id, method, confidence
    ) VALUES (%s, 'day', %s, %s, %s, %s, %s, %s, %s, 'pmc_from_activity_tss', 1.0)
    """
    values = [
        (
            athlete_id,
            fact.day.isoformat(),
            fact.metric_key,
            fact.unit,
            fact.value,
            datetime.combine(fact.day, time.min, tzinfo=UTC),
            ALGORITHM_VERSION,
            run_id,
        )
        for fact in facts
    ]
    if not values:
        return 0
    async with conn.cursor() as cur:
        await cur.executemany(query, values)
    return len(values)


def _pmc_result(result: ComputationRunResult) -> PmcFactRecomputeResult:
    return PmcFactRecomputeResult(
        computation_run_id=result.computation_run_id,
        status=result.status,
        rows_affected=result.rows_affected,
    )
