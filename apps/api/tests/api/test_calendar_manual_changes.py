"""Every manual calendar edit announces itself to the agent, in the same transaction.

A moved long run must retire the proposal written for its old slot, so the
signal carries what changed — before and after — not just that something did.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest

from application.calendar.manual_changes import CalendarMutations
from infrastructure.db.pool import get_pool
from tests.integration.draft_helpers import seed_athlete
from tests.integration.plan_generation_helpers import delete_athlete

# `no_db` opts out of conftest's per-test transaction wrapper: the mutations run
# on the async pool, so the seed on `db_conn` must be committed to be visible.
pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest.fixture
async def athlete(db_conn: psycopg.Connection) -> AsyncIterator[UUID]:
    athlete_id = uuid4()
    seed_athlete(db_conn, athlete_id)
    yield athlete_id
    delete_athlete(db_conn, athlete_id)


def _event(event_id: str, start: datetime) -> dict[str, object]:
    return {
        "event_id": event_id,
        "start_time": start,
        "category": "workout",
        "sport_type": "run",
        "name": "长距离",
        "predicted_tss": 80,
        "predicted_distance_m": 16000,
        "training_type": "long",
        "status": "planned",
    }


async def _signals(athlete_id: UUID) -> list[dict[str, Any]]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT event_type, payload FROM domain_events WHERE athlete_id = %s ORDER BY created_at",
            (athlete_id,),
        )
        rows = await cur.fetchall()
    signals: list[dict[str, Any]] = []
    for row in rows:
        payload = row["payload"]
        signals.append(
            {
                "type": row["event_type"],
                "payload": json.loads(payload) if isinstance(payload, str) else payload,
            }
        )
    return signals


async def test_create_update_delete_restore_each_record_what_changed(athlete: UUID) -> None:
    mutations = CalendarMutations()
    start = datetime.now(UTC) + timedelta(days=3)
    event_id = f"cal-{athlete}"
    moved = start + timedelta(days=1)

    await mutations.create(athlete, _event(event_id, start))
    await mutations.update(athlete, event_id, {"start_time": moved, "name": "长距离（挪到次日）"})
    assert await mutations.delete(athlete, event_id) is True
    assert await mutations.restore(athlete, event_id) is not None

    signals = await _signals(athlete)
    assert [signal["type"] for signal in signals] == ["plan_manually_changed"] * 4
    created, updated, deleted, restored = (signal["payload"] for signal in signals)

    assert created["change"] == "created"
    assert created["event_id"] == event_id
    assert created["diff"]["name"] == {"before": None, "after": "长距离"}
    assert "start_time" in created["diff"]

    assert updated["change"] == "updated"
    assert set(updated["diff"]) == {"start_time", "name"}  # only the fields that moved
    assert updated["diff"]["name"] == {"before": "长距离", "after": "长距离（挪到次日）"}

    assert deleted["change"] == "deleted"
    assert deleted["diff"] == {"status": {"before": "planned", "after": "deleted"}}

    assert restored["change"] == "restored"
    assert restored["diff"] == {"status": {"before": "deleted", "after": "planned"}}


async def test_edits_that_find_nothing_record_nothing(athlete: UUID) -> None:
    mutations = CalendarMutations()

    assert await mutations.update(athlete, "no-such-event", {"name": "x"}) is None
    assert await mutations.delete(athlete, "no-such-event") is False
    assert await mutations.restore(athlete, "no-such-event") is None

    assert await _signals(athlete) == []


async def test_rescheduling_only_start_time_marks_session_manually_edited(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    mutations = CalendarMutations()
    start = datetime.now(UTC) + timedelta(days=3)
    moved = start + timedelta(days=1)
    event_id = f"resched-{athlete}"
    await mutations.create(athlete, _event(event_id, start))

    updated = await mutations.update(athlete, event_id, {"start_time": moved})

    assert updated is not None
    assert updated["athlete_edited"] is True
    assert updated["plan_source"] == "manual"
    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT athlete_edited, plan_source FROM training_calendar WHERE event_id = %s",
            (event_id,),
        )
        row = cur.fetchone()
    assert row == (True, "manual")
    signals = await _signals(athlete)
    assert [signal["type"] for signal in signals] == ["plan_manually_changed"] * 2
    assert set(signals[1]["payload"]["diff"]) == {"start_time"}


async def test_untracked_or_noop_update_records_no_manual_change_event(athlete: UUID) -> None:
    mutations = CalendarMutations()
    start = datetime.now(UTC) + timedelta(days=3)
    event_id = f"noop-{athlete}"
    await mutations.create(athlete, _event(event_id, start))

    await mutations.update(athlete, event_id, {"done": True})
    await mutations.update(athlete, event_id, {"name": "长距离"})

    signals = await _signals(athlete)
    assert len(signals) == 1
    assert signals[0]["payload"]["change"] == "created"
