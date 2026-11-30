"""RPE, linked calendar, dirty range and queue must commit as one write."""

from collections.abc import AsyncIterator
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.activities.changes import set_reported_rpe
from infrastructure.db.pool import get_pool
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

TARGET = "rpe-target"
OTHER = "rpe-other"


@pytest_asyncio.fixture(loop_scope="session")
async def athlete_id() -> AsyncIterator[UUID]:
    athlete = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (athlete, f"rpe-{athlete}@example.test"),
        )
        for activity in (TARGET, OTHER):
            await conn.execute(
                "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, rpe) "
                "VALUES (%s, %s, now(), 'run', 4)",
                (athlete, activity),
            )
            await conn.execute(
                "INSERT INTO training_calendar (athlete_id, event_id, start_time, category, "
                "status, done, linked_activity_id, completed_rpe) "
                "VALUES (%s, %s, now(), 'workout', 'completed', true, %s, 4)",
                (athlete, f"event-{activity}-{athlete}", activity),
            )
    try:
        yield athlete
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (athlete,))


async def _ratings(athlete_id: UUID) -> dict[str, tuple[object, object]]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "SELECT a.activity_id, a.rpe, c.completed_rpe FROM activity_summary a "
            "JOIN training_calendar c ON c.athlete_id = a.athlete_id "
            " AND c.linked_activity_id = a.activity_id WHERE a.athlete_id = %s",
            (athlete_id,),
        )
        return {row["activity_id"]: (row["rpe"], row["completed_rpe"]) for row in await cur.fetchall()}


@pytest.mark.parametrize("new_rpe", [7, None])
async def test_rpe_commits_linked_rating_and_invalidation(
    athlete_id: UUID, new_rpe: int | None
) -> None:
    result = await set_reported_rpe(athlete_id, TARGET, new_rpe)

    assert await _ratings(athlete_id) == {TARGET: (new_rpe, new_rpe), OTHER: (4, 4)}
    dirty = await DirtyRangeRepo().pending(athlete_id)
    assert [item.scope for item in dirty] == ["classification"]
    job = await RecomputeJobRepo().get_status(athlete_id)
    assert job is not None
    assert job["status"] == "pending"
    assert job["trigger"] == "activity:rpe"
    assert job["generation"] == result.generation == 1


async def test_rpe_rolls_back_all_writes_when_enqueue_fails(
    athlete_id: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    enqueue = RecomputeJobRepo.enqueue

    async def fail_after_enqueue(
        self: RecomputeJobRepo,
        owner: UUID,
        trigger: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> int:
        await enqueue(self, owner, trigger, conn)
        raise RuntimeError("recompute request failed")

    monkeypatch.setattr(RecomputeJobRepo, "enqueue", fail_after_enqueue)
    with pytest.raises(RuntimeError, match="recompute request failed"):
        await set_reported_rpe(athlete_id, TARGET, 7)

    assert await _ratings(athlete_id) == {TARGET: (4, 4), OTHER: (4, 4)}
    assert await DirtyRangeRepo().pending(athlete_id) == []
    assert await RecomputeJobRepo().get_status(athlete_id) is None
