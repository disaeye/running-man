"""Validated PMC prefix reuse; the caller still publishes a complete new run.

The pointer never targets a sparse run.  A saved prefix is accepted only when
it belongs to a complete current publication and its exact input fingerprint
matches today's inputs through that run's original end date.  Any ambiguity
returns None and the caller runs the unchanged full-history computation.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256
from typing import cast
from uuid import UUID

import psycopg
from psycopg.rows import DictRow

from domain.load.acwr import ACUTE_LAMBDA, CHRONIC_LAMBDA, MIN_CHRONIC_LOAD, MIN_HISTORY_DAYS
from domain.load.constants import ATL_DECAY_DAYS, CTL_DECAY_DAYS

Fingerprint = Callable[[dict[date, float], str, date], str]


@dataclass(frozen=True, slots=True)
class PmcPrefix:
    run_id: UUID
    start_day: date
    end_day: date
    rows: int
    integrity_hash: str


async def facts_hash(conn: psycopg.AsyncConnection[DictRow], run_id: UUID) -> str:
    cur = await conn.execute(
        "SELECT athlete_id, subject_type, subject_key, metric_key, unit, value, "
        "effective_at, algorithm_version, method, confidence, metadata "
        "FROM derived_metric_facts WHERE computation_run_id = %s "
        "ORDER BY subject_key, metric_key, effective_at",
        (run_id,),
    )
    digest = sha256()
    keys = (
        "athlete_id",
        "subject_type",
        "subject_key",
        "metric_key",
        "unit",
        "value",
        "effective_at",
        "algorithm_version",
        "method",
        "confidence",
        "metadata",
    )
    for row in await cur.fetchall():
        for key in keys:
            value = row[key]
            if isinstance(value, datetime):
                item = value.astimezone(UTC).isoformat()
            elif isinstance(value, float):
                item = value.hex()
            elif isinstance(value, dict | list):
                item = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
            else:
                item = str(value)
            digest.update(f"{len(item)}:{item}".encode())
    return digest.hexdigest()


def extend_pmc_tail(
    daily_tss: dict[date, float], prefix: PmcPrefix, today: date
) -> list[dict[str, date | float | None]]:
    """Continue the original daily arithmetic, including both ACWR EWMA states.

    CTL and ATL are reconstructed from all inputs here, while output rows are
    only created for the new days.  This keeps floating point ordering identical
    without trusting rounded/partial saved state or adding a schema column.
    """
    ctl = atl = 0.0
    acute = chronic = daily_tss[prefix.start_day]
    day = prefix.start_day
    index = 0
    result: list[dict[str, date | float | None]] = []
    while day <= today:
        tss = daily_tss.get(day, 0.0)
        ctl += (tss - ctl) / CTL_DECAY_DAYS
        atl += (tss - atl) / ATL_DECAY_DAYS
        acute = ACUTE_LAMBDA * tss + (1.0 - ACUTE_LAMBDA) * acute
        chronic = CHRONIC_LAMBDA * tss + (1.0 - CHRONIC_LAMBDA) * chronic
        index += 1
        if day > prefix.end_day:
            valid_ratio = index >= MIN_HISTORY_DAYS and chronic >= MIN_CHRONIC_LOAD
            acwr = acute / chronic if valid_ratio else None
            result.append(
                {
                    "day": day,
                    "ctl": ctl,
                    "atl": atl,
                    "tsb": ctl - atl,
                    "tss": tss,
                    "acwr": acwr,
                }
            )
        day += timedelta(days=1)
    return result


async def find_pmc_prefix(  # noqa: PLR0911
    conn: psycopg.AsyncConnection[DictRow],
    athlete_id: UUID,
    daily_tss: dict[date, float],
    timezone: str,
    today: date,
    dirty_from: date | None,
    algorithm_version: str,
    fingerprint: Fingerprint,
) -> PmcPrefix | None:
    """Reuse only a pure append after a fully verified publication's end day."""
    if not daily_tss or dirty_from is None:
        return None
    cur = await conn.execute(
        """
        SELECT r.id, r.input_timezone, r.algorithm_version, r.status, r.input_window_end,
               r.input_fingerprint, r.rows_affected, r.detail,
               (SELECT count(*) FROM derived_metric_facts f
                WHERE f.computation_run_id = r.id AND f.athlete_id = r.athlete_id) AS actual
        FROM published_metric_results p
        JOIN computation_runs r ON r.id = p.computation_run_id
        WHERE p.athlete_id = %s AND p.computation_kind = 'pmc'
        """,
        (athlete_id,),
    )
    run = await cur.fetchone()
    if run is None or run["status"] != "success" or run["algorithm_version"] != algorithm_version:
        return None
    if run["input_timezone"] != timezone or run["actual"] != run["rows_affected"]:
        return None
    end = run["input_window_end"]
    if not isinstance(end, datetime) or end.tzinfo is None:
        return None
    # The run spec stores the local-day label at UTC day-end. PostgreSQL may
    # return the same instant expressed in the connection's session timezone.
    old_end = end.astimezone(UTC).date()
    if old_end >= today or dirty_from <= old_end:
        return None
    old_tss = {day: value for day, value in daily_tss.items() if day <= old_end}
    if not old_tss or fingerprint(old_tss, timezone, old_end) != run["input_fingerprint"]:
        return None
    run_id = cast(UUID, run["id"])
    if not await _prefix_rows_valid(conn, run_id, min(old_tss), old_end, algorithm_version):
        return None
    detail = run["detail"]
    if not isinstance(detail, dict) or not isinstance(detail.get("pmc_fact_hash"), str):
        return None
    digest = await facts_hash(conn, run_id)
    if digest != detail["pmc_fact_hash"]:
        return None
    return PmcPrefix(run_id, min(old_tss), old_end, int(run["actual"]), digest)


async def _prefix_rows_valid(
    conn: psycopg.AsyncConnection[DictRow], run_id: UUID, start: date, end: date, version: str
) -> bool:
    cur = await conn.execute(
        """
        SELECT count(*) AS n,
          count(DISTINCT (subject_key, metric_key)) AS distinct_n,
          bool_and(subject_type = 'day' AND algorithm_version = %s AND
            subject_key ~ '^\\d{4}-\\d{2}-\\d{2}$' AND
            subject_key BETWEEN %s AND %s AND
            metric_key = ANY(%s) AND method = 'pmc_from_activity_tss' AND
            confidence = 1.0 AND metadata = '{}'::jsonb AND
            value NOT IN ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8)) AS valid,
          min(subject_key) AS first_day, max(subject_key) AS last_day,
          count(*) FILTER (WHERE metric_key = 'daily_tss') AS tss_count,
          count(*) FILTER (WHERE metric_key = 'ctl') AS ctl_count,
          count(*) FILTER (WHERE metric_key = 'atl') AS atl_count,
          count(*) FILTER (WHERE metric_key = 'tsb') AS tsb_count,
          count(*) FILTER (WHERE metric_key = 'acwr') AS acwr_count
        FROM derived_metric_facts WHERE computation_run_id = %s
        """,
        (
            version,
            start.isoformat(),
            end.isoformat(),
            ["daily_tss", "ctl", "atl", "tsb", "acwr"],
            run_id,
        ),
    )
    row = await cur.fetchone()
    days = (end - start).days + 1
    if row is None or not row["valid"] or days <= 0:
        return False
    required = [row[f"{name}_count"] == days for name in ("tss", "ctl", "atl", "tsb")]
    return bool(
        all(required)
        and row["n"] == row["distinct_n"]
        and row["first_day"] == start.isoformat()
        and row["last_day"] == end.isoformat()
        and row["acwr_count"] <= days
    )


async def copy_pmc_prefix(
    conn: psycopg.AsyncConnection[DictRow], athlete_id: UUID, source: UUID, target: UUID
) -> int:
    """Copy every published prefix fact into the new run in the same transaction."""
    cur = await conn.execute(
        """
        INSERT INTO derived_metric_facts (
            athlete_id, subject_type, subject_key, metric_key, unit, value, effective_at,
            algorithm_version, computation_run_id, method, confidence, metadata
        )
        SELECT athlete_id, subject_type, subject_key, metric_key, unit, value, effective_at,
               algorithm_version, %s, method, confidence, metadata
        FROM derived_metric_facts WHERE athlete_id = %s AND computation_run_id = %s
        """,
        (target, athlete_id, source),
    )
    return cur.rowcount


async def copy_verified_prefix(
    conn: psycopg.AsyncConnection[DictRow], athlete_id: UUID, prefix: PmcPrefix, target: UUID
) -> bool:
    """Detect a source change between validation and copy without accepting partial data."""
    count = await copy_pmc_prefix(conn, athlete_id, prefix.run_id, target)
    if count == prefix.rows and await facts_hash(conn, target) == prefix.integrity_hash:
        return True
    await conn.execute("DELETE FROM derived_metric_facts WHERE computation_run_id = %s", (target,))
    return False


async def record_pmc_integrity(
    conn: psycopg.AsyncConnection[DictRow], run_id: UUID, digest: str | None = None
) -> None:
    """Stamp only known-good facts in the publication transaction."""
    if digest is None:
        digest = await facts_hash(conn, run_id)
    cur = await conn.execute(
        "UPDATE computation_runs SET detail = "
        "detail || jsonb_build_object('pmc_fact_hash', %s::text) "
        "WHERE id = %s AND computation_kind = 'pmc' AND status = 'running'",
        (digest, run_id),
    )
    if cur.rowcount != 1:
        raise RuntimeError("PMC integrity stamp did not update the running calculation")
