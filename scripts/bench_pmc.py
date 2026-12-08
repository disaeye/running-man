#!/usr/bin/env python3
"""Benchmark the PMC daily-load read against the API's own SQL on the isolated test DB.

Refuses anything but the local compose ``wind_runner_test`` database, seeds a
rolled-back synthetic history, and reuses the exact statement the API runs.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path
from time import perf_counter
from typing import Any, cast
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import psycopg
from psycopg.rows import dict_row

REPO = Path(__file__).resolve().parents[1]
# The script directory is on sys.path only when run as `python scripts/...`;
# add it explicitly so the script also imports when loaded by path (tests).
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(REPO / "apps" / "api" / "src"))
sys.path.insert(0, str(REPO))

# Both modules live outside scripts/, so the path is set before importing them.
from perf_stats import timing_summary  # noqa: E402

from domain.algorithms import algorithm_contract  # noqa: E402
from domain.generated.algorithms import Algorithm  # noqa: E402
from infrastructure.repositories.pmc import CURRENT_DAILY_LOAD_QUERY  # noqa: E402

TEST_DB = "wind_runner_test"
TEST_PORT = 5433
MAX_DAYS = 3650
MAX_RUNS = 10000
PMC_P99_SLO_MS = 2000
_METRICS = ("daily_tss", "ctl", "atl", "tsb")
# The schema enforces semver and a SHA-256 fingerprint, so the seed carries the
# real PMC version and a digest of its own inputs, as the application does.
_VERSION = algorithm_contract(Algorithm.PMC).version
_SEED_RUN_SQL = """
INSERT INTO computation_runs (
    id, athlete_id, computation_kind, algorithm_version, input_fingerprint,
    trigger, status, rows_affected, finished_at, input_timezone
) VALUES (%s, %s, 'pmc', %s, %s, 'bench', 'success', %s, now(), 'UTC')
RETURNING id
"""
_SEED_FACTS_SQL = """
INSERT INTO derived_metric_facts (
    athlete_id, subject_type, subject_key, metric_key, unit, value,
    effective_at, algorithm_version, computation_run_id, method, confidence
)
SELECT %s, 'day', d::text, m.metric_key, 'points', 50.0,
       d::timestamp, %s, %s, 'bench', 1.0
FROM generate_series(%s::date, %s::date, '1 day') AS d
CROSS JOIN unnest(%s::text[]) AS m(metric_key)
"""
# The daily view only recognises strict ISO day keys (see current_daily_facts),
# so the seed writes the same text the application writes.
_SEED_FACTS_SQL = _SEED_FACTS_SQL.replace("d::text", "d::date::text")
_PUBLISH_SQL = """
INSERT INTO published_metric_results (athlete_id, computation_kind, computation_run_id)
VALUES (%s, 'pmc', %s)
"""


Row = dict[str, object]


def isolated_dsn(url: str) -> str:
    """Accept only the local compose test database; everything else is refused."""
    parsed = urlsplit(url.replace("postgresql+asyncpg://", "postgresql://", 1))
    if (
        parsed.scheme != "postgresql"
        or parsed.hostname not in {"127.0.0.1", "localhost"}
        or parsed.port != TEST_PORT
        or parsed.path != f"/{TEST_DB}"
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError(
            "Refusing to benchmark: expected the local "
            f"{TEST_DB} database on 127.0.0.1:{TEST_PORT}"
        )
    return url


def seed_history(cur: psycopg.Cursor[Row], athlete: UUID, first: date, days: int) -> None:
    """A published PMC result set with ``days`` rows per metric, inside the caller's transaction."""
    cur.execute(
        "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
        (athlete, f"bench-pmc-{athlete}@example.test"),
    )
    fingerprint = sha256(f"{athlete}|{first}|{days}".encode()).hexdigest()
    cur.execute(_SEED_RUN_SQL, (uuid4(), athlete, _VERSION, fingerprint, days * len(_METRICS)))
    run_row: Row | None = cur.fetchone()
    if run_row is None:
        raise SystemExit("seed run was not inserted")
    run_id = cast(UUID, run_row["id"])
    last = first + timedelta(days=days - 1)
    cur.execute(_SEED_FACTS_SQL, (athlete, _VERSION, run_id, first, last, list(_METRICS)))
    cur.execute(_PUBLISH_SQL, (athlete, run_id))


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", default=os.environ.get("TEST_DATABASE_URL", ""))
    parser.add_argument("--days", type=int, default=90)
    parser.add_argument("--runs", type=int, default=100)
    parser.add_argument("--confirm-isolated", action="store_true")
    args = parser.parse_args(argv)
    if not args.confirm_isolated or not 1 <= args.days <= MAX_DAYS:
        parser.error("pass --confirm-isolated")
    if not 1 <= args.runs <= MAX_RUNS:
        parser.error(f"--days must be 1–{MAX_DAYS}; --runs must be 1–{MAX_RUNS}")
    try:
        dsn = isolated_dsn(args.database_url)
    except ValueError as exc:
        parser.error(str(exc))

    athlete, first, last = uuid4(), date(2026, 1, 1), date(2026, 12, 31)
    samples: list[float] = []
    # Mirrors infrastructure/db/pool.py: dict_row yields dict rows at runtime,
    # but psycopg types the connection as TupleRow, so the factory is cast.
    with psycopg.connect(dsn, row_factory=cast(Any, dict_row)) as conn:
        database_row = conn.execute("SELECT current_database() AS db").fetchone()
        if database_row is None or database_row["db"] != TEST_DB:
            raise SystemExit("connected database is not the isolated test database")
        with conn.transaction(force_rollback=True), conn.cursor() as cur:
            seed_history(cur, athlete, first, args.days)
            cur.execute(CURRENT_DAILY_LOAD_QUERY, (athlete, first, last))
            if len(cur.fetchall()) != args.days:
                raise SystemExit("seeded history is not readable as the published PMC result set")
            for _ in range(args.runs):
                started = perf_counter()
                cur.execute(CURRENT_DAILY_LOAD_QUERY, (athlete, first, last))
                cur.fetchall()
                samples.append((perf_counter() - started) * 1000)
    stats = timing_summary(samples)
    report = {"database": TEST_DB, "days": args.days, "runs": args.runs, **stats}
    print(json.dumps(report, indent=2))
    return 0 if (stats["p99_ms"] or 0) < PMC_P99_SLO_MS else 1


if __name__ == "__main__":
    raise SystemExit(main())
