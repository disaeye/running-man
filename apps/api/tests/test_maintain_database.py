from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

import anyio
import pytest

pytestmark = pytest.mark.no_db

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "maintain_database.py"


def load_script_module():
    # scripts/ is not on pytest's pythonpath, so load it by path like the
    # subprocess tests do.
    spec = importlib.util.spec_from_file_location("maintain_database", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run_script(*args: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        cwd=SCRIPT.parents[1],
        env=env,
        check=False,
        capture_output=True,
        text=True,
    )


def test_partitions_plan_reports_future_months_without_database_writes() -> None:
    result = run_script(
        "partitions",
        "--database-url",
        "postgresql://unused@example.invalid/db",
        "--months-ahead",
        "24",
        "--from-month",
        "2026-07-01",
        "--dry-run",
        "--json",
    )
    payload = json.loads(result.stdout)
    assert result.returncode == 0
    assert payload["status"] == "ok"
    assert payload["dry_run"] is True
    assert payload["changes"] == 72
    assert payload["health"]["months_ahead"] == 24


def test_partition_hash_reports_stable_dry_run_catalog_hash() -> None:
    first = run_script(
        "partition-hash",
        "--database-url",
        "postgresql://unused@example.invalid/db",
        "--months-ahead",
        "24",
        "--from-month",
        "2026-07-01",
        "--dry-run",
        "--json",
    )
    second = run_script(
        "partition-hash",
        "--database-url",
        "postgresql://unused@example.invalid/db",
        "--months-ahead",
        "24",
        "--from-month",
        "2026-07-01",
        "--dry-run",
        "--json",
    )
    first_payload = json.loads(first.stdout)
    second_payload = json.loads(second.stdout)
    assert first.returncode == 0
    assert second.returncode == 0
    assert first_payload["catalog_hash"] == second_payload["catalog_hash"]
    assert first_payload["objects"] == second_payload["objects"]


def test_stale_audit_outputs_json_hook_without_writes() -> None:
    result = run_script(
        "stale-audit",
        "--database-url",
        "postgresql://unused@example.invalid/db",
        "--dry-run",
        "--json",
    )
    payload = json.loads(result.stdout)
    assert result.returncode == 0
    assert payload == {
        "audits": [],
        "dry_run": True,
        "status": "ok",
        "writes": 0,
    }


def test_stale_recompute_dry_run_reports_json_hook_without_writes() -> None:
    result = run_script(
        "stale-recompute",
        "--database-url",
        "postgresql://unused@example.invalid/db",
        "--dry-run",
        "--json",
    )
    payload = json.loads(result.stdout)
    assert result.returncode == 0
    assert payload == {"athlete_ids": [], "dry_run": True, "status": "ok", "writes": 0}


def test_stale_recompute_real_pass_imports_and_runs_the_chain(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The non-dry-run path must import a name that exists and run the chain.

    The dry-run test above returns before the import, so it never exercised this
    path: a previous version imported ``run_stale_computations``, which never
    existed, and every real pass died with ImportError before touching an athlete.
    """
    from application.computation import orchestration
    from application.computation.runs import ComputationRunResult
    from infrastructure.auth.settings import settings

    maintain_database = load_script_module()
    athlete = "11111111-1111-1111-1111-111111111111"
    calls: list[tuple[str, str]] = []
    prior_url = settings.database_url
    target_url = "postgresql://unused@example.invalid/isolated"

    async def fake_chain(athlete_id: UUID, trigger: str) -> orchestration.RecomputeChainResult:
        assert settings.database_url == target_url
        calls.append((str(athlete_id), trigger))
        done = ComputationRunResult(uuid4(), "success", 1)
        return orchestration.RecomputeChainResult(
            activity_load=done,
            pmc=done,
            staleness=orchestration.StalenessChecks(physiology_stale=False),
        )

    async def fake_close_pool() -> None:
        pass

    monkeypatch.setattr("infrastructure.db.pool.close_pool", fake_close_pool)
    monkeypatch.setattr(orchestration, "recompute_after_activity_change", fake_chain)
    payload = anyio.run(maintain_database._run_stale_recompute, target_url, [athlete])

    assert settings.database_url == prior_url
    assert payload == {
        "dry_run": False,
        "results": [{"athlete_id": athlete, "physiology_stale": False}],
        "writes": 1,
    }
    assert calls == [(athlete, "maintenance")]


def test_missing_database_url_returns_structured_error() -> None:
    env = {k: v for k, v in os.environ.items() if k != "DATABASE_URL"}
    result = run_script("partitions", "--json", env=env)
    payload = json.loads(result.stdout)
    assert result.returncode == 2
    assert payload["error"] == "missing_database_url"


def test_pg_cron_cleanup_no_ops_when_extension_is_absent() -> None:
    result = run_script(
        "cleanup-pg-cron",
        "--database-url",
        "postgresql://unused@example.invalid/db",
        "--dry-run",
        "--json",
    )
    payload = json.loads(result.stdout)
    assert result.returncode == 0
    assert payload == {
        "dry_run": True,
        "extension_present": False,
        "jobs_removed": 0,
        "status": "ok",
    }
