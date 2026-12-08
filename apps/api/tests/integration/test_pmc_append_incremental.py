"""A pure append may reuse a verified PMC prefix but must publish a full run."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
import pytest_asyncio

from application.load import pmc_facts, pmc_incremental
from infrastructure.db.pool import get_pool

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest_asyncio.fixture(loop_scope="session")
async def owner() -> AsyncIterator[UUID]:
    athlete = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) VALUES (%s, %s, 'hash', 'UTC')",
            (athlete, f"pmc-incremental-{athlete}@example.test"),
        )
    try:
        yield athlete
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (athlete,))


async def _seed(owner: UUID, start: datetime, count: int = 100) -> None:
    async with get_pool().connection() as conn:
        await conn.execute("UPDATE athletes SET timezone = 'UTC' WHERE id = %s", (owner,))
        await conn.execute(
            """
            INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, duration_s)
            SELECT %s, %s || i::text, %s::timestamptz + i * interval '1 day', 'run', 3600
            FROM generate_series(0, %s) AS i
            """,
            (owner, f"pmc-{owner}-", start, count - 1),
        )
        cur = await conn.execute(
            """
            INSERT INTO computation_runs (athlete_id, computation_kind, algorithm_version,
                input_fingerprint, trigger, status, rows_affected, input_timezone)
            VALUES (%s, 'activity_load', %s, %s, 'test', 'success', %s, 'UTC') RETURNING id
            """,
            (owner, pmc_facts.ALGORITHM_VERSION, "a" * 64, count),
        )
        run_id = (await cur.fetchone())["id"]
        await conn.execute(
            """
            INSERT INTO derived_metric_facts (athlete_id, subject_type, subject_key, metric_key,
                unit, value, effective_at, algorithm_version, computation_run_id, method, confidence)
            SELECT a.athlete_id, 'activity', a.activity_id, 'tss', 'points',
                30.0 + (row_number() OVER (ORDER BY a.start_time) %% 70),
                a.start_time, %s, %s, 'test', 1.0
            FROM activity_summary a WHERE a.athlete_id = %s
            """,
            (pmc_facts.ALGORITHM_VERSION, run_id, owner),
        )
        await conn.execute(
            "INSERT INTO published_metric_results (athlete_id, computation_kind, computation_run_id) "
            "VALUES (%s, 'activity_load', %s)",
            (owner, run_id),
        )


async def _facts(owner: UUID) -> list[tuple[object, ...]]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "SELECT day, metric_key, unit, value, method, confidence, metadata "
            "FROM current_daily_facts WHERE athlete_id = %s AND sport IS NULL "
            "AND metric_key = ANY(%s) ORDER BY day, metric_key",
            (owner, ["daily_tss", "ctl", "atl", "tsb", "acwr"]),
        )
        return [tuple(row.values()) for row in await cur.fetchall()]


async def test_append_matches_full_published_set_and_warmup(
    owner: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    old_today = start + timedelta(days=60)
    new_today = start + timedelta(days=99)
    clock.now.side_effect = lambda zone: old_today.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)
    assert old.status == "success"
    before = await _facts(owner)

    clock.now.side_effect = lambda zone: new_today.astimezone(zone)
    copy = pmc_incremental.copy_pmc_prefix
    copied = []

    async def track_copy(conn, athlete, source, target):
        copied.append(source)
        return await copy(conn, athlete, source, target)

    monkeypatch.setattr(pmc_incremental, "copy_pmc_prefix", track_copy)
    incremental = await pmc_facts.recompute_pmc_facts(
        owner, dirty_from=(old_today + timedelta(days=1)).date()
    )
    actual = await _facts(owner)
    assert copied == [old.computation_run_id]
    assert incremental.rows_affected == len(actual)
    assert actual[: len(before)] == before
    assert len({row[0] for row in actual}) == 100

    # Force a fresh full publication, then compare every value and null shape.
    async with get_pool().connection() as conn:
        await conn.execute(
            "DELETE FROM published_metric_results WHERE athlete_id = %s AND computation_kind = 'pmc'",
            (owner,),
        )
    full = await pmc_facts.recompute_pmc_facts(owner)
    assert full.status == "success"
    assert await _facts(owner) == actual
    assert copied == [old.computation_run_id]


@pytest.mark.parametrize(
    "invalidation",
    [
        "bounded-history",
        "unbounded",
        "timezone",
        "algorithm",
        "corrupt",
        "unmarked",
        "delete",
        "partial",
        "history-tss",
        "no-publication",
        "empty",
        "old-version",
    ],
)
async def test_unsafe_prefix_falls_back_to_full(
    owner: UUID, monkeypatch: pytest.MonkeyPatch, invalidation: str
) -> None:
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    old_today, new_today = start + timedelta(days=60), start + timedelta(days=99)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: old_today.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)

    async with get_pool().connection() as conn:
        if invalidation == "timezone":
            await conn.execute(
                "UPDATE athletes SET timezone = 'Asia/Shanghai' WHERE id = %s", (owner,)
            )
        elif invalidation == "algorithm":
            await conn.execute(
                "UPDATE computation_runs SET algorithm_version = '0.0.0' WHERE id = %s",
                (old.computation_run_id,),
            )
        elif invalidation == "corrupt":
            await conn.execute(
                "UPDATE derived_metric_facts SET value = value + 1 "
                "WHERE computation_run_id = %s AND metric_key = 'ctl' "
                "AND subject_key = %s",
                (old.computation_run_id, start.date().isoformat()),
            )
        elif invalidation == "unmarked":
            await conn.execute(
                "UPDATE computation_runs SET detail = '{}'::jsonb WHERE id = %s",
                (old.computation_run_id,),
            )
        elif invalidation in {"delete", "empty"}:
            await conn.execute(
                "UPDATE activity_summary SET deleted_at = now() WHERE athlete_id = %s "
                "AND (%s OR start_time = %s)",
                (owner, invalidation == "empty", start),
            )
        elif invalidation == "partial":
            await conn.execute(
                "DELETE FROM derived_metric_facts WHERE computation_run_id = %s "
                "AND metric_key = 'ctl' AND subject_key = %s",
                (old.computation_run_id, start.date().isoformat()),
            )
        elif invalidation == "history-tss":
            await conn.execute(
                "UPDATE derived_metric_facts SET value = value + 1 WHERE athlete_id = %s "
                "AND subject_type = 'activity' AND subject_key = %s",
                (owner, f"pmc-{owner}-0"),
            )
        elif invalidation == "no-publication":
            await conn.execute(
                "DELETE FROM published_metric_results WHERE athlete_id = %s "
                "AND computation_kind = 'pmc'",
                (owner,),
            )
    if invalidation == "old-version":
        monkeypatch.setattr(pmc_facts, "ALGORITHM_VERSION", "9.9.9")
    clock.now.side_effect = lambda zone: new_today.astimezone(zone)

    async def forbidden_copy(*args):
        raise AssertionError("unsafe prefix was copied")

    monkeypatch.setattr(pmc_incremental, "copy_pmc_prefix", forbidden_copy)
    dirty = (old_today + timedelta(days=1)).date()
    if invalidation == "bounded-history":
        dirty = old_today.date()
    if invalidation == "unbounded":
        dirty = None
    result = await pmc_facts.recompute_pmc_facts(owner, dirty_from=dirty)
    assert result.status == "success"
    actual = await _facts(owner)
    async with get_pool().connection() as conn:
        await conn.execute(
            "DELETE FROM published_metric_results WHERE athlete_id = %s AND computation_kind = 'pmc'",
            (owner,),
        )
    full = await pmc_facts.recompute_pmc_facts(owner)
    assert full.status == "success"
    assert await _facts(owner) == actual


async def test_failed_append_keeps_previous_publication(
    owner: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    start = datetime(2026, 1, 1, 8, tzinfo=UTC)
    old_today, new_today = start + timedelta(days=60), start + timedelta(days=99)
    await _seed(owner, start)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: old_today.astimezone(zone)
    old = await pmc_facts.recompute_pmc_facts(owner)
    before = await _facts(owner)
    clock.now.side_effect = lambda zone: new_today.astimezone(zone)
    original = pmc_incremental.copy_pmc_prefix
    calls = []

    async def fail_after_copy(conn, athlete, source, target):
        calls.append(source)
        await original(conn, athlete, source, target)
        raise RuntimeError("injected after prefix copy")

    monkeypatch.setattr(pmc_incremental, "copy_pmc_prefix", fail_after_copy)
    with pytest.raises(RuntimeError, match="injected"):
        await pmc_facts.recompute_pmc_facts(owner, dirty_from=old_today.date() + timedelta(days=1))
    assert calls == [old.computation_run_id]
    assert await _facts(owner) == before
