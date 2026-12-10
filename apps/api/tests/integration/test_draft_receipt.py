"""Commit receipts and prior rows survive retries on the authoritative side."""

from __future__ import annotations

from uuid import UUID, uuid4

import psycopg
import pytest

from application.plan.draft_changes import CancelChange
from application.plan.draft_commit import commit_plan_draft
from infrastructure.db.pool import get_pool
from tests.integration.draft_helpers import TODAY, capture_baseline, ids_for

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_retry_returns_warnings_and_retains_the_prechange_row(
    db_conn: psycopg.Connection, draft_athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = draft_athlete
    event_id = ids_for(athlete_id)["tue"]
    with db_conn.cursor() as cur:
        cur.execute("UPDATE training_calendar SET athlete_edited = true WHERE event_id = %s", (event_id,))
    db_conn.commit()
    draft_id = uuid4()
    async with get_pool().connection() as conn:
        baseline = await capture_baseline(conn, athlete_id, [event_id])
        first = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [CancelChange(event_id)], baseline, target_day=TODAY)
    async with get_pool().connection() as conn:
        retry = await commit_plan_draft(conn, athlete_id, goal_id, draft_id, [CancelChange(event_id)], baseline, target_day=TODAY)
    assert first.created and not retry.created
    assert first.revision_id == retry.revision_id
    assert [w.code for w in first.warnings] == ["edited_session_touched"]
    assert retry.warnings == first.warnings
    with db_conn.cursor() as cur:
        cur.execute("SELECT agent_receipt, agent_before_rows FROM plan_revisions WHERE revision_id = %s", (first.revision_id,))
        stored = cur.fetchone()
    assert stored is not None
    assert stored[0]["warnings"][0]["code"] == "edited_session_touched"
    assert stored[1][0]["event_id"] == event_id
    assert stored[1][0]["status"] == "planned"
