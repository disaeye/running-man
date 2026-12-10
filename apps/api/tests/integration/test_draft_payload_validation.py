"""The plan validator and writer reject incomplete replacements alike."""

from __future__ import annotations

from uuid import UUID, uuid4

import psycopg
import pytest

from application.plan.draft_changes import ReplaceChange
from application.plan.draft_commit import commit_plan_draft
from application.plan.proposal_validation import validate_changes
from infrastructure.db.pool import get_pool
from tests.integration.draft_helpers import TODAY, capture_baseline, ids_for, revisions_for

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_missing_distance_cannot_bypass_volume_rule(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id = ids_for(athlete_id)["tue"]
    change = ReplaceChange(event_id, {"type": "easy", "duration_min": 50})
    draft_id = uuid4()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
        with pytest.raises(ValueError, match="predicted_distance_m"):
            await validate_changes(conn, athlete_id, goal_id, [change], target_day=TODAY)
        with pytest.raises(ValueError, match="predicted_distance_m"):
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [change], baseline, target_day=TODAY)
        await conn.rollback()
    assert revisions_for(db_conn, athlete_id, draft_id) == []
