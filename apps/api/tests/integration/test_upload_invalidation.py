"""An upload's summary, streams, laps and recompute request commit together."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.activities.upload import record_upload
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_pool
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest_asyncio.fixture(loop_scope="session")
async def athlete_id() -> AsyncIterator[UUID]:
    owner = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (owner, f"upload-dirty-{owner}@example.test"),
        )
    try:
        yield owner
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (owner,))


@pytest.mark.parametrize("enqueue_fails", [False, True])
async def test_upload_commit_and_rollback(
    athlete_id: UUID, enqueue_fails: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    start = datetime.now(UTC)
    activity_id = f"upload-{athlete_id}"
    summary: dict[str, object] = {
        "activity_id": activity_id,
        "start_time": start,
        "source": "fit",
        "sport": "run",
        "distance_m": 3000,
        "duration_s": 900,
    }
    stream = {"sample_time": start, "metric_type": "heart_rate", "value": 150.0}
    lap = {"start_time": start, "distance_m": 3000, "duration_s": 900}
    repo = ActivityRepo()

    if enqueue_fails:
        enqueue = RecomputeJobRepo.enqueue

        async def fail_after_enqueue(
            self: RecomputeJobRepo,
            owner: UUID,
            trigger: str,
            conn: AsyncConnection[DictRow] | None = None,
        ) -> int:
            await enqueue(self, owner, trigger, conn)
            raise RuntimeError("upload enqueue failed")

        monkeypatch.setattr(RecomputeJobRepo, "enqueue", fail_after_enqueue)
        with pytest.raises(RuntimeError, match="upload enqueue failed"):
            await record_upload(athlete_id, repo, summary, [stream], [lap])
    else:
        result = await record_upload(athlete_id, repo, summary, [stream], [lap])
        assert result.generation == 1

    assert bool(await repo.get_by_id(athlete_id, activity_id)) is not enqueue_fails
    assert len(await repo.get_streams(athlete_id, activity_id, start)) == int(not enqueue_fails)
    assert len(await repo.get_laps(athlete_id, activity_id)) == int(not enqueue_fails)
    dirty = await DirtyRangeRepo().pending(athlete_id)
    assert {item.scope for item in dirty} == (set() if enqueue_fails else ACTIVITY_CHANGE_SCOPES)
    job = await RecomputeJobRepo().get_status(athlete_id)
    if enqueue_fails:
        assert job is None
    else:
        assert job is not None and job["generation"] == 1
