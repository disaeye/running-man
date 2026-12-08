"""Dirty ranges are cleared only when the run that saw them is still current.

The ledger and the queue are written in the same transaction, so a completion
must consume exactly the ranges the claimed run observed: no more (a newer
write's ranges survive) and no less (nothing is left behind on success).
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from datetime import date
from uuid import UUID, uuid4

import psycopg
import pytest
import pytest_asyncio

from application.computation.invalidation import record_invalidation
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.db.pool import get_pool
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest_asyncio.fixture(loop_scope="session")
async def athlete_id() -> AsyncIterator[UUID]:
    owner = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (owner, f"dirty-consume-{owner}@example.test"),
        )
    try:
        yield owner
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (owner,))


def _shapes(ranges: Sequence[object]) -> list[tuple[object, object, object]]:
    return sorted(
        (getattr(r, "scope"), getattr(r, "day_from"), getattr(r, "day_to")) for r in ranges
    )


async def test_completion_clears_exactly_the_ranges_the_run_saw(athlete_id: UUID) -> None:
    jobs, dirty = RecomputeJobRepo(), DirtyRangeRepo()
    async with get_pool().connection() as conn:
        await dirty.mark(conn, athlete_id, {"classification"}, date(2026, 3, 1), date(2026, 3, 5))
        await dirty.mark(conn, athlete_id, {"activity_load"})
        await jobs.enqueue(athlete_id, "test:consume", conn)
        await conn.commit()
    before = _shapes(await dirty.pending(athlete_id))

    job = await jobs.claim_next(athlete_id)
    assert job is not None and job.dirty_watermark > 0
    assert job.dirty_from is None  # open-ended activity-load range forces a full calculation
    await jobs.complete(job)

    assert await dirty.pending(athlete_id) == []
    status = await jobs.get_status(athlete_id)
    assert status is not None and status["status"] == "succeeded"
    assert len(before) == 2


async def test_a_write_during_the_run_keeps_its_ranges_and_requeues(athlete_id: UUID) -> None:
    """The generation fence: a newer write bumps the generation, so nothing is cleared."""
    jobs, dirty = RecomputeJobRepo(), DirtyRangeRepo()
    async with get_pool().connection() as conn:
        await dirty.mark(conn, athlete_id, {"classification"}, date(2026, 3, 1), date(2026, 3, 5))
        await jobs.enqueue(athlete_id, "test:before", conn)
        await conn.commit()
    job = await jobs.claim_next(athlete_id)
    assert job is not None

    # A second change lands while the first run is still in flight.
    async with get_pool().connection() as conn:
        await dirty.mark(conn, athlete_id, {"activity_load"}, date(2026, 4, 1), date(2026, 4, 2))
        await jobs.enqueue(athlete_id, "test:during", conn)
        await conn.commit()
    await jobs.complete(job)

    # Neither range is cleared: the run was superseded, and the job is pending again.
    assert _shapes(await dirty.pending(athlete_id)) == [
        ("activity_load", date(2026, 4, 1), date(2026, 4, 2)),
        ("classification", date(2026, 3, 1), date(2026, 3, 5)),
    ]
    status = await jobs.get_status(athlete_id)
    assert status is not None and status["status"] == "pending"
    assert status["generation"] == 2

    # The next run sees both ranges and clears them together.
    second = await jobs.claim_next(athlete_id)
    assert second is not None and second.generation == 2
    assert second.dirty_from == date(2026, 3, 1)
    await jobs.complete(second)
    assert await dirty.pending(athlete_id) == []


async def test_deduped_range_still_fences_completion(athlete_id: UUID) -> None:
    jobs, dirty = RecomputeJobRepo(), DirtyRangeRepo()
    start, end = date(2026, 3, 1), date(2026, 3, 5)
    async with get_pool().connection() as conn:
        await record_invalidation(
            conn, athlete_id, {"classification"}, "first", day_from=start, day_to=end
        )
    first = await jobs.claim_next(athlete_id)
    assert first is not None and first.dirty_from is None  # no activity-load scope

    async with get_pool().connection() as writer:
        changed = await record_invalidation(
            writer,
            athlete_id,
            {"classification"},
            "same range",
            day_from=start,
            day_to=end,
        )
        assert changed == first.generation + 1
        async with get_pool().connection() as observer:
            with pytest.raises(psycopg.errors.LockNotAvailable):
                async with observer.transaction():
                    await observer.execute(
                        "SELECT 1 FROM activity_recompute_jobs WHERE athlete_id = %s FOR UPDATE NOWAIT",
                        (athlete_id,),
                    )
    await jobs.complete(first)

    assert _shapes(await dirty.pending(athlete_id)) == [("classification", start, end)]
    second = await jobs.claim_next(athlete_id)
    assert second is not None and second.dirty_watermark == first.dirty_watermark
    await jobs.complete(second)
    assert await dirty.pending(athlete_id) == []


async def test_failed_run_leaves_ranges_for_the_retry(athlete_id: UUID) -> None:
    jobs, dirty = RecomputeJobRepo(), DirtyRangeRepo()
    async with get_pool().connection() as conn:
        await dirty.mark(conn, athlete_id, ACTIVITY_CHANGE_SCOPES)
        await jobs.enqueue(athlete_id, "test:fail", conn)
        await conn.commit()
    job = await jobs.claim_next(athlete_id)
    assert job is not None
    await jobs.fail(job, RuntimeError("simulated"))

    assert {r.scope for r in await dirty.pending(athlete_id)} == set(ACTIVITY_CHANGE_SCOPES)
    status = await jobs.get_status(athlete_id)
    assert status is not None and status["status"] == "failed"

    async with get_pool().connection() as conn:
        await conn.execute(
            "UPDATE activity_recompute_jobs SET available_at = now() WHERE athlete_id = %s",
            (athlete_id,),
        )
    retry = await jobs.claim_next(athlete_id)
    assert retry is not None and retry.claimed_token != job.claimed_token
    await jobs.complete(retry)
    assert await dirty.pending(athlete_id) == []


async def test_stale_worker_cannot_clear_a_reclaimed_job(athlete_id: UUID) -> None:
    """After a lease expires and another worker claims, the old token is fenced out."""
    jobs, dirty = RecomputeJobRepo(), DirtyRangeRepo()
    async with get_pool().connection() as conn:
        await dirty.mark(conn, athlete_id, {"classification"})
        await jobs.enqueue(athlete_id, "test:lease", conn)
        await conn.commit()
    first = await jobs.claim_next(athlete_id)
    assert first is not None
    async with get_pool().connection() as conn:
        await conn.execute(
            "UPDATE activity_recompute_jobs SET claimed_at = now() - interval '5 minutes' "
            "WHERE athlete_id = %s",
            (athlete_id,),
        )
    second = await jobs.claim_next(athlete_id)
    assert second is not None and second.claimed_token != first.claimed_token

    # The stale worker finishing late must neither clear ranges nor finish the job.
    await jobs.complete(first)
    assert {r.scope for r in await dirty.pending(athlete_id)} == {"classification"}
    status = await jobs.get_status(athlete_id)
    assert status is not None and status["status"] == "running"

    await jobs.complete(second)
    assert await dirty.pending(athlete_id) == []


async def test_completion_does_not_touch_another_athlete(athlete_id: UUID) -> None:
    jobs, dirty = RecomputeJobRepo(), DirtyRangeRepo()
    other = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (other, f"dirty-other-{other}@example.test"),
        )
        await dirty.mark(conn, athlete_id, {"classification"})
        await dirty.mark(conn, other, {"classification"}, date(2026, 2, 1), date(2026, 2, 2))
        await jobs.enqueue(athlete_id, "test:scoped", conn)
        await conn.commit()
    try:
        job = await jobs.claim_next(athlete_id)
        assert job is not None
        await jobs.complete(job)
        assert await dirty.pending(athlete_id) == []
        assert _shapes(await dirty.pending(other)) == [
            ("classification", date(2026, 2, 1), date(2026, 2, 2))
        ]
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (other,))
