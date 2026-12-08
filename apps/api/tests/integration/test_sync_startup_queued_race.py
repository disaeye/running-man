"""An API startup must not fail a freshly queued job of another executor."""

from uuid import UUID

import psycopg
import pytest

from infrastructure.repositories.sync_jobs import SyncJobRepo
from tests.integration.test_sync_jobs import SOURCE, _delete_athlete, _job, _new_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_fresh_queued_job_survives_startup(db_conn: psycopg.Connection) -> None:
    athlete = _new_athlete(db_conn)
    try:
        job = await SyncJobRepo().create(athlete, SOURCE, "incremental", "auto", None, None, 0)
        swept = await SyncJobRepo().sweep_abandoned()
        assert UUID(str(job["id"])) not in {UUID(str(row["id"])) for row in swept}
        assert _job(db_conn, UUID(str(job["id"])))["status"] == "queued"
    finally:
        _delete_athlete(db_conn, athlete)
