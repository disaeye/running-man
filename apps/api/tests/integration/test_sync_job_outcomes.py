# pyright: reportPrivateImportUsage=false, reportArgumentType=false

"""A sync job ends as success, partial, failed or cancelled, and belongs to one connection."""

from __future__ import annotations

from datetime import date
from uuid import UUID, uuid4

import psycopg
import pytest
from anyio.to_thread import run_sync as run_sync_in_worker_thread

from application.integrations import sync_job_phases as phases
from application.integrations import sync_jobs as execution
from infrastructure.integrations.intervals.sync import (
    ActivitySyncStats,
    IncrementalSyncResult,
    StreamSyncError,
    StreamSyncResult,
)
from infrastructure.repositories.sync_jobs import SyncJobRepo, connection_replaced
from tests.integration.test_sync_jobs import (
    SOURCE,
    _Client,
    _connect_integration,
    _delete_athlete,
    _job,
    _new_athlete,
    _SyncPool,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

CREDENTIALS = {"api_key": "k", "athlete_id": "i1"}


async def _no_wellness(*_args: object) -> int:
    return 0


def _patch_execution(monkeypatch: pytest.MonkeyPatch, conn: psycopg.Connection) -> None:
    monkeypatch.setattr(execution, "get_sync_pool", lambda: _SyncPool(conn))
    monkeypatch.setattr(execution, "IntervalsClient", _Client)
    monkeypatch.setattr(phases, "sync_wellness", _no_wellness)
    monkeypatch.setattr(
        phases, "incremental_window", lambda _athlete, _conn: (date(2026, 10, 1), date(2026, 10, 2))
    )


async def test_item_failures_end_the_job_as_partial(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete_id = _new_athlete(db_conn)
    job = await SyncJobRepo().create(athlete_id, SOURCE, "incremental", "manual", None, None, 0)
    job_id = UUID(str(job["id"]))
    # Without an integration row there is no generation, so the job is never replaced.
    assert job["connection_generation"] is None
    _patch_execution(monkeypatch, db_conn)

    async def _window_with_a_stream_failure(*_args: object) -> IncrementalSyncResult:
        return IncrementalSyncResult(
            activity_stats=ActivitySyncStats(upserted=1, total_processed=2),
            stream_result=StreamSyncResult(errors=(StreamSyncError("i1", "fit download failed"),)),
        )

    monkeypatch.setattr(phases, "sync_incremental_window", _window_with_a_stream_failure)

    outcome = await run_sync_in_worker_thread(execution.execute_job, job_id, CREDENTIALS)

    assert (outcome.status, outcome.superseded) == ("partial", False)
    row = _job(db_conn, job_id)
    assert row["status"] == "partial"
    assert row["errors_count"] == 1
    assert "fit download failed" in str(row["errors"])
    # The failure carries its phase, so a retry can target it alone.
    assert row["errors"] == [{"activity_id": "i1", "message": "fit download failed", "kind": "streams"}]
    _delete_athlete(db_conn, athlete_id)


async def test_a_replaced_connection_stops_the_old_job_at_its_next_boundary(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete_id = _new_athlete(db_conn)
    _connect_integration(db_conn, athlete_id, "success")
    repo = SyncJobRepo()
    old = await repo.create(athlete_id, SOURCE, "incremental", "manual", None, None, 0)
    old_id = UUID(str(old["id"]))
    assert old["connection_generation"] == 0
    assert connection_replaced(db_conn, old_id) is False

    # The athlete connects again while the old job is still active.
    with db_conn.cursor() as cur:
        cur.execute(
            "UPDATE user_integrations SET connection_generation = connection_generation + 1, "
            "last_sync_status = 'running' WHERE athlete_id = %s AND source = %s",
            (athlete_id, SOURCE),
        )
    db_conn.commit()
    assert connection_replaced(db_conn, old_id) is True

    _patch_execution(monkeypatch, db_conn)
    called: list[str] = []

    async def _window(*_args: object) -> IncrementalSyncResult:
        called.append("window")
        return IncrementalSyncResult(activity_stats=ActivitySyncStats(upserted=1, total_processed=1))

    monkeypatch.setattr(phases, "sync_incremental_window", _window)

    outcome = await execution.run_sync_job(old_id, athlete_id, SOURCE, CREDENTIALS)

    assert (outcome.status, outcome.superseded) == ("cancelled", True)
    assert "连接已更换" in str(outcome.error)
    row = _job(db_conn, old_id)
    assert row["status"] == "cancelled" and "连接已更换" in str(row["error"])
    # The first boundary after the change stops it: no window runs, no phase follows.
    assert called == []
    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT last_sync_status FROM user_integrations WHERE athlete_id = %s "
            "AND source = %s",
            (athlete_id, SOURCE),
        )
        # Not left as "running": the scheduler would skip this athlete for good.
        assert cur.fetchone() == ("cancelled",)
    assert (row["activities_upserted"], row["wellness_days"]) == (0, 0)

    # Once the old job is retired, the new connection's job carries the new generation.
    new = await repo.create(athlete_id, SOURCE, "incremental", "manual", None, None, 0)
    assert new["connection_generation"] == 1
    assert connection_replaced(db_conn, UUID(str(new["id"]))) is False
    _delete_athlete(db_conn, athlete_id)


async def test_run_sync_job_does_not_write_a_replaced_connections_status(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []
    cleared: list[object] = []

    class _Integrations:
        async def clear_running(
            self, athlete_id: object, source: object, job_id: object, reason: str | None
        ) -> None:
            cleared.append(job_id)

        async def update_sync_status(
            self,
            athlete_id: object,
            source: object,
            status: str,
            error: str | None,
            detail: dict[str, object] | None = None,
        ) -> None:
            calls.append(status)

    async def _superseded(*_args: object) -> execution.JobOutcome:
        return execution.JobOutcome(
            status="cancelled", error="连接已更换，旧连接的任务终止", detail={}, superseded=True
        )

    monkeypatch.setattr(execution, "UserIntegrationRepo", _Integrations)
    monkeypatch.setattr(execution, "run_sync_in_worker_thread", _superseded)

    job_id = uuid4()
    outcome = await execution.run_sync_job(job_id, uuid4(), SOURCE, CREDENTIALS)

    assert outcome.superseded is True
    # No terminal state is mirrored; the marker this job set is cleared by its id.
    assert calls == ["running"]
    assert cleared == [job_id]


async def test_partial_is_a_stored_status_on_both_tables(db_conn: psycopg.Connection) -> None:
    athlete_id = _new_athlete(db_conn)
    _connect_integration(db_conn, athlete_id, "success")
    job = await SyncJobRepo().create(athlete_id, SOURCE, "incremental", "manual", None, None, 0)
    with db_conn.cursor() as cur:
        cur.execute(
            "UPDATE user_integrations SET last_sync_status = 'partial' WHERE athlete_id = %s",
            (athlete_id,),
        )
        cur.execute(
            "UPDATE integration_sync_jobs SET status = 'partial' WHERE id = %s", (job["id"],)
        )
        cur.execute(
            "SELECT (SELECT last_sync_status FROM user_integrations WHERE athlete_id = %s), "
            "(SELECT status FROM integration_sync_jobs WHERE id = %s)",
            (athlete_id, job["id"]),
        )
        assert cur.fetchone() == ("partial", "partial")
    db_conn.commit()
    _delete_athlete(db_conn, athlete_id)
