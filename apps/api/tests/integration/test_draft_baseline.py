"""The baseline is the optimistic lock on a draft commit.

It only binds the sessions it names. A change aimed at a session outside it was
never shown to the athlete, so — before these tests — an empty or partial
baseline left every other session in the plan unlocked.
"""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from uuid import UUID, uuid4

import psycopg
import pytest

from application.calendar.manual_changes import CalendarMutations
from application.plan.adjustment_decision import decide_adjustment
from application.plan.draft_changes import AddChange, CancelChange, ReplaceChange
from application.plan.draft_commit import commit_plan_draft
from application.plan.draft_errors import DraftStaleError
from infrastructure.db.pool import get_pool
from infrastructure.repositories.plan_adjustments import APPLIED, PlanAdjustmentRepo
from tests.integration.draft_helpers import (
    MONDAY,
    PRESCRIPTION,
    TODAY,
    calendar_row,
    capture_baseline,
    ids_for,
    revisions_for,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_a_change_outside_the_baseline_is_stale_even_with_an_empty_baseline(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    draft_id = uuid4()
    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match="未经预览"):
            await commit_plan_draft(
                conn, athlete_id, goal_id, draft_id, [CancelChange(ids["tue"])], [], target_day=TODAY
            )
        await conn.rollback()

    assert calendar_row(db_conn, athlete_id, ids["tue"])["status"] == "planned"
    assert revisions_for(db_conn, athlete_id, draft_id) == []


async def test_a_partial_baseline_does_not_cover_the_rest_of_the_changes(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    draft_id = uuid4()
    changes = [CancelChange(ids["tue"]), CancelChange(ids["sun"])]
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])  # sun never previewed
        with pytest.raises(DraftStaleError, match=ids["sun"]):
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, changes, baseline, target_day=TODAY)
        await conn.rollback()

    for event_id in ids.values():
        assert calendar_row(db_conn, athlete_id, event_id)["status"] == "planned"
    assert revisions_for(db_conn, athlete_id, draft_id) == []


async def test_an_added_session_needs_no_baseline_row(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    """Adding is not rewriting: there is no prior row the athlete could have previewed."""
    athlete_id, goal_id = draft_athlete
    event_id = f"c-{athlete_id}-added"
    start = datetime.combine(MONDAY + timedelta(days=8), time(6), tzinfo=UTC)
    change = AddChange(event_id, start, "轻松跑（50 分钟）", "run", "easy", dict(PRESCRIPTION))
    async with get_pool().connection() as conn:
        receipt = await commit_plan_draft(conn, athlete_id, goal_id, uuid4(), [change], [], target_day=TODAY)
        await conn.commit()

    assert receipt.created is True
    row = calendar_row(db_conn, athlete_id, event_id)
    assert row["plan_source"] == "agent"
    assert row["training_type"] == "easy"


async def test_accepting_an_adjustment_after_preview_makes_draft_stale(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id = ids_for(athlete_id)["tue"]
    with db_conn.cursor() as cur:
        cur.execute("UPDATE training_calendar SET athlete_edited = true WHERE event_id = %s", (event_id,))
    db_conn.commit()
    adjusted = {**PRESCRIPTION, "duration_min": 35, "predicted_distance_m": 5800.0}
    proposal = await PlanAdjustmentRepo().insert(
        athlete_id, event_id, "hrv_drop", "HRV 下降", dict(PRESCRIPTION), adjusted, -30.0
    )
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
    await decide_adjustment(athlete_id, UUID(str(proposal["adjustment_id"])), APPLIED)

    draft_id = uuid4()
    change = ReplaceChange(event_id, {**PRESCRIPTION, "type": "recovery", "duration_min": 30})
    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match=event_id):
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)
        await conn.rollback()

    row = calendar_row(db_conn, athlete_id, event_id)
    assert row["workout_prescription"]["duration_min"] == 35
    assert revisions_for(db_conn, athlete_id, draft_id) == []


async def test_category_edit_after_preview_makes_draft_stale(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id = ids_for(athlete_id)["tue"]
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
    with db_conn.cursor() as cur:
        cur.execute("UPDATE training_calendar SET sport_type = 'ride' WHERE event_id = %s", (event_id,))
    db_conn.commit()
    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match=event_id):
            await commit_plan_draft(conn, athlete_id, goal_id, uuid4(), [CancelChange(event_id)], baseline, target_day=TODAY)
        await conn.rollback()


async def test_manual_prescription_edit_on_already_edited_session_makes_draft_stale(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id = ids_for(athlete_id)["tue"]
    with db_conn.cursor() as cur:
        cur.execute("UPDATE training_calendar SET athlete_edited = true WHERE event_id = %s", (event_id,))
    db_conn.commit()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
    await CalendarMutations().update(athlete_id, event_id, {"name": "临时改名的恢复跑"})

    draft_id = uuid4()
    change = CancelChange(event_id)
    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match=event_id):
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)
        await conn.rollback()

    assert calendar_row(db_conn, athlete_id, event_id)["status"] == "planned"
    assert revisions_for(db_conn, athlete_id, draft_id) == []
