"""The PMC benchmark measures the API's own statement and refuses unsafe targets."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from infrastructure.repositories.pmc import CURRENT_DAILY_LOAD_QUERY

SCRIPTS = Path(__file__).resolve().parents[4] / "scripts"
assert (SCRIPTS / "bench_pmc.py").is_file(), f"bench_pmc.py not found at {SCRIPTS}"


def _load_bench_pmc():
    # Loaded by path: scripts/ is not on the static import path, so a plain
    # `import bench_pmc` fails under pytest's importlib mode.
    spec = importlib.util.spec_from_file_location("bench_pmc", SCRIPTS / "bench_pmc.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


pytestmark = pytest.mark.no_db


def test_benchmark_runs_the_api_statement() -> None:
    bench = _load_bench_pmc()
    assert bench.CURRENT_DAILY_LOAD_QUERY is CURRENT_DAILY_LOAD_QUERY
    assert "current_daily_facts" in CURRENT_DAILY_LOAD_QUERY


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://x@db.example.com/wind_runner_test",
        "postgresql://x@127.0.0.1:5432/wind_runner_test",
        "postgresql://x@127.0.0.1:5433/postgres",
        "postgresql://x@127.0.0.1:5433/wind_runner",
        "postgresql://x@postgres:5432/wind_runner_test",
        "postgresql://x@127.0.0.1:5433/wind_runner_test?port=5432",
        "postgresql://x@127.0.0.1:5433/wind_runner_test?host=db.example.com",
        "http://127.0.0.1:5433/wind_runner_test",
    ],
)
def test_benchmark_refuses_unsafe_targets(url: str) -> None:
    with pytest.raises(ValueError, match="Refusing to benchmark"):
        _load_bench_pmc().isolated_dsn(url)


def test_benchmark_accepts_only_the_isolated_test_db() -> None:
    dsn = "postgresql://wind_runner@127.0.0.1:5433/wind_runner_test"
    assert _load_bench_pmc().isolated_dsn(dsn) == dsn
    # The asyncpg scheme is accepted for validation and returned untouched.
    asyncpg_dsn = dsn.replace("postgresql://", "postgresql+asyncpg://")
    assert _load_bench_pmc().isolated_dsn(asyncpg_dsn) == asyncpg_dsn


def test_seed_writes_iso_day_keys_the_daily_view_recognises() -> None:
    assert "d::date::text" in _load_bench_pmc()._SEED_FACTS_SQL
