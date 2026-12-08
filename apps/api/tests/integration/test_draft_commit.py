"""Committing an approved draft: once, only on a matching baseline, only if valid."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import psycopg
import pytest

from application.plan.draft_changes import CancelChange, ReplaceChange
from application.plan.draft_commit import BaselineRow, CommitReceipt, commit_plan_draft
from application.plan.draft_errors import DraftConflictError, DraftStaleError
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.plan_adjustments import PlanAdjustmentRepo
from tests.integration.draft_helpers import (
    MONDAY,
    TODAY,
    calendar_row,
    capture_baseline,
    ids_for,
    revisions_for,
    seed_session,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

async def test_commit_applies_the_changes_and_stamps_a_revision(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    draft_id = uuid4()
    change = ReplaceChange(ids["tue"], {"type": "recovery", "duration_min": 40, "predicted_distance_m": 6000})
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
        receipt = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)

    assert receipt == CommitReceipt(receipt.revision_id, created=True, warnings=[])
    row = calendar_row(db_conn, athlete_id, ids["tue"])
    assert row["training_type"] == "recovery"
    assert row["athlete_edited"] is True
    assert row["revision_id"] == receipt.revision_id
    revisions = revisions_for(db_conn, athlete_id, draft_id)
    assert len(revisions) == 1 and revisions[0][0] == receipt.revision_id


async def test_committing_the_same_draft_twice_writes_once(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    draft_id = uuid4()
    change = ReplaceChange(ids["tue"], {"type": "recovery", "duration_min": 40, "predicted_distance_m": 6000})
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
        first = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)
    # A different change under the same draft id must not sneak through either.
    other = ReplaceChange(ids["tue"], {"type": "easy", "duration_min": 50, "predicted_distance_m": 8000})
    async with get_pool().connection() as conn:
        again = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [other], [], target_day=TODAY)

    assert again.created is False
    assert again.revision_id == first.revision_id
    assert calendar_row(db_conn, athlete_id, ids["tue"])["training_type"] == "recovery"
    assert len(revisions_for(db_conn, athlete_id, draft_id)) == 1


async def test_a_changed_baseline_is_stale_and_writes_nothing(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    draft_id = uuid4()
    change = CancelChange(ids["tue"])
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
    with db_conn.cursor() as cur:  # the athlete edited the session after the preview
        cur.execute("UPDATE training_calendar SET athlete_edited = true WHERE event_id = %s", (ids["tue"],))
    db_conn.commit()

    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match=ids["tue"]):
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)
        await conn.rollback()

    assert calendar_row(db_conn, athlete_id, ids["tue"])["status"] == "planned"
    assert revisions_for(db_conn, athlete_id, draft_id) == []


async def test_a_missing_baseline_row_is_stale(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    stale = [
        BaselineRow("no-such-event", None, "planned", False, False, datetime.now(UTC))
    ]
    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match="no-such-event"):
            await commit_plan_draft(
                conn, athlete_id, goal_id, uuid4(), [CancelChange("no-such-event")], stale, target_day=TODAY
            )
        await conn.rollback()


async def test_a_rule_violation_rolls_back_the_revision(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    draft_id = uuid4()
    change = ReplaceChange(ids["tue"], {"type": "intervals", "duration_min": 60, "predicted_distance_m": 8000})
    seed_session(db_conn, athlete_id, goal_id, f"c-{athlete_id}-wed", MONDAY + timedelta(days=2), "tempo", 10000)
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
        with pytest.raises(DraftConflictError) as caught:
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)
        await conn.rollback()

    assert [v.code for v in caught.value.violations] == ["hard_session_spacing"]
    assert calendar_row(db_conn, athlete_id, ids["tue"])["training_type"] == "easy"
    assert revisions_for(db_conn, athlete_id, draft_id) == []


async def test_warnings_do_not_block_and_travel_with_the_receipt(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    with db_conn.cursor() as cur:  # edited sessions: one the athlete asks to cancel, one they do not
        cur.execute(
            "UPDATE training_calendar SET athlete_edited = true WHERE event_id = ANY(%s)",
            (list(ids.values()),),
        )
    db_conn.commit()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
        receipt = await commit_plan_draft(
            conn,
            athlete_id,
            goal_id,
            uuid4(),
            [CancelChange(ids["tue"])],
            baseline,
            target_day=TODAY,
            user_requested_event_ids=frozenset({ids["tue"]}),
        )
        sunday = await capture_baseline(conn, athlete_id, [ids["sun"]])
        unrequested = await commit_plan_draft(
            conn, athlete_id, goal_id, uuid4(), [CancelChange(ids["sun"])], sunday, target_day=TODAY
        )

    assert receipt.created is True and receipt.warnings == []
    assert [w.code for w in unrequested.warnings] == ["edited_session_touched"]


async def test_a_pending_adjustment_for_the_session_is_closed_as_applied(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    repo = PlanAdjustmentRepo()
    await open_pool()
    await repo.insert(athlete_id, ids["tue"], "hrv_drop", "HRV 下降", None, {"type": "easy"}, -10.0)
    draft_id = uuid4()
    change = ReplaceChange(ids["tue"], {"type": "recovery", "duration_min": 40, "predicted_distance_m": 6000})
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
        await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)

    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT status, agent_draft_id, decided_at IS NOT NULL FROM plan_adjustments "
            "WHERE athlete_id = %s AND event_id = %s",
            (athlete_id, ids["tue"]),
        )
        row = cur.fetchone()
    assert row is not None
    status, agent_draft_id, decided = row
    assert (status, agent_draft_id, decided) == ("applied", draft_id, True)


async def test_the_revision_snapshot_records_the_changes(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    ids = ids_for(athlete_id)
    change = ReplaceChange(ids["tue"], {"type": "recovery", "duration_min": 40, "predicted_distance_m": 6000})
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [ids["tue"]])
        receipt = await commit_plan_draft(conn, athlete_id, goal_id, uuid4(), [change], baseline, target_day=TODAY)

    with db_conn.cursor() as cur:
        cur.execute("SELECT events FROM plan_revisions WHERE revision_id = %s", (receipt.revision_id,))
        row = cur.fetchone()
    assert row is not None
    events = row[0]
    parsed = json.loads(events) if isinstance(events, str) else events
    assert parsed == [
        {
            "op": "replace",
            "event_id": ids["tue"],
            "prescription": {"type": "recovery", "duration_min": 40, "predicted_distance_m": 6000},
        }
    ]
