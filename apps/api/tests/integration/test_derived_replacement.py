"""Current derived reads retract outputs that the next full run cannot produce."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
import pytest_asyncio

from application.activities.bulk_delete import clear_activities
from application.activities.upload import record_upload
from application.computation.queue_worker import run_queued_recompute_once
from application.load import pmc_facts
from application.load.pmc_facts import recompute_pmc_facts
from application.load.recompute import recompute_activity_load_facts
from application.run_classification.persistence import read_classifications
from application.run_classification.service import recompute_session_classifications
from infrastructure.db.pool import get_pool
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.recompute_jobs import RecomputeJobRepo
from infrastructure.repositories.thresholds import ThresholdRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest_asyncio.fixture(loop_scope="session")
async def owners() -> AsyncIterator[tuple[UUID, UUID]]:
    ids = (uuid4(), uuid4())
    async with get_pool().connection() as conn:
        for owner in ids:
            await conn.execute(
                "INSERT INTO athletes (id, email, password_hash, timezone) "
                "VALUES (%s, %s, 'hash', 'UTC')",
                (owner, f"replacement-{owner}@example.test"),
            )
    try:
        yield ids
    finally:
        async with get_pool().connection() as conn:
            await conn.execute("DELETE FROM athletes WHERE id = ANY(%s)", (list(ids),))


async def _seed_run(owner: UUID, key: str, start: datetime, avg_hr: int) -> str:
    activity_id = f"{key}-{owner}"
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, "
            "duration_s, distance_m, avg_hr) VALUES (%s, %s, %s, 'run', 3600, 10000, %s)",
            (owner, activity_id, start, avg_hr),
        )
    return activity_id


async def _load(owner: UUID, activity_id: str) -> dict[str, float]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "SELECT metric_key, value FROM current_activity_facts "
            "WHERE athlete_id = %s AND subject_key = %s",
            (owner, activity_id),
        )
        return {row["metric_key"]: row["value"] for row in await cur.fetchall()}


async def _daily(owner: UUID, day: datetime) -> dict[str, float]:
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "SELECT metric_key, value FROM current_daily_facts "
            "WHERE athlete_id = %s AND day = %s AND sport IS NULL",
            (owner, day.date()),
        )
        return {row["metric_key"]: row["value"] for row in await cur.fetchall()}


async def test_activity_still_exists_but_tss_and_same_day_acwr_are_retracted(
    owners: tuple[UUID, UUID],
) -> None:
    owner, other = owners
    today = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    first = today - timedelta(days=28)
    for athlete in owners:
        await ThresholdRepo().upsert(athlete, first.date(), {"lthr": 170})
        await _seed_run(athlete, "early", first, 170)
        await _seed_run(athlete, "recent", today, 170)
        await recompute_activity_load_facts(athlete)
        await recompute_pmc_facts(athlete)

    first_id = f"early-{owner}"
    assert (await _load(owner, first_id))["tss"] > 0
    assert "acwr" in await _daily(owner, today)
    other_before = await _daily(other, today)
    async with get_pool().connection() as conn:
        await conn.execute(
            "UPDATE activity_summary SET avg_hr = NULL WHERE athlete_id = %s AND activity_id = %s",
            (owner, first_id),
        )
    await recompute_activity_load_facts(owner)
    await recompute_pmc_facts(owner)

    assert await _load(owner, first_id) == {}
    new_daily = await _daily(owner, today)
    assert new_daily["daily_tss"] > 0
    assert "acwr" not in new_daily
    assert await _daily(other, today) == other_before
    async with get_pool().connection() as conn:
        cur = await conn.execute(
            "SELECT count(*) AS n FROM activity_summary WHERE athlete_id = %s", (owner,)
        )
        row = await cur.fetchone()
        assert row is not None and row["n"] == 2


async def test_clear_and_reimport_same_upload_rebuilds_published_facts(
    owners: tuple[UUID, UUID],
) -> None:
    owner, other = owners
    start = datetime.now(UTC) - timedelta(days=1)
    await ThresholdRepo().upsert(owner, start.date(), {"lthr": 170})
    await ThresholdRepo().upsert(other, start.date(), {"lthr": 170})
    other_id = await _seed_run(other, "survivor", start, 165)
    other_run = await recompute_activity_load_facts(other)
    other_before = await _load(other, other_id)
    repo = ActivityRepo()
    activity_id = f"reimport-{owner}"
    summary: dict[str, object] = {
        "activity_id": activity_id, "start_time": start, "source": "fit", "sport": "run",
        "duration_s": 3600, "distance_m": 10000, "avg_hr": 165,
    }
    await record_upload(owner, repo, summary, [], [])
    assert await run_queued_recompute_once(owner)
    before = await _load(owner, activity_id)
    assert before["tss"] > 0
    daily = await _daily(owner, start)
    assert daily["daily_tss"] == before["tss"]

    await clear_activities(owner, repo, UserIntegrationRepo(), "upload")
    assert await run_queued_recompute_once(owner)
    assert await _load(owner, activity_id) == {}
    assert await _daily(owner, start) == {}

    change = await record_upload(owner, repo, summary, [], [])
    assert await run_queued_recompute_once(owner)
    assert await _load(owner, activity_id) == before
    assert await _daily(owner, start) == daily
    job = await RecomputeJobRepo().get_status(owner)
    assert job is not None and job["status"] == "succeeded"
    assert job["generation"] == change.generation
    assert await _load(other, other_id) == other_before
    assert other_run.rows_affected == 1
    assert (await recompute_activity_load_facts(other)).status == "skipped"


async def test_rest_day_advances_current_pmc_without_new_activity(
    owners: tuple[UUID, UUID], monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner, _ = owners
    start = datetime(2026, 7, 15, 8, tzinfo=UTC)
    tomorrow = start + timedelta(days=1)
    await ThresholdRepo().upsert(owner, start.date(), {"lthr": 170})
    await _seed_run(owner, "rest", start, 165)
    await recompute_activity_load_facts(owner)
    clock = Mock(wraps=datetime)
    monkeypatch.setattr(pmc_facts, "datetime", clock)
    clock.now.side_effect = lambda zone: start.astimezone(zone)
    first = await recompute_pmc_facts(owner)
    before = await _daily(owner, start)
    assert first.status == "success" and before["daily_tss"] > 0
    assert await _daily(owner, tomorrow) == {}

    clock.now.side_effect = lambda zone: tomorrow.astimezone(zone)
    second = await recompute_pmc_facts(owner)
    assert second.status == "success" and second.computation_run_id != first.computation_run_id
    assert await _daily(owner, start) == before
    rest_day = await _daily(owner, tomorrow)
    assert rest_day["daily_tss"] == 0
    assert 0 < rest_day["ctl"] < before["ctl"]
    assert 0 < rest_day["atl"] < before["atl"]
    assert (await recompute_pmc_facts(owner)).status == "skipped"


@pytest.mark.parametrize("rollback", [False, True])
async def test_classification_replacement_preserves_completed_history(
    owners: tuple[UUID, UUID], rollback: bool,
) -> None:
    owner, other = owners
    start = datetime.now(UTC) - timedelta(days=1)
    activity_id = await _seed_run(owner, "classified", start, 160)
    await _seed_run(other, "classified", start, 160)
    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO training_calendar (athlete_id, event_id, start_time, category, status, "
            "done, linked_activity_id) VALUES (%s, %s, %s, 'workout', 'completed', true, %s)",
            (owner, f"event-{owner}", start, activity_id),
        )
        assert await recompute_session_classifications(conn, owner) == 1
        assert await recompute_session_classifications(conn, other) == 1
    async with get_pool().connection() as conn:
        before = await read_classifications(conn, other)
        cur = await conn.execute(
            "SELECT session_classification, completed_distance_m FROM training_calendar "
            "WHERE athlete_id = %s", (owner,)
        )
        previous = await cur.fetchone()
        assert previous is not None and previous["session_classification"] is not None
        owner_before = await read_classifications(conn, owner)
        await conn.execute(
            "UPDATE activity_summary SET ignored_at = now() WHERE athlete_id = %s", (owner,)
        )
        assert await recompute_session_classifications(conn, owner) == 0
        if rollback:
            await conn.rollback()
    async with get_pool().connection() as conn:
        assert await read_classifications(conn, owner) == (owner_before if rollback else [])
        assert await read_classifications(conn, other) == before
        cur = await conn.execute(
            "SELECT execution, quality, session_classification, linked_activity_id, done, status, "
            "completed_distance_m FROM training_calendar WHERE athlete_id = %s", (owner,)
        )
        row = await cur.fetchone()
        assert row is not None
        mirror = row["session_classification"]
        assert mirror == (previous["session_classification"] if rollback else None)
        assert (row["execution"] is not None) is rollback
        assert (row["quality"] is not None) is rollback
        assert row["linked_activity_id"] == activity_id
        assert row["done"] is True and row["status"] == "completed"
        assert row["completed_distance_m"] == previous["completed_distance_m"]
