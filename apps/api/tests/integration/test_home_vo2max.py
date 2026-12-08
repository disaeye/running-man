"""The home page's latest VO₂max equals what the original series query returned.

The original path read ``get_athlete_daily_facts`` filtered to ``vo2max``; the
home page now reads ``health_wellness`` directly. Both are compared against the
exact text migration head installs: revision ``w9x0y1z2a3b4`` applies
``_effective`` (the athlete's manual weight/soreness override) to
``DAILY_FACTS_WITH_BOUNDS``. It is installed in a rolled-back transaction because
the isolated database's live function predates head (it reads ``activity_summary``
and projects no VO₂max) and cannot stand in for the supported schema state.
"""

import importlib.util
from contextlib import nullcontext
from datetime import date
from pathlib import Path
from statistics import median
from time import perf_counter
from uuid import UUID, uuid4

import pytest

from domain.generated.metrics import Metric
from domain.metric_series import MetricSeriesGrain, MetricSeriesQuery
from infrastructure.db.migration_sql.fact_partition_bounds_sql import DAILY_FACTS_WITH_BOUNDS
from infrastructure.db.pool import get_pool
from infrastructure.repositories import metric_series, wellness
from infrastructure.repositories.metric_series import MetricSeriesRepo
from presentation.api.home_summary import _load_latest_vo2max
from presentation.api.home_summary_schemas import DatedVo2maxResponse

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

FLOOR = date(1970, 1, 1)
_MIGRATIONS = Path(__file__).resolve().parents[2] / "alembic" / "versions"


def _head_daily_facts_sql() -> str:
    """The fact function text exactly as migration head installs it."""
    name = "w9x0y1z2a3b4_wellness_manual_overrides"
    spec = importlib.util.spec_from_file_location(name, _MIGRATIONS / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return str(module._effective(DAILY_FACTS_WITH_BOUNDS))


async def _original_latest(athlete_id: UUID, end: date) -> DatedVo2maxResponse | None:
    """Exactly the derivation the home page used before the direct read."""
    records = await MetricSeriesRepo().fetch(
        MetricSeriesQuery(
            athlete_id=athlete_id,
            metric=Metric.VO2MAX,
            grain=MetricSeriesGrain.DAILY,
            start=FLOOR,
            end=end,
            sport=None,
        )
    )
    for row in reversed(records):
        if row.value is not None:
            return DatedVo2maxResponse(value=float(row.value), day=row.period)
    return None


async def test_direct_read_equals_the_original_series_query_under_head_schema(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner, other = uuid4(), uuid4()
    first, latest, missing, future = (
        date(2026, 4, 1),
        date(2026, 5, 1),
        date(2026, 5, 2),
        date(2026, 6, 1),
    )
    async with get_pool().connection() as conn, conn.transaction(force_rollback=True):
        await conn.execute(_head_daily_facts_sql())
        monkeypatch.setattr(wellness, "_connect", lambda: nullcontext(conn))
        monkeypatch.setattr(metric_series, "_connect", lambda: nullcontext(conn))
        async with conn.cursor() as cur:
            await cur.executemany(
                "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
                [(athlete, f"{athlete}@example.test") for athlete in (owner, other)],
            )
            await cur.executemany(
                "INSERT INTO health_wellness (athlete_id, day, vo2max) VALUES (%s, %s, %s)",
                [
                    (owner, first, 42.5),
                    (owner, latest, 48.75),
                    (owner, missing, None),
                    (owner, future, 51.0),
                    (other, missing, 60.0),
                ],
            )

        cases = {
            date(1969, 12, 31): None,
            date(2026, 3, 31): None,
            first: DatedVo2maxResponse(day=first, value=42.5),
            latest: DatedVo2maxResponse(day=latest, value=48.75),
            missing: DatedVo2maxResponse(day=latest, value=48.75),
            future: DatedVo2maxResponse(day=future, value=51.0),
        }
        for end, expected in cases.items():
            original = await _original_latest(owner, end)
            assert await _load_latest_vo2max(owner, end) == original == expected
        other_expected = DatedVo2maxResponse(day=missing, value=60.0)
        assert await _load_latest_vo2max(other, future) == await _original_latest(other, future)
        assert await _load_latest_vo2max(other, future) == other_expected

        # Both paths honour the metric registry the same way.
        await conn.execute(
            "UPDATE metric_definitions SET deprecated_at = now() WHERE metric_key = 'vo2max'"
        )
        assert await _load_latest_vo2max(owner, future) is None
        assert await _original_latest(owner, future) is None
        await conn.execute(
            "UPDATE metric_definitions SET deprecated_at = NULL WHERE metric_key = 'vo2max'"
        )

        # Same output, warm, alternating rounds; one connection, synthetic history.
        samples: dict[str, list[float]] = {"original": [], "direct": []}
        for round_index in range(7):
            order = ("original", "direct") if round_index % 2 == 0 else ("direct", "original")
            for kind in order:
                started = perf_counter()
                if kind == "original":
                    result = await _original_latest(owner, future)
                else:
                    result = await _load_latest_vo2max(owner, future)
                samples[kind].append((perf_counter() - started) * 1000)
                assert result == DatedVo2maxResponse(day=future, value=51.0)
        print(
            {
                "pairs": 7,
                "samples_ms": samples,
                "original_median_ms": median(samples["original"]),
                "direct_median_ms": median(samples["direct"]),
            }
        )
