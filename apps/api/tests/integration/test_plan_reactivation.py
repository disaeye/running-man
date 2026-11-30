# pyright: reportPrivateImportUsage=false, reportArgumentType=false
"""Abandoning a goal and reactivating it: the plan can be built again."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import psycopg
import pytest
from httpx import ASGITransport, AsyncClient

from application.goals.termination import abandon_goal, reactivate_goal
from infrastructure.auth.models import Athlete
from infrastructure.db.pool import open_pool
from main import app
from presentation.auth.deps import get_current_athlete
from tests.integration.plan_generation_helpers import (
    delete_athlete,
    seed_athlete,
    seed_goal,
    seed_run_history,
)
from tests.integration.test_plan_restore import (
    _ensure_activity_schema,
    _generate_plan,
    _preview_plan,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_a_reactivated_goal_regenerates_the_sessions_its_termination_called_off(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id = uuid4()
    goal_id = uuid4()
    today = datetime.now(UTC).date()
    athlete = Athlete(athlete_id, f"revive-{athlete_id}@example.com", "hash", timezone="UTC")
    seed_athlete(db_conn, athlete)
    _ensure_activity_schema(db_conn)
    seed_run_history(db_conn, athlete_id, today)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=56))
    await open_pool()
    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            preview = await _preview_plan(client, goal_id)
            first = await _generate_plan(client, goal_id)
            assert first["events_created"] == len(preview["events"])
            target = str(preview["events"][0]["event_id"])

            # Abandoning calls the future sessions off; reactivating does not undo that.
            await abandon_goal(athlete_id, goal_id)
            assert _called_off_by(db_conn, target) == ("cancelled", "goal_terminated")
            assert await reactivate_goal(athlete_id, goal_id) is True

            # The regenerated plan brings them back: the preview and the write agree.
            second = await _generate_plan(client, goal_id)
            assert second["events_created"] == len(preview["events"])
            assert _called_off_by(db_conn, target) == ("planned", None)
    finally:
        app.dependency_overrides.pop(get_current_athlete, None)
        delete_athlete(db_conn, athlete_id)


def _called_off_by(conn: psycopg.Connection, event_id: str) -> tuple[object, ...]:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT status, deleted_by FROM training_calendar WHERE event_id = %s", (event_id,)
        )
        row = cur.fetchone()
    assert row is not None
    return tuple(row)
