"""Small A/B for the exact same complete PMC publication; test DB only."""

from datetime import UTC, datetime, timedelta
from statistics import median
from time import perf_counter
from unittest.mock import Mock
from uuid import UUID

import pytest

from application.load import pmc_facts, pmc_incremental
from infrastructure.db.pool import get_pool
from tests.integration import test_pmc_append_incremental as _shared
from tests.integration.test_pmc_append_incremental import _facts, _seed

# pytest discovers the shared fixture through this module's namespace.
pmc_owner = _shared.owner

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_append_full_publication_ab(
    pmc_owner: UUID,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner = pmc_owner
    start = datetime(2025, 1, 1, 8, tzinfo=UTC)
    prior, current = start + timedelta(days=699), start + timedelta(days=700)
    await _seed(owner, start, count=701)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: prior.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)
    clock.now.side_effect = lambda zone: current.astimezone(zone)
    copy, calls = pmc_incremental.copy_pmc_prefix, []

    async def track(conn, athlete, source, target):
        calls.append(source)
        return await copy(conn, athlete, source, target)

    monkeypatch.setattr(pmc_incremental, "copy_pmc_prefix", track)
    samples: dict[str, list[float]] = {"full": [], "append": []}
    reference = None
    for iteration in range(6):
        for kind in ("full", "append") if iteration % 2 == 0 else ("append", "full"):
            async with get_pool().connection() as conn:
                await conn.execute(
                    "UPDATE published_metric_results SET computation_run_id = %s "
                    "WHERE athlete_id = %s AND computation_kind = 'pmc'",
                    (old.computation_run_id, owner),
                )
            before = perf_counter()
            result = await pmc_facts.recompute_pmc_facts(
                owner,
                dirty_from=current.date() if kind == "append" else None,
            )
            samples[kind].append((perf_counter() - before) * 1000)
            assert result.status == "success"
            facts = await _facts(owner)
            if reference is None:
                reference = facts
            assert facts == reference
    assert calls == [old.computation_run_id] * 6
    print(
        {
            "days": 701,
            "appended": 1,
            "pairs": 6,
            "samples_ms": samples,
            "full_median_ms": median(samples["full"]),
            "append_median_ms": median(samples["append"]),
        }
    )
