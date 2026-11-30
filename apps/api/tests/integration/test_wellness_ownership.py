"""The athlete's own health values survive the provider and a source clear."""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import httpx
import psycopg
import pytest
import pytest_asyncio

from application.activities.bulk_delete import clear_activities
from application.athletes.changes import clear_weight, record_soreness, record_weight
from conftest import TEST_DSN
from infrastructure.db.pool import get_pool
from infrastructure.integrations.intervals.client import IntervalsClient
from infrastructure.integrations.intervals.wellness_sync import sync_wellness
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.integrations import UserIntegrationRepo
from infrastructure.repositories.weight import WeightRepo
from infrastructure.repositories.wellness import WellnessRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


class _Limiter:
    async def acquire(self) -> None:
        return None


@pytest_asyncio.fixture(loop_scope="session")
async def owners() -> AsyncIterator[tuple[UUID, UUID]]:
    ids = (uuid4(), uuid4())
    async with get_pool().connection() as conn:
        for owner in ids:
            await conn.execute(
                "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
                (owner, f"wellness-own-{owner}@example.test"),
            )
    try:
        yield ids
    finally:
        async with get_pool().connection() as conn:
            for owner in ids:
                await conn.execute("DELETE FROM athletes WHERE id = %s", (owner,))


async def _sync(owner: UUID, rows: list[dict[str, object]]) -> int:
    async def send(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=rows)

    transport = httpx.MockTransport(send)
    async with httpx.AsyncClient(transport=transport) as http:
        client = IntervalsClient(api_key="k", athlete_id="up", client=http, rate_limiter=_Limiter())
        with psycopg.connect(TEST_DSN) as conn:
            return await sync_wellness(str(owner), client, conn, "2026-07-01", "2026-07-31")


async def _row(owner: UUID, day: date) -> dict[str, object] | None:
    async with get_pool().connection() as conn:
        row = await (await conn.execute(
            "SELECT weight, weight_manual, soreness, soreness_manual, hrv "
            "FROM health_wellness WHERE athlete_id = %s AND day = %s",
            (owner, day),
        )).fetchone()
    return dict(row) if row else None


@pytest.mark.parametrize("clear_source", [False, True])
async def test_manual_values_survive_sync_and_clear(owners: tuple[UUID, UUID], clear_source: bool) -> None:
    owner, other = owners
    day = date(2026, 7, 10)
    start = datetime(2026, 7, 10, 8, tzinfo=UTC)
    await record_weight(owner, day, 71.5)
    await record_soreness(owner, day, 3)
    await record_weight(other, day, 80.0)
    other_rows = [await WeightRepo().list_entries(other, day, day)]

    upstream = [
        {"id": "2026-07-10", "weight": 70.0, "soreness": 1, "hrv": 55},
        {"id": "2026-07-11", "weight": 69.0},
    ]
    assert await _sync(owner, upstream) == 2

    async with get_pool().connection() as conn:
        await conn.execute(
            "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, source) "
            "VALUES (%s, %s, %s, 'run', 'intervals_icu')",
            (owner, f"own-{owner}", start),
        )
    if clear_source:
        await clear_activities(owner, ActivityRepo(), UserIntegrationRepo(), "intervals_icu")
        expected = (None, 71.5, None, 3, None)
    else:
        expected = (70.0, 71.5, 1, 3, 55)
    row = await _row(owner, day)
    assert row is not None and (row["weight"], row["weight_manual"], row["soreness"],
                                row["soreness_manual"], row["hrv"]) == expected
    # A day the athlete never touched disappears with the provider's readings.
    next_day = await _row(owner, date(2026, 7, 11))
    assert (next_day is None) is clear_source
    assert await WeightRepo().list_entries(owner, day, day) == [
        {"date": "2026-07-10", "weight_kg": 71.5, "body_fat_pct": None}
    ]
    listed = await WellnessRepo().list_range(owner, day, day)
    assert [(r["weight"], r["soreness"]) for r in listed] == [(71.5, 3)]

    await clear_weight(owner, day)
    await record_soreness(owner, day, None)
    # Dropping the override exposes the provider's reading again when it still exists.
    upstream_weight = None if clear_source else 70.0
    entries = await WeightRepo().list_entries(owner, day, day)
    assert [e["weight_kg"] for e in entries] == ([] if clear_source else [70.0])
    after = await _row(owner, day)
    assert after is not None and (after["weight"], after["soreness"]) == (upstream_weight, None if clear_source else 1)
    assert other_rows == [await WeightRepo().list_entries(other, day, day)]
    assert await _row(other, day) == {"weight": None, "weight_manual": 80.0, "soreness": None,
                                      "soreness_manual": None, "hrv": None}
