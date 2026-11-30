"""Real sync checkpoints must preserve recompute requests after interruption."""

from contextlib import nullcontext
from datetime import date
from functools import partial
from unittest.mock import MagicMock
from uuid import UUID, uuid4

import psycopg
import pytest
from anyio.to_thread import run_sync

from application.computation.invalidation import record_invalidation_sync
from application.integrations import sync_job_support, sync_jobs
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES, DerivedScope
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo
from infrastructure.repositories.sync_jobs import SyncJobRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest.mark.parametrize("cancel", [False, True])
async def test_interrupted_backfill_keeps_first_window_and_its_queue_request(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch, cancel: bool
) -> None:
    owner = uuid4()
    db_conn.execute(
        "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
        (owner, f"sync-dirty-{owner}@example.test"),
    )
    db_conn.commit()
    jobs = SyncJobRepo()
    first_id = f"sync-first-{owner}"
    second_id = f"sync-second-{owner}"
    try:
        job = await jobs.create(
            owner, "intervals_icu", "backfill", "manual", date(2026, 1, 1), date(2026, 2, 1), 0
        )
        job_id = UUID(str(job["id"]))

        async def get_activities(
            athlete_id: str, oldest: str, newest: str
        ) -> list[dict[str, object]]:
            if cancel:
                # Deliver a cancellation while the first window is in flight.
                db_conn.execute(
                    "UPDATE integration_sync_jobs SET cancel_requested = true WHERE id = %s",
                    (job_id,),
                )
            return [{
                "id": first_id if oldest == "2026-01-01" else second_id,
                "start_date": f"{oldest}T12:00:00Z",
                "type": "Run",
                "moving_time": 1200,
                "distance": 3000,
            }]

        client = MagicMock()
        client.get_activities = get_activities
        client.__aenter__.return_value = client
        monkeypatch.setattr(sync_jobs, "IntervalsClient", lambda **_: client)
        pool = MagicMock()
        pool.connection.side_effect = lambda: nullcontext(db_conn)
        monkeypatch.setattr(sync_jobs, "get_sync_pool", lambda: pool)

        if not cancel:
            calls = 0

            def fail_second_checkpoint(
                conn: psycopg.Connection,
                athlete_id: UUID,
                scopes: frozenset[DerivedScope],
                trigger: str,
            ) -> int:
                nonlocal calls
                calls += 1
                generation = record_invalidation_sync(conn, athlete_id, scopes, trigger)
                if calls == 2:
                    raise RuntimeError("second checkpoint failed")
                return generation

            monkeypatch.setattr(sync_job_support, "record_invalidation_sync", fail_second_checkpoint)

        outcome = await run_sync(
            partial(sync_jobs.execute_job, job_id, {"api_key": "k", "athlete_id": "i1"})
        )
        assert outcome.status == ("cancelled" if cancel else "failed")
        if not cancel:
            assert outcome.error == "RuntimeError: second checkpoint failed"
        saved_job = await jobs.get(owner, job_id)
        assert saved_job is not None and saved_job["windows_done"] == 1
        raw = db_conn.execute(
            "SELECT external_id FROM activity_summary WHERE athlete_id = %s", (owner,)
        ).fetchall()
        assert raw == [(f"app:{first_id}",)]
        dirty = await DirtyRangeRepo().pending(owner)
        assert {item.scope for item in dirty} == ACTIVITY_CHANGE_SCOPES
        recompute = await RecomputeJobRepo().get_status(owner)
        assert recompute is not None and recompute["generation"] == 1
    finally:
        db_conn.rollback()
        db_conn.execute("DELETE FROM athletes WHERE id = %s", (owner,))
        db_conn.commit()
