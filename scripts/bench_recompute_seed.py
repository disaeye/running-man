"""Seeding and stage timing for the isolated ``bench_recompute`` benchmark."""

from __future__ import annotations

import importlib
import resource
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from time import perf_counter
from typing import Any, TypeAlias, cast
from urllib.parse import urlsplit

import psycopg
from psycopg.rows import DictRow, dict_row

TEST_DB = "wind_runner_test"
TEST_PORT = 5433
_ACTIVITY_SECONDS = 3600
_SAMPLE_INTERVAL_S = 1

# (stage label, attribute) — the names ``orchestration`` binds at import time.
# The chain calls these through its own module globals, so the wrapper must be
# installed on ``orchestration`` itself, not on the defining modules.
STAGES: tuple[tuple[str, str], ...] = (
    ("physiology", "calculate_physiology"),
    ("activity_load", "recompute_activity_load_facts"),
    ("pmc", "recompute_pmc_facts"),
    ("classification", "recompute_session_classifications"),
    ("goal_progress", "refresh_active_goal_progress"),
    ("plan_adjustment", "maybe_detect_adjustments"),
)
_ORCHESTRATION = "application.computation.orchestration"

_SEED_ACTIVITY_SQL = """
INSERT INTO activity_summary (
    activity_id, athlete_id, start_time, sport, duration_s, distance_m, avg_hr, max_hr
) VALUES (%s, %s, %s, 'run', %s, %s, %s, %s)
"""
_SEED_STREAMS_SQL = """
INSERT INTO activity_streams (sample_time, activity_id, athlete_id, metric_type, value)
SELECT %s::timestamptz + make_interval(secs => i * %s), %s, %s, m.metric, m.value
FROM generate_series(0, %s) AS i
CROSS JOIN LATERAL (VALUES
    ('heart_rate', 140.0 + (i %% 40)),
    ('speed', 3.2 + (i %% 7) * 0.05),
    ('altitude', 50.0 + (i %% 100) * 0.1)
) AS m(metric, value)
"""
_SEED_THRESHOLD_SQL = """
INSERT INTO athlete_thresholds (athlete_id, effective_from, threshold_pace, lthr, hr_max, source)
VALUES (%s, '2020-01-01', 270, 180, 190, 'manual')
ON CONFLICT (athlete_id, effective_from) DO NOTHING
"""

# Mirrors infrastructure/db/pool.py: `row_factory=dict_row` yields dict rows at
# runtime, but psycopg types the connection as TupleRow, so the factory is cast.
AsyncCur: TypeAlias = psycopg.AsyncCursor[DictRow]
AsyncConn: TypeAlias = psycopg.AsyncConnection[DictRow]


@dataclass(frozen=True)
class StageReading:
    wall_ms: float
    rss_mib: float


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
        raise ValueError(f"Refusing to benchmark: expected {TEST_DB} on 127.0.0.1:{TEST_PORT}")
    return url


async def connect(dsn: str) -> AsyncConn:
    return cast(
        AsyncConn, await psycopg.AsyncConnection.connect(dsn, row_factory=cast(Any, dict_row))
    )


def rss_peak_mib() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024


def current_rss_mib() -> float:
    for line in Path("/proc/self/status").read_text().splitlines():
        if line.startswith("VmRSS:"):
            return int(line.split()[1]) / 1024
    return 0.0


class Chain:
    """Times the production chain by wrapping stage callables, then restores them."""

    def __init__(self) -> None:
        self.readings: OrderedDict[str, list[StageReading]] = OrderedDict(
            (label, []) for label, _ in STAGES
        )
        self._originals: dict[str, Any] = {}

    def install(self) -> None:
        module = importlib.import_module(_ORCHESTRATION)
        for label, attribute in STAGES:
            original = getattr(module, attribute)
            self._originals[attribute] = original
            setattr(module, attribute, self._wrap(label, original))

    def _wrap(
        self, label: str, original: Callable[..., Awaitable[Any]]
    ) -> Callable[..., Awaitable[Any]]:
        readings = self.readings[label]

        async def timed(*args: Any, **kwargs: Any) -> Any:
            before = current_rss_mib()
            started = perf_counter()
            try:
                return await original(*args, **kwargs)
            finally:
                wall = (perf_counter() - started) * 1000
                readings.append(StageReading(wall, max(before, current_rss_mib())))

        return timed

    def restore(self) -> None:
        module = importlib.import_module(_ORCHESTRATION)
        for attribute, original in self._originals.items():
            setattr(module, attribute, original)
        self._originals.clear()

    def summarize(self, run_index: int) -> dict[str, object]:
        stages: dict[str, object] = {}
        total = 0.0
        for label, readings in self.readings.items():
            if run_index >= len(readings):
                continue
            reading = readings[run_index]
            total += reading.wall_ms
            stages[label] = {
                "wall_ms": round(reading.wall_ms, 1),
                "rss_mib": round(reading.rss_mib, 1),
            }
        return {"stages": stages, "sum_stages_ms": round(total, 1)}


async def seed_activity(
    cur: AsyncCur, athlete_id: object, when: datetime,
    activity_id: str, distance: int, avg_hr: int, max_hr: int,
) -> None:
    await cur.execute(
        _SEED_ACTIVITY_SQL,
        (activity_id, athlete_id, when, _ACTIVITY_SECONDS, distance, avg_hr, max_hr),
    )
    await cur.execute(
        _SEED_STREAMS_SQL,
        (when, _SAMPLE_INTERVAL_S, activity_id, athlete_id, _ACTIVITY_SECONDS - 1),
    )


async def seed_history(cur: AsyncCur, athlete_id: object, activities: int, start: datetime) -> None:
    """``activities`` one-hour runs at 1 Hz with HR/speed/altitude, one per day."""
    for index in range(activities):
        await seed_activity(
            cur, athlete_id, start + timedelta(days=index),
            f"bench-{athlete_id}-{index:05d}", 10000 + index, 150, 185,
        )


async def seed_athlete(
    conn: AsyncConn, athlete_id: object, activities: int, start: datetime
) -> None:
    async with conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (athlete_id, f"bench-recompute-{athlete_id}@example.test"),
        )
        await cur.execute(_SEED_THRESHOLD_SQL, (athlete_id,))
        await seed_history(cur, athlete_id, activities, start)
    await conn.commit()


async def count(cur: AsyncCur, sql: str, athlete_id: object) -> int:
    row = await (await cur.execute(sql, (athlete_id,))).fetchone()
    return int(row["n"]) if row else 0


async def published_counts(cur: AsyncCur, athlete_id: object) -> dict[str, int]:
    return {
        "published": await count(
            cur, "SELECT count(*) AS n FROM published_metric_results WHERE athlete_id = %s",
            athlete_id,
        ),
        "activity_facts": await count(
            cur, "SELECT count(*) AS n FROM current_activity_facts WHERE athlete_id = %s",
            athlete_id,
        ),
        "runs": await count(
            cur, "SELECT count(*) AS n FROM computation_runs WHERE athlete_id = %s", athlete_id
        ),
    }
