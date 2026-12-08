"""The startup sweep must not kill a sync another container is running.

Sync jobs are shared: the ``api`` process runs manual triggers and the
``jobs`` container runs the scheduled syncs. ``retire_abandoned_jobs`` runs in
the ``api`` lifespan on every start, so what it sweeps has to be "left behind",
not "currently active". Split from ``test_sync_jobs.py`` to stay under the LOC
cap; the helpers are imported from there.
"""

from __future__ import annotations

from uuid import UUID

import psycopg
import pytest

from infrastructure.repositories.sync_jobs import SyncJobRepo
from tests.integration.test_sync_jobs import (
    SOURCE,
    _connect_integration,
    _delete_athlete,
    _job,
    _new_athlete,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_startup_sweep_spares_a_running_job_with_a_fresh_heartbeat(
    db_conn: psycopg.Connection,
) -> None:
    """A running job with a fresh heartbeat is alive and belongs to someone else.

    The old sweep used a literal ``TRUE`` condition and failed every active job,
    so each ``api`` restart killed whatever the ``jobs`` container was syncing.
    An actually abandoned queued job is old; a freshly queued job may belong
    to another live process.
    """
    runner = _new_athlete(db_conn)
    queued = _new_athlete(db_conn)
    repo = SyncJobRepo()
    live = await repo.create(runner, SOURCE, "incremental", "auto", None, None, 0)
    pending = await repo.create(queued, SOURCE, "incremental", "manual", None, None, 0)
    _connect_integration(db_conn, runner, "running")
    with db_conn.cursor() as cur:
        cur.execute(
            "UPDATE integration_sync_jobs SET status = 'running', heartbeat_at = now() "
            "WHERE id = %s",
            (live["id"],),
        )
        cur.execute(
            "UPDATE integration_sync_jobs SET created_at = now() - interval '10 minutes' "
            "WHERE id = %s",
            (pending["id"],),
        )
    db_conn.commit()

    swept = await repo.sweep_abandoned()

    swept_ids = {UUID(str(row["id"])) for row in swept}
    assert UUID(str(pending["id"])) in swept_ids
    assert UUID(str(live["id"])) not in swept_ids
    assert _job(db_conn, UUID(str(live["id"])))["status"] == "running"
    assert _job(db_conn, UUID(str(pending["id"])))["status"] == "failed"
    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT last_sync_status FROM user_integrations WHERE athlete_id = %s AND source = %s",
            (runner, SOURCE),
        )
        status_row = cur.fetchone()
    assert status_row is not None and status_row[0] == "running"
    _delete_athlete(db_conn, runner)
    _delete_athlete(db_conn, queued)
