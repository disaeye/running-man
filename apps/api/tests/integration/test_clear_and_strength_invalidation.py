"""Source clearing and legacy workout writes share the recompute transaction."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.activities.bulk_delete import clear_activities
from application.strength.session_changes import create_strength_workout, delete_strength_workout
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_pool
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo
from infrastructure.repositories.strength import StrengthRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest_asyncio.fixture(loop_scope="session")
async def owner() -> AsyncIterator[UUID]:
    athlete_id = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (athlete_id, f"transaction-{athlete_id}@example.test"),
        )
    try:
        yield athlete_id
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))


def _fail_enqueue(monkeypatch: pytest.MonkeyPatch) -> None:
    enqueue = RecomputeJobRepo.enqueue

    async def fail_after_write(
        self: RecomputeJobRepo,
        athlete_id: UUID,
        trigger: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> int:
        await enqueue(self, athlete_id, trigger, conn)
        raise RuntimeError("enqueue interrupted")

    monkeypatch.setattr(RecomputeJobRepo, "enqueue", fail_after_write)


async def _state(owner: UUID) -> dict[str, object]:
    async with get_pool().connection() as conn:
        row = await (await conn.execute(
            """SELECT
              (SELECT array_agg(source ORDER BY source) FROM activity_summary
               WHERE athlete_id = %(id)s) AS sources,
              (SELECT count(*) FROM activity_streams WHERE athlete_id = %(id)s) AS streams,
              (SELECT count(*) FROM activity_laps WHERE athlete_id = %(id)s) AS laps,
              (SELECT count(*) FROM health_wellness WHERE athlete_id = %(id)s) AS wellness,
              (SELECT count(*) FROM source_records WHERE athlete_id = %(id)s) AS rejections,
              (SELECT last_sync_status FROM user_integrations WHERE athlete_id = %(id)s
               AND source = 'intervals_icu') AS sync_status""",
            {"id": owner},
        )).fetchone()
    assert row is not None
    return dict(row)


async def test_clear_source_rolls_back_all_writes_then_preserves_other_source(
    owner: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    now = datetime.now(UTC)
    activity_id = f"intervals-{owner}"
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, source) "
            "VALUES (%s, %s, %s, 'run', 'intervals_icu'), (%s, %s, %s, 'run', 'fit')",
            (owner, activity_id, now, owner, f"fit-{owner}", now),
        )
        await conn.execute(
            "INSERT INTO activity_streams (athlete_id, activity_id, sample_time, metric_type, value) "
            "VALUES (%s, %s, %s, 'heart_rate', 150)",
            (owner, activity_id, now),
        )
        await conn.execute(
            "INSERT INTO activity_laps (athlete_id, activity_id, start_time, lap_index) "
            "VALUES (%s, %s, %s, 0)",
            (owner, activity_id, now),
        )
        await conn.execute(
            "INSERT INTO health_wellness (athlete_id, day, weight, weight_manual, soreness) "
            "VALUES (%s, %s, 70, 71, 2)",
            (owner, now.date()),
        )
        await conn.execute(
            "INSERT INTO user_integrations (athlete_id, source, last_sync_status) "
            "VALUES (%s, 'intervals_icu', 'success')",
            (owner,),
        )
        await conn.execute(
            "INSERT INTO source_records (athlete_id, source, entity_type, source_record_id, "
            "raw_payload, payload_hash, status) VALUES "
            "(%s, 'intervals_icu', 'activity', 'reject', '{}', 'hash', 'rejected')",
            (owner,),
        )
    before = await _state(owner)
    repo, integrations = ActivityRepo(), UserIntegrationRepo()
    with monkeypatch.context() as failure:
        _fail_enqueue(failure)
        with pytest.raises(RuntimeError, match="enqueue interrupted"):
            await clear_activities(owner, repo, integrations, "intervals_icu")
    assert await _state(owner) == before
    assert await DirtyRangeRepo().pending(owner) == []
    assert await RecomputeJobRepo().get_status(owner) is None

    assert await clear_activities(owner, repo, integrations, "intervals_icu") == 1
    assert await _state(owner) == {
        "sources": ["fit"], "streams": 0, "laps": 0,
        # The athlete's own weight keeps the day; the provider's readings do not.
        "wellness": 1, "rejections": 0, "sync_status": None,
    }
    async with get_pool().connection() as conn:
        row = await (await conn.execute(
            "SELECT weight, weight_manual, soreness, soreness_manual FROM health_wellness "
            "WHERE athlete_id = %s", (owner,),
        )).fetchone()
    assert row is not None and dict(row) == {
        "weight": None, "weight_manual": 71, "soreness": None, "soreness_manual": None,
    }
    assert {item.scope for item in await DirtyRangeRepo().pending(owner)} == ACTIVITY_CHANGE_SCOPES


async def test_legacy_strength_create_and_delete_roll_back_on_enqueue_error(
    owner: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert (await _state(owner))["sources"] is None
    repo = StrengthRepo()
    day = datetime.now(UTC).date()
    with monkeypatch.context() as failure:
        _fail_enqueue(failure)
        with pytest.raises(RuntimeError, match="enqueue interrupted"):
            await create_strength_workout(owner, repo, day, "Test")
    assert (await _state(owner))["sources"] is None
    assert await DirtyRangeRepo().pending(owner) == []

    activity_id = await create_strength_workout(owner, repo, day, "Test")
    with monkeypatch.context() as failure:
        _fail_enqueue(failure)
        with pytest.raises(RuntimeError, match="enqueue interrupted"):
            await delete_strength_workout(owner, repo, activity_id)
    assert (await _state(owner))["sources"] == ["manual"]
    job = await RecomputeJobRepo().get_status(owner)
    assert job is not None and job["generation"] == 1
    assert await delete_strength_workout(owner, repo, activity_id)
    assert (await _state(owner))["sources"] is None
    job = await RecomputeJobRepo().get_status(owner)
    assert job is not None and job["generation"] == 2
