"""Fixtures shared by the integration tests in this directory."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import timedelta
from uuid import UUID, uuid4

import psycopg
import pytest

from infrastructure.db.pool import open_pool
from tests.integration.draft_helpers import MONDAY, TODAY, seed_athlete, seed_session
from tests.integration.plan_generation_helpers import delete_athlete, seed_goal


@pytest.fixture
async def draft_athlete(db_conn: psycopg.Connection) -> AsyncIterator[tuple[UUID, UUID]]:
    """An athlete with a goal and two planned sessions (Tuesday easy, Sunday long)."""
    athlete_id, goal_id = uuid4(), uuid4()
    seed_athlete(db_conn, athlete_id)
    seed_goal(db_conn, athlete_id, goal_id, TODAY + timedelta(days=40))
    seed_session(db_conn, athlete_id, goal_id, f"c-{athlete_id}-tue", MONDAY + timedelta(days=1), "easy", 8000)
    seed_session(db_conn, athlete_id, goal_id, f"c-{athlete_id}-sun", MONDAY + timedelta(days=6), "long", 16000)
    await open_pool()
    try:
        yield athlete_id, goal_id
    finally:
        delete_athlete(db_conn, athlete_id)
