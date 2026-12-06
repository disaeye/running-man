"""Applying approved changes to the calendar, inside the caller's transaction."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID, uuid4

import psycopg
import pytest
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    ReplaceChange,
    RescheduleChange,
    apply_changes,
)
from infrastructure.auth.models import Athlete
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.plan_revisions import PlanRevisionRepo
from tests.integration.plan_generation_helpers import delete_athlete, seed_athlete, seed_goal

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

PRESCRIPTION = {
    "version": 1,
    "type": "easy",
    "duration_min": 50,
    "pace_min_s_km": 340,
    "pace_max_s_km": 390,
    "segments": [],
    "predicted_distance_m": 8500.0,
}


def _row(conn: psycopg.Connection, athlete_id: UUID, event_id: str) -> dict[str, object]:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT status, done, athlete_edited, plan_source, revision_id, deleted_by, "
            "start_time, training_type, workout_prescription, predicted_distance_m "
            "FROM training_calendar WHERE athlete_id = %s AND event_id = %s",
            (athlete_id, event_id),
        )
        row = cur.fetchone()
        columns = [column.name for column in cur.description or []]
    assert row is not None, f"{event_id} must exist"
    return dict(zip(columns, row, strict=True))


def _seed_session(
    conn: psycopg.Connection,
    athlete_id: UUID,
    goal_id: UUID,
    event_id: str,
    day: date,
    **overrides: object,
) -> None:
    row: dict[str, object] = {
        "status": "planned",
        "done": False,
        "athlete_edited": False,
        "plan_source": "generator",
    }
    row.update(overrides)
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO training_calendar (event_id, athlete_id, start_time, category, sport_type, "
            "name, status, done, plan_goal_id, plan_source, athlete_edited, training_type, "
            "workout_prescription) VALUES (%s, %s, %s, 'workout', 'run', %s, %s, %s, %s, %s, %s, "
            "'easy', %s::jsonb)",
            (
                event_id,
                athlete_id,
                datetime.combine(day, time(6), tzinfo=UTC),
                event_id,
                row["status"],
                row["done"],
                goal_id,
                row["plan_source"],
                row["athlete_edited"],
                json.dumps(PRESCRIPTION),
            ),
        )
    conn.commit()


async def _revision(conn: AsyncConnection[DictRow], athlete_id: UUID, goal_id: UUID) -> UUID:
    return await PlanRevisionRepo().insert(athlete_id, goal_id, "test", [], [], conn)


@pytest.fixture
async def seeded(db_conn: psycopg.Connection) -> AsyncIterator[tuple[UUID, UUID, dict[str, str]]]:
    athlete_id, goal_id = uuid4(), uuid4()
    seed_athlete(db_conn, Athlete(athlete_id, f"draft-{athlete_id}@example.com", "hash", timezone="UTC"))
    seed_goal(db_conn, athlete_id, goal_id, date.today() + timedelta(days=60))
    await open_pool()
    monday = date.today() + timedelta(days=(7 - date.today().weekday()) % 7 or 7)
    ids = {
        "planned": f"draft-{athlete_id}-planned",
        "done": f"draft-{athlete_id}-done",
        "edited": f"draft-{athlete_id}-edited",
    }
    _seed_session(db_conn, athlete_id, goal_id, ids["planned"], monday)
    _seed_session(db_conn, athlete_id, goal_id, ids["done"], monday + timedelta(days=1), done=True, status="completed")
    _seed_session(db_conn, athlete_id, goal_id, ids["edited"], monday + timedelta(days=2), athlete_edited=True)
    try:
        yield athlete_id, goal_id, ids
    finally:
        delete_athlete(db_conn, athlete_id)


async def test_replace_rewrites_the_prescription_and_marks_the_session_edited(
    db_conn: psycopg.Connection, seeded: tuple[UUID, UUID, dict[str, str]]
) -> None:
    athlete_id, goal_id, ids = seeded
    new = {**PRESCRIPTION, "type": "tempo", "duration_min": 40, "predicted_distance_m": 9000.0}
    async with get_pool().connection() as conn:
        revision_id = await _revision(conn, athlete_id, goal_id)
        outcomes = await apply_changes(
            conn,
            athlete_id,
            goal_id,
            [ReplaceChange(ids["planned"], new)],
            revision_id,
        )
        await conn.commit()

    assert [o.applied for o in outcomes] == [True]
    row = _row(db_conn, athlete_id, ids["planned"])
    prescription = row["workout_prescription"]
    assert isinstance(prescription, dict)
    assert prescription["type"] == "tempo"
    assert row["predicted_distance_m"] == 9000.0
    assert row["training_type"] == "tempo"
    assert row["athlete_edited"] is True
    assert row["revision_id"] == revision_id


async def test_replace_leaves_a_completed_session_alone(
    db_conn: psycopg.Connection, seeded: tuple[UUID, UUID, dict[str, str]]
) -> None:
    athlete_id, goal_id, ids = seeded
    before = _row(db_conn, athlete_id, ids["done"])
    async with get_pool().connection() as conn:
        revision_id = await _revision(conn, athlete_id, goal_id)
        outcomes = await apply_changes(conn, athlete_id, goal_id, [ReplaceChange(ids["done"], PRESCRIPTION)], revision_id)
        await conn.commit()

    assert [o.applied for o in outcomes] == [False]
    assert _row(db_conn, athlete_id, ids["done"]) == before


async def test_reschedule_moves_the_session_and_keeps_it_as_an_athlete_edit(
    db_conn: psycopg.Connection, seeded: tuple[UUID, UUID, dict[str, str]]
) -> None:
    athlete_id, goal_id, ids = seeded
    new_start = datetime.combine(date.today() + timedelta(days=10), time(17, 30), tzinfo=UTC)
    async with get_pool().connection() as conn:
        revision_id = await _revision(conn, athlete_id, goal_id)
        await apply_changes(conn, athlete_id, goal_id, [RescheduleChange(ids["planned"], new_start)], revision_id)
        await conn.commit()

    row = _row(db_conn, athlete_id, ids["planned"])
    assert row["start_time"] == new_start
    assert row["athlete_edited"] is True
    assert row["revision_id"] == revision_id


async def test_cancel_deletes_the_session_as_the_athlete_would(
    db_conn: psycopg.Connection, seeded: tuple[UUID, UUID, dict[str, str]]
) -> None:
    athlete_id, goal_id, ids = seeded
    async with get_pool().connection() as conn:
        revision_id = await _revision(conn, athlete_id, goal_id)
        await apply_changes(conn, athlete_id, goal_id, [CancelChange(ids["edited"])], revision_id)
        await conn.commit()

    row = _row(db_conn, athlete_id, ids["edited"])
    assert row["status"] == "deleted"
    assert row["deleted_by"] == "user"
    assert row["athlete_edited"] is True  # the prior edit is not erased


async def test_add_creates_an_agent_sourced_session_once(
    db_conn: psycopg.Connection, seeded: tuple[UUID, UUID, dict[str, str]]
) -> None:
    athlete_id, goal_id, _ids = seeded
    event_id = f"draft-{athlete_id}-added"
    start = datetime.combine(date.today() + timedelta(days=4), time(6), tzinfo=UTC)
    change = AddChange(event_id, start, "轻松跑（50 分钟）", "run", "easy", dict(PRESCRIPTION))
    async with get_pool().connection() as conn:
        revision_id = await _revision(conn, athlete_id, goal_id)
        first = await apply_changes(conn, athlete_id, goal_id, [change], revision_id)
        second = await apply_changes(conn, athlete_id, goal_id, [change], revision_id)
        await conn.commit()

    assert [o.applied for o in first] == [True]
    assert [o.applied for o in second] == [False]
    row = _row(db_conn, athlete_id, event_id)
    assert row["plan_source"] == "agent"
    assert row["athlete_edited"] is True
    assert row["revision_id"] == revision_id
    assert row["predicted_distance_m"] == 8500.0
    assert row["training_type"] == "easy"


async def test_changes_are_scoped_to_the_athlete(
    db_conn: psycopg.Connection, seeded: tuple[UUID, UUID, dict[str, str]]
) -> None:
    _, goal_id, ids = seeded
    other = uuid4()
    seed_athlete(db_conn, Athlete(other, f"other-{other}@example.com", "hash", timezone="UTC"))
    try:
        async with get_pool().connection() as conn:
            revision_id = await _revision(conn, other, goal_id)
            outcomes = await apply_changes(conn, other, goal_id, [ReplaceChange(ids["planned"], PRESCRIPTION)], revision_id)
            await conn.commit()
        assert [o.applied for o in outcomes] == [False]
    finally:
        delete_athlete(db_conn, other)
