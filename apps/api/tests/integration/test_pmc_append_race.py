"""A changed prefix during copying must fall back, never bless mixed rows."""

from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import UUID

import pytest
from psycopg import sql

from application.load import pmc_facts, pmc_incremental
from infrastructure.db.pool import get_pool
from tests.integration import test_pmc_append_incremental as _shared
from tests.integration.test_pmc_append_incremental import _facts, _seed

# pytest discovers the shared fixture through this module's namespace.
pmc_owner = _shared.owner

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest.mark.parametrize("field", ["value", "subject_type", "method", "confidence", "metadata"])
async def test_copy_checksum_mismatch_recomputes_complete_series(
    pmc_owner: UUID,
    monkeypatch: pytest.MonkeyPatch,
    field: str,
) -> None:
    owner = pmc_owner
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    before_day, after_day = start + timedelta(days=60), start + timedelta(days=99)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: before_day.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)
    clock.now.side_effect = lambda zone: after_day.astimezone(zone)
    original = pmc_incremental.copy_pmc_prefix
    calls = []

    mutations = {
        "value": sql.SQL("value = value + 1"),
        "subject_type": sql.SQL("subject_type = 'athlete'"),
        "method": sql.SQL("method = 'changed'"),
        "confidence": sql.SQL("confidence = 0.5"),
        "metadata": sql.SQL("metadata = '{\"changed\":true}'::jsonb"),
    }

    async def corrupt_copy(conn, athlete, source, target):
        calls.append(source)
        count = await original(conn, athlete, source, target)
        await conn.execute(
            sql.SQL(
                "UPDATE derived_metric_facts SET {} "
                "WHERE computation_run_id = %s AND metric_key = 'ctl' AND subject_key = %s"
            ).format(mutations[field]),
            (target, start.date().isoformat()),
        )
        return count

    monkeypatch.setattr(pmc_incremental, "copy_pmc_prefix", corrupt_copy)
    result = await pmc_facts.recompute_pmc_facts(
        owner, dirty_from=before_day.date() + timedelta(days=1)
    )
    assert calls == [old.computation_run_id] and result.status == "success"
    actual = await _facts(owner)
    async with get_pool().connection() as conn:
        await conn.execute(
            "DELETE FROM published_metric_results WHERE athlete_id = %s AND computation_kind = 'pmc'",
            (owner,),
        )
    await pmc_facts.recompute_pmc_facts(owner)
    assert await _facts(owner) == actual


async def test_fact_hash_is_independent_of_database_session_timezone(
    pmc_owner: UUID,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner = pmc_owner
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: (start + timedelta(days=60)).astimezone(zone)
    run = await pmc_facts.recompute_pmc_facts(owner)
    async with get_pool().connection() as conn:
        await conn.execute("SET LOCAL TIME ZONE 'UTC'")
        utc_hash = await pmc_incremental.facts_hash(conn, run.computation_run_id)
        await conn.execute("SET LOCAL TIME ZONE 'Asia/Shanghai'")
        local_hash = await pmc_incremental.facts_hash(conn, run.computation_run_id)
        assert local_hash == utc_hash


async def test_prefix_window_end_uses_utc_date_independent_of_session_timezone(
    pmc_owner: UUID,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner = pmc_owner
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    before_day, after_day = start + timedelta(days=60), start + timedelta(days=99)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: before_day.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)
    async with get_pool().connection() as conn:
        daily = await pmc_facts._current_daily_tss(conn, owner, "UTC", after_day.date())
        prefixes = []
        for timezone in ("UTC", "Asia/Shanghai", "America/Los_Angeles"):
            await conn.execute("SELECT set_config('TimeZone', %s, true)", (timezone,))
            prefixes.append(
                await pmc_incremental.find_pmc_prefix(
                    conn,
                    owner,
                    daily,
                    "UTC",
                    after_day.date(),
                    before_day.date() + timedelta(days=1),
                    pmc_facts.ALGORITHM_VERSION,
                    pmc_facts._fingerprint_daily_tss,
                )
            )
        assert prefixes[0] is not None and prefixes[0].run_id == old.computation_run_id
        assert prefixes[0] == prefixes[1] == prefixes[2]
