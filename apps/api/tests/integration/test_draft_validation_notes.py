"""Incomplete rule evidence remains visible through commit and replay."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest

from application.plan.draft_changes import CancelChange
from application.plan.draft_commit import commit_plan_draft
from infrastructure.db.pool import get_pool
from tests.integration.draft_helpers import TODAY, capture_baseline, ids_for

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_missing_fact_notes_are_not_lost(
    draft_athlete: tuple[UUID, UUID],
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id, draft_id = ids_for(athlete_id)["tue"], uuid4()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
        first = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [CancelChange(event_id)], baseline, target_day=TODAY)
    async with get_pool().connection() as conn:
        retry = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [CancelChange(event_id)], baseline, target_day=TODAY)
    assert any("近期跑步记录不足" in note for note in first.notes)
    assert any("恢复度数据不足" in note for note in first.notes)
    assert retry.notes == first.notes
