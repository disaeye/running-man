"""A draft ID binds its approved content, not merely one revision number."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest

from application.plan.draft_changes import CancelChange, ReplaceChange
from application.plan.draft_commit import commit_plan_draft
from application.plan.draft_errors import DraftStaleError
from infrastructure.db.pool import get_pool
from tests.integration.draft_helpers import TODAY, capture_baseline, ids_for

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_reusing_id_with_different_approved_content_is_rejected(
    draft_athlete: tuple[UUID, UUID],
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id = ids_for(athlete_id)["tue"]
    draft_id = uuid4()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
        await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [CancelChange(event_id)], baseline, target_day=TODAY)
    changed = ReplaceChange(event_id, {"type": "easy", "duration_min": 50, "predicted_distance_m": 8000})
    async with get_pool().connection() as conn:
        with pytest.raises(DraftStaleError, match="内容"):
            await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [changed], baseline, target_day=TODAY)
        await conn.rollback()
