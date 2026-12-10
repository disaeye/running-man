"""Separate draft transactions must not write-skew whole-week hard rules."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from uuid import UUID, uuid4

import psycopg
import pytest

from application.plan.draft_changes import AddChange, CancelChange
from application.plan.draft_commit import commit_plan_draft
from application.plan.draft_errors import DraftConflictError
from infrastructure.db.pool import get_pool
from tests.integration.draft_helpers import MONDAY, TODAY, at_six, capture_baseline, ids_for

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_concurrent_drafts_on_different_days_cannot_write_skew(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    next_week = MONDAY + timedelta(days=14)
    payload = {"type": "intervals", "duration_min": 45, "predicted_distance_m": 7000}

    async def submit(offset: int) -> str:
        change = AddChange(
            f"concurrent-{athlete_id}-{offset}", at_six(next_week + timedelta(days=offset)),
            "间歇", "run", "intervals", payload,
        )
        async with get_pool().connection() as conn:
            try:
                await commit_plan_draft(conn, athlete_id, goal_id, uuid4(), [change], [], target_day=TODAY)
                return "applied"
            except DraftConflictError:
                await conn.rollback()
                return "conflict"

    assert sorted(await asyncio.gather(submit(1), submit(2))) == ["applied", "conflict"]
    with db_conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM training_calendar WHERE event_id LIKE %s", (f"concurrent-{athlete_id}-%",))
        assert cur.fetchone() == (1,)


async def test_repeatable_read_snapshot_is_refused(
    draft_athlete: tuple[UUID, UUID],
) -> None:
    athlete_id, goal_id = draft_athlete
    change = AddChange(
        f"snapshot-{athlete_id}", at_six(MONDAY + timedelta(days=15)), "间歇", "run",
        "intervals", {"type": "intervals", "duration_min": 45, "predicted_distance_m": 7000},
    )
    async with get_pool().connection() as conn:
        await conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        with pytest.raises(RuntimeError, match="READ COMMITTED"):
            await commit_plan_draft(conn, athlete_id, goal_id, uuid4(), [change], [], target_day=TODAY)
        await conn.rollback()


async def test_autocommit_cannot_leave_a_partial_receipt(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID],
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id, draft_id = ids_for(athlete_id)["tue"], uuid4()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
        await conn.rollback()
        await conn.set_autocommit(True)
        try:
            with pytest.raises(RuntimeError, match="autocommit"):
                await commit_plan_draft(
                    conn, athlete_id, goal_id, draft_id, [CancelChange(event_id)], baseline,
                    target_day=TODAY,
                )
        finally:
            await conn.set_autocommit(False)
    with db_conn.cursor() as cur:
        cur.execute("SELECT 1 FROM plan_revisions WHERE agent_draft_id = %s", (draft_id,))
        assert cur.fetchone() is None
