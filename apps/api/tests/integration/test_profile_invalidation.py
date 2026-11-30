"""Profile and threshold edits share one transaction and one local-day clock."""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.athletes import profile_changes
from domain.derived_scopes import ALL_SCOPES, THRESHOLD_CHANGE_SCOPES
from domain.time import today_in_zone
from infrastructure.db.pool import get_pool
from infrastructure.repositories.athlete_profiles import AthleteProfileRepo
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo
from infrastructure.repositories.thresholds import ThresholdRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

NOW = datetime(2026, 10, 29, 18, tzinfo=UTC)
HISTORY_DAY = date(2026, 10, 20)
UTC_DAY = date(2026, 10, 29)
NEW_LOCAL_DAY = date(2026, 10, 30)


@pytest_asyncio.fixture(loop_scope="session")
async def athlete_id(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[UUID]:
    monkeypatch.setattr(profile_changes, "today_in_zone", lambda zone: today_in_zone(zone, NOW))
    owner = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) "
            "VALUES (%s, %s, 'hash', 'UTC')",
            (owner, f"profile-dirty-{owner}@example.test"),
        )
        await ThresholdRepo().upsert(owner, HISTORY_DAY, {"lthr": 160}, conn=conn)
    try:
        yield owner
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (owner,))


async def test_timezone_and_threshold_share_the_new_local_day(athlete_id: UUID) -> None:
    generation = await profile_changes.update_profile(
        athlete_id, {"timezone": "Asia/Shanghai"}, {"lthr": 165}
    )
    history = await ThresholdRepo().history(athlete_id)
    assert [(step.effective_from, step.lthr) for step in history] == [
        (HISTORY_DAY, 160),
        (NEW_LOCAL_DAY, 165),
    ]
    dirty = await DirtyRangeRepo().pending(athlete_id)
    assert {item.scope for item in dirty} == ALL_SCOPES
    assert all(item.day_from is None and item.day_to is None for item in dirty)
    job = await RecomputeJobRepo().get_status(athlete_id)
    assert job is not None
    assert job["generation"] == generation == 1


@pytest.mark.parametrize("backfill", [False, True])
async def test_threshold_range_covers_any_earlier_gaps(athlete_id: UUID, backfill: bool) -> None:
    values = {"threshold_pace": 294} if backfill else {"lthr": 165}
    await profile_changes.update_profile(athlete_id, {}, values)

    history = await ThresholdRepo().history(athlete_id)
    assert [step.effective_from for step in history] == [HISTORY_DAY, UTC_DAY]
    assert history[0].lthr == 160
    assert history[0].threshold_pace == (294 if backfill else None)
    dirty = await DirtyRangeRepo().pending(athlete_id)
    assert {item.scope for item in dirty} == THRESHOLD_CHANGE_SCOPES
    assert {item.day_from for item in dirty} == {None if backfill else UTC_DAY}
    assert all(item.day_to is None for item in dirty)


async def test_timezone_edit_widens_pending_threshold_invalidation(athlete_id: UUID) -> None:
    await profile_changes.update_profile(athlete_id, {}, {"lthr": 165})
    await profile_changes.update_profile(athlete_id, {"timezone": "Asia/Shanghai"}, {})

    dirty = await DirtyRangeRepo().pending(athlete_id)
    assert len(dirty) == len(ALL_SCOPES)
    assert {item.scope for item in dirty} == ALL_SCOPES
    assert all(item.day_from is None and item.day_to is None for item in dirty)
    job = await RecomputeJobRepo().get_status(athlete_id)
    assert job is not None and job["generation"] == 2


async def test_enqueue_failure_restores_profile_and_threshold_history(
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
        raise RuntimeError("enqueue failed")

    monkeypatch.setattr(RecomputeJobRepo, "enqueue", fail_after_enqueue)
    with pytest.raises(RuntimeError, match="enqueue failed"):
        await profile_changes.update_profile(
            athlete_id, {"timezone": "Asia/Shanghai"}, {"threshold_pace": 294}
        )

    profile = await AthleteProfileRepo().get(athlete_id)
    assert profile is not None and profile["timezone"] == "UTC"
    history = await ThresholdRepo().history(athlete_id)
    assert len(history) == 1 and history[0].threshold_pace is None
    assert await DirtyRangeRepo().pending(athlete_id) == []
    assert await RecomputeJobRepo().get_status(athlete_id) is None
