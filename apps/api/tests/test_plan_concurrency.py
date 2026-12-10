"""Tests for R2 unified athlete plan lock and monotonic plan_version fencing."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import timedelta
from uuid import UUID, uuid4

import psycopg
import pytest

from application.calendar.manual_changes import CalendarMutations
from application.plan.draft_changes import CancelChange
from application.plan.draft_commit import DraftCommitOptions, commit_versioned_plan_draft
from application.plan.draft_errors import DraftStaleError
from application.plan.plan_lock import read_plan_version
from infrastructure.db.pool import get_pool, open_pool
from tests.integration.draft_helpers import (
    MONDAY,
    TODAY,
    calendar_row,
    capture_baseline,
    seed_athlete,
    seed_session,
)
from tests.integration.plan_generation_helpers import delete_athlete, seed_goal

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

VERSION_ZERO = 0
VERSION_ONE = 1
VERSION_TWO = 2


@pytest.fixture
async def locked_athlete(db_conn: psycopg.Connection) -> AsyncIterator[tuple[UUID, UUID, str]]:
    athlete_id, goal_id = uuid4(), uuid4()
    event_id = f"lock-{athlete_id}-tue"
    seed_athlete(db_conn, athlete_id)
    seed_goal(db_conn, athlete_id, goal_id, TODAY + timedelta(days=45))
    seed_session(db_conn, athlete_id, goal_id, event_id, MONDAY + timedelta(days=1), "easy", 8000)
    await open_pool()
    try:
        yield athlete_id, goal_id, event_id
    finally:
        delete_athlete(db_conn, athlete_id)


async def test_manual_calendar_edit_bumps_plan_version_and_fences_stale_draft_commit(
    db_conn: psycopg.Connection,
    locked_athlete: tuple[UUID, UUID, str],
) -> None:
    athlete_id, goal_id, event_id = locked_athlete
    async with get_pool().connection() as conn:
        assert await read_plan_version(conn, athlete_id) == VERSION_ZERO
        baseline = await capture_baseline(conn, athlete_id, [event_id])
        await conn.rollback()

    updated = await CalendarMutations().update(
        athlete_id, event_id, {"name": "手动微调慢跑"}
    )
    assert updated is not None

    async with get_pool().connection() as conn:
        assert await read_plan_version(conn, athlete_id) == VERSION_ONE
        with pytest.raises(DraftStaleError):
            await commit_versioned_plan_draft(
                conn,
                athlete_id,
                goal_id,
                uuid4(),
                [CancelChange(event_id)],
                baseline,
                DraftCommitOptions(target_day=TODAY, expected_plan_version=VERSION_ZERO),
            )
        await conn.rollback()

        refreshed = await capture_baseline(conn, athlete_id, [event_id])
        receipt = await commit_versioned_plan_draft(
            conn,
            athlete_id,
            goal_id,
            uuid4(),
            [CancelChange(event_id)],
            refreshed,
            DraftCommitOptions(target_day=TODAY, expected_plan_version=VERSION_ONE),
        )
        assert receipt.created is True
        assert await read_plan_version(conn, athlete_id) == VERSION_TWO

    assert calendar_row(db_conn, athlete_id, event_id)["status"] == "deleted"
