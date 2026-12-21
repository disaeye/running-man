"""Unit tests for in-process cloud_jobs runner and internal tick endpoints."""

from __future__ import annotations

import asyncio

import pytest

from application.cloud_jobs import TickMode
from presentation.api.internal_cloud import CloudJobRunner


@pytest.mark.no_db
async def test_cloud_job_runner_dedupes_concurrent_starts() -> None:
    gate = asyncio.Event()
    calls: list[TickMode] = []

    async def fake_executor(mode: TickMode) -> dict[str, object]:
        calls.append(mode)
        await gate.wait()
        return {"mode": mode, "status": "ok", "events": 2}

    runner = CloudJobRunner(executor=fake_executor)
    assert await runner.start("sync") is True
    assert runner.running is True
    assert await runner.start("daily") is False

    gate.set()
    await asyncio.sleep(0)
    await asyncio.sleep(0)

    snapshot = runner.result()
    assert calls == ["sync"]
    assert snapshot["running"] is False
    assert snapshot["mode"] == "sync"
    assert snapshot["result"] == {"mode": "sync", "status": "ok", "events": 2}
    assert isinstance(snapshot["finished_at"], str)


@pytest.mark.no_db
async def test_cloud_job_runner_captures_executor_errors() -> None:
    async def failing_executor(_mode: TickMode) -> dict[str, object]:
        raise RuntimeError("neon wake timeout")

    runner = CloudJobRunner(executor=failing_executor)
    assert await runner.start("daily") is True
    await asyncio.sleep(0)
    await asyncio.sleep(0)

    snapshot = runner.result()
    assert snapshot["running"] is False
    assert snapshot["mode"] == "daily"
    result = snapshot["result"]
    assert isinstance(result, dict)
    assert result["status"] == "error"
    assert "neon wake timeout" in str(result["error"])
    assert isinstance(snapshot["finished_at"], str)
