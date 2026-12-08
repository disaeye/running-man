"""The worker passes its claimed range through the real recompute chain."""

from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest

from application.computation.invalidation import record_invalidation
from application.computation.queue_worker import RecomputeQueueWorker
from application.load import pmc_facts, pmc_incremental
from infrastructure.db.pool import get_pool
from tests.integration import test_pmc_append_incremental as _shared
from tests.integration.test_pmc_append_incremental import _facts, _seed

# pytest discovers the shared fixture through this module's namespace.
pmc_owner = _shared.owner

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_claimed_append_reaches_pmc_and_matches_full(
    pmc_owner: UUID,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner = pmc_owner
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    old_today, new_today = start + timedelta(days=60), start + timedelta(days=99)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: old_today.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)

    # Keep this test's seed of published activity-load facts unchanged. The
    # worker still executes its real orchestration and real PMC publication.
    from application.computation import orchestration
    from application.computation.runs import ComputationRunResult

    async def unchanged_load(*args, **kwargs):
        return ComputationRunResult(uuid4(), "skipped", 0)

    async def no_effect(*args, **kwargs):
        return None

    monkeypatch.setattr(orchestration, "calculate_physiology", no_effect)
    monkeypatch.setattr(orchestration, "recompute_activity_load_facts", unchanged_load)
    monkeypatch.setattr(orchestration, "_recompute_classifications", no_effect)
    monkeypatch.setattr(orchestration, "refresh_active_goal_progress", no_effect)
    monkeypatch.setattr(orchestration, "maybe_detect_adjustments", no_effect)
    monkeypatch.setattr(orchestration, "_record_workout_synced", no_effect)
    clock.now.side_effect = lambda zone: new_today.astimezone(zone)
    start_day = old_today.date() + timedelta(days=1)
    async with get_pool().connection() as conn:
        await record_invalidation(
            conn,
            owner,
            {"activity_load"},
            "test:append",
            day_from=start_day,
            day_to=new_today.date(),
        )

    copied = []
    original = pmc_incremental.copy_pmc_prefix

    async def track_copy(conn, athlete, source, target):
        copied.append(source)
        return await original(conn, athlete, source, target)

    monkeypatch.setattr(pmc_incremental, "copy_pmc_prefix", track_copy)
    worker = RecomputeQueueWorker()
    assert await worker.process_pending_once(owner)
    status = await worker.repository.get_status(owner)
    assert status is not None and status["status"] == "succeeded"
    assert copied == [old.computation_run_id]
    actual = await _facts(owner)
    async with get_pool().connection() as conn:
        await conn.execute(
            "DELETE FROM published_metric_results WHERE athlete_id = %s AND computation_kind = 'pmc'",
            (owner,),
        )
    await pmc_facts.recompute_pmc_facts(owner)
    assert await _facts(owner) == actual
