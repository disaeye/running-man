"""Only the complete, current publication may suppress a recompute."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.computation import service
from application.load.recompute import recompute_activity_load_facts
from infrastructure.db.pool import get_pool
from infrastructure.repositories.metric_publication import publish_metric_results
from infrastructure.repositories.thresholds import ThresholdRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]
START = datetime(2026, 7, 15, 12, tzinfo=UTC)


@pytest_asyncio.fixture(loop_scope="session")
async def owner() -> AsyncIterator[UUID]:
    athlete = uuid4()
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) "
            "VALUES (%s, %s, 'hash', 'UTC')",
            (athlete, f"publish-{athlete}@example.test"),
        )
        for key in ("first", "second"):
            await conn.execute(
                "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, "
                "duration_s, avg_hr) VALUES (%s, %s, %s, 'run', 3600, 165)",
                (athlete, f"{key}-{athlete}", START),
            )
        await ThresholdRepo().upsert(athlete, START.date(), {"lthr": 170}, conn=conn)
    try:
        yield athlete
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = %s", (athlete,))


async def _published(owner: UUID) -> UUID:
    async with get_pool().connection() as conn:
        row = await (
            await conn.execute(
                "SELECT computation_run_id FROM published_metric_results "
                "WHERE athlete_id = %s AND computation_kind = 'activity_load'",
                (owner,),
            )
        ).fetchone()
    assert row is not None
    return UUID(str(row["computation_run_id"]))


async def _current(owner: UUID) -> list[DictRow]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "SELECT subject_key, value, computation_run_id FROM current_activity_facts "
            "WHERE athlete_id = %s ORDER BY subject_key",
            (owner,),
        )
        return list(await cur.fetchall())


async def _set_ratings(owner: UUID, hr: int | None) -> None:
    async with get_pool().connection() as conn:
        await conn.execute(
            "UPDATE activity_summary SET avg_hr = %s WHERE athlete_id = %s", (hr, owner)
        )


async def test_same_input_can_publish_again_after_an_empty_result(owner: UUID) -> None:
    a = await recompute_activity_load_facts(owner)
    before = await _current(owner)
    assert len(before) == a.rows_affected == 2
    await _set_ratings(owner, None)
    b = await recompute_activity_load_facts(owner)
    assert b.status == "success" and b.rows_affected == 0
    assert await _published(owner) == b.computation_run_id
    assert await _current(owner) == []
    assert (await recompute_activity_load_facts(owner)).status == "skipped"

    await _set_ratings(owner, 165)
    restored = await recompute_activity_load_facts(owner)
    assert restored.status == "success" and restored.computation_run_id != a.computation_run_id
    assert await _published(owner) == restored.computation_run_id
    after = await _current(owner)
    assert [(r["subject_key"], r["value"]) for r in after] == [
        (r["subject_key"], r["value"]) for r in before
    ]
    assert (await recompute_activity_load_facts(owner)).status == "skipped"


async def test_timezone_change_and_missing_published_row_prevent_skip(owner: UUID) -> None:
    first = await recompute_activity_load_facts(owner)
    async with get_pool().connection() as conn:
        await conn.execute("UPDATE athletes SET timezone = 'Asia/Shanghai' WHERE id = %s", (owner,))
    second = await recompute_activity_load_facts(owner)
    assert second.status == "success" and second.computation_run_id != first.computation_run_id
    async with get_pool().connection() as conn:
        await conn.execute(
            "DELETE FROM derived_metric_facts WHERE computation_run_id = %s AND subject_key = %s",
            (second.computation_run_id, f"first-{owner}"),
        )
    repaired = await recompute_activity_load_facts(owner)
    assert repaired.status == "success" and repaired.rows_affected == 2
    assert await _published(owner) == repaired.computation_run_id


async def test_publish_failure_keeps_current_results_and_same_input_can_retry(
    owner: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = await recompute_activity_load_facts(owner)
    before = await _current(owner)
    await _set_ratings(owner, 175)

    async def fail_after_switch(conn: AsyncConnection[DictRow], run_id: UUID) -> None:
        assert await _current(owner) == before
        await publish_metric_results(conn, run_id)
        # Even after the writer changes the pointer, other readers still see A.
        assert await _published(owner) == first.computation_run_id
        assert await _current(owner) == before
        raise RuntimeError("publish interrupted")

    with monkeypatch.context() as patch:
        patch.setattr(service, "publish_metric_results", fail_after_switch)
        with pytest.raises(RuntimeError, match="publish interrupted"):
            await recompute_activity_load_facts(owner)
    assert await _published(owner) == first.computation_run_id
    assert await _current(owner) == before
    async with get_pool().connection() as conn:
        row = await (
            await conn.execute(
                "SELECT count(*) AS n FROM computation_runs r "
                "WHERE r.athlete_id = %s AND r.status = 'failed' AND NOT EXISTS ("
                "SELECT 1 FROM derived_metric_facts f WHERE f.computation_run_id = r.id)",
                (owner,),
            )
        ).fetchone()
        assert row is not None and row["n"] == 1
    retry = await recompute_activity_load_facts(owner)
    assert retry.status == "success" and await _published(owner) == retry.computation_run_id
    assert (await _current(owner))[0]["value"] != before[0]["value"]


async def test_algorithm_version_bump_recomputes_despite_unchanged_input(
    owner: UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A version bump must never reuse facts the old version produced.

    The inputs are byte-for-byte identical before and after, so the only thing
    that can force a recompute is the version stamped on the spec. This guards
    the ``algorithm_version`` predicate in ``reusable_publication``: if it were
    dropped, an upgrade would silently keep every stale number.
    """
    import application.load.recompute as recompute_module

    first = await recompute_activity_load_facts(owner)
    before = await _current(owner)
    assert first.status == "success" and before
    assert (await recompute_activity_load_facts(owner)).status == "skipped"

    old_version = recompute_module.ALGORITHM_VERSION
    major, minor, patch = (int(part) for part in old_version.split("."))
    monkeypatch.setattr(recompute_module, "ALGORITHM_VERSION", f"{major}.{minor}.{patch + 1}")

    upgraded = await recompute_activity_load_facts(owner)
    assert upgraded.status == "success", "a version bump must not skip"
    assert upgraded.computation_run_id != first.computation_run_id
    assert await _published(owner) == upgraded.computation_run_id
    async with get_pool().connection() as conn:
        row = await (
            await conn.execute(
                "SELECT algorithm_version FROM computation_runs WHERE id = %s",
                (upgraded.computation_run_id,),
            )
        ).fetchone()
    assert row is not None and row["algorithm_version"] == f"{major}.{minor}.{patch + 1}"
    # Same inputs, same version -> the new run is now the reusable one.
    assert (await recompute_activity_load_facts(owner)).status == "skipped"
    # And the stale, old-version run is no longer what readers see.
    after = await _current(owner)
    assert all(str(r["computation_run_id"]) != str(first.computation_run_id) for r in after)
