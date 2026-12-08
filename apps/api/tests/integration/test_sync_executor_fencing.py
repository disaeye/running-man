"""A swept job's executor stops at its checkpoint and never writes over its replacement."""

from datetime import date
from unittest.mock import MagicMock
from uuid import UUID

import psycopg
import pytest
from anyio.to_thread import run_sync as run_sync_in_worker_thread

from application.integrations import sync_job_lock, sync_job_support
from application.integrations import sync_job_phases as phases
from application.integrations import sync_jobs as execution
from application.integrations.sync_job_details import running_detail
from conftest import TEST_DSN
from infrastructure.integrations.intervals.sync import (
    ActivitySyncStats,
    IncrementalSyncResult,
    StreamSyncResult,
)
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.sync_jobs import SyncJobRepo
from tests.integration.test_sync_jobs import (
    CREDENTIALS,
    SOURCE,
    _Client,
    _connect_integration,
    _delete_athlete,
    _job,
    _new_athlete,
    _SyncPool,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _lock_is_free(athlete: UUID) -> bool:
    key = sync_job_lock.lock_key(athlete, SOURCE)
    with psycopg.connect(TEST_DSN) as holder, holder.cursor() as cur:
        cur.execute("SELECT pg_try_advisory_lock(hashtextextended(%s, 0))", (key,))
        row = cur.fetchone()
        acquired = bool(row and row[0])
        if acquired:
            cur.execute("SELECT pg_advisory_unlock(hashtextextended(%s, 0))", (key,))
    return acquired


async def test_swept_executor_stops_at_its_checkpoint_and_spares_the_replacement(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete = _new_athlete(db_conn)
    _connect_integration(db_conn, athlete, "running")
    old = await SyncJobRepo().create(athlete, SOURCE, "incremental", "manual", None, None, 0)
    old_id = UUID(str(old["id"]))
    monkeypatch.setattr(execution, "get_sync_pool", lambda: _SyncPool(db_conn))
    monkeypatch.setattr(execution, "IntervalsClient", _Client)
    monkeypatch.setattr(
        phases, "incremental_window", lambda _a, _c: (date(2026, 10, 1), date(2026, 10, 13))
    )
    repo = UserIntegrationRepo()
    created: list[UUID] = []

    async def slow_window(_athlete, _client, _conn, _oldest, _newest, _job_id, on_progress):
        # The phase runs long without progress: a sweep retires the job and the
        # scheduler queues a replacement that now owns the integration row.
        with db_conn.cursor() as cur:
            cur.execute(
                "UPDATE integration_sync_jobs SET heartbeat_at = now() - interval '10 minutes' "
                "WHERE id = %s",
                (old_id,),
            )
        db_conn.commit()
        swept = await SyncJobRepo().sweep_stale(athlete, SOURCE)
        assert [UUID(str(row["id"])) for row in swept] == [old_id]
        replacement = await SyncJobRepo().create(
            athlete, SOURCE, "incremental", "auto", None, None, 0
        )
        created.append(UUID(str(replacement["id"])))
        await repo.update_sync_status(
            athlete, SOURCE, "running", None, running_detail(0.0, created[0])
        )
        on_progress("act-1", 1)  # the old executor's next checkpoint
        return IncrementalSyncResult(
            activity_stats=ActivitySyncStats(upserted=1, total_processed=1),
            stream_result=StreamSyncResult(inserted=1),
        )

    monkeypatch.setattr(phases, "sync_incremental_window", slow_window)

    outcome = await execution.run_sync_job(old_id, athlete, SOURCE, CREDENTIALS)

    assert outcome.superseded is True
    replacement_id = created[0]
    old_row = _job(db_conn, old_id)
    assert old_row["status"] == "failed" and "长时间无进度" in str(old_row["error"])
    assert _job(db_conn, replacement_id)["status"] == "queued"
    integration = await repo.get(athlete, SOURCE)
    assert integration is not None and integration["last_sync_status"] == "running"
    detail = integration["last_sync_detail"]
    assert isinstance(detail, dict) and detail["job_id"] == str(replacement_id)
    assert _lock_is_free(athlete)
    _delete_athlete(db_conn, athlete)


async def test_job_retired_before_the_executor_starts_never_runs(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete = _new_athlete(db_conn)
    _connect_integration(db_conn, athlete, "running")
    job = await SyncJobRepo().create(athlete, SOURCE, "incremental", "manual", None, None, 0)
    job_id = UUID(str(job["id"]))
    with db_conn.cursor() as cur:
        cur.execute(
            "UPDATE integration_sync_jobs SET created_at = now() - interval '10 minutes' WHERE id = %s",
            (job_id,),
        )
    db_conn.commit()
    assert [UUID(str(row["id"])) for row in await SyncJobRepo().sweep_stale(athlete, SOURCE)] == [
        job_id
    ]
    ran: list[str] = []

    async def never(*_args: object, **_kwargs: object) -> None:
        ran.append("phases")

    monkeypatch.setattr(execution, "get_sync_pool", lambda: _SyncPool(db_conn))
    monkeypatch.setattr(execution, "run_phases", never)

    outcome = await execution.run_sync_job(job_id, athlete, SOURCE, CREDENTIALS)

    assert outcome.superseded is True and ran == []
    assert _job(db_conn, job_id)["status"] == "failed"
    integration = await UserIntegrationRepo().get(athlete, SOURCE)
    assert integration is not None and integration["last_sync_status"] == "cancelled"
    assert _lock_is_free(athlete)
    _delete_athlete(db_conn, athlete)


async def test_replacement_fails_cleanly_while_another_executor_holds_the_lock(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete = _new_athlete(db_conn)
    _connect_integration(db_conn, athlete, "running")
    job = await SyncJobRepo().create(athlete, SOURCE, "incremental", "manual", None, None, 0)
    job_id = UUID(str(job["id"]))
    monkeypatch.setattr(sync_job_lock, "LOCK_WAIT_SECONDS", 0.5)
    ran: list[str] = []

    async def never(*_args: object, **_kwargs: object) -> None:
        ran.append("phases")

    monkeypatch.setattr(execution, "run_phases", never)
    monkeypatch.setattr(execution, "get_sync_pool", lambda: _SyncPool(db_conn))
    key = sync_job_lock.lock_key(athlete, SOURCE)
    with psycopg.connect(TEST_DSN) as holder, holder.cursor() as cur:
        cur.execute("SELECT pg_advisory_lock(hashtextextended(%s, 0))", (key,))
        holder.commit()
        try:
            outcome = await run_sync_in_worker_thread(execution.execute_job, job_id, CREDENTIALS)
        finally:
            cur.execute("SELECT pg_advisory_unlock(hashtextextended(%s, 0))", (key,))
            holder.commit()
    assert outcome.status == "failed" and outcome.error == sync_job_lock.BUSY_MESSAGE
    assert ran == []
    row = _job(db_conn, job_id)
    assert row["status"] == "failed" and row["error"] == sync_job_lock.BUSY_MESSAGE
    _delete_athlete(db_conn, athlete)


async def test_weather_phase_reports_heartbeats_while_it_runs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    rows = [{"activity_id": f"a{i}"} for i in range(45)]

    class _Result:
        error = None
        written = False
        activity_id = "a"

    monkeypatch.setattr(sync_job_support, "activities_without_weather", lambda _c, _a: rows)
    monkeypatch.setattr(sync_job_support, "fetch_for_activity", lambda *_args: _Result())
    checkpoints: list[str] = []
    monkeypatch.setattr(
        sync_job_support, "progress", lambda _c, _j, value, **_kw: checkpoints.append(value.phase)
    )
    conn = MagicMock()

    await sync_job_support.run_weather_phase(
        conn, {"id": "00000000-0000-0000-0000-000000000001", "athlete_id": "a"}, []
    )

    assert checkpoints == ["weather", "weather", "weather"]
    conn.commit.assert_called_once()
