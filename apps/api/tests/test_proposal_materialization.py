"""Tests for R1 deterministic plan proposal materialization and missing-evidence gates."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import timedelta
from typing import cast
from uuid import UUID, uuid4

import psycopg
import pytest

from application.plan.draft_errors import DraftMissingError
from application.plan.proposal_materializer import materialize_and_validate_proposal
from infrastructure.db.pool import get_pool, open_pool
from tests.integration.draft_helpers import MONDAY, TODAY, seed_athlete, seed_session, seed_wellness
from tests.integration.plan_generation_helpers import delete_athlete, seed_goal, seed_run_history

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

INITIAL_PLAN_VERSION = 0
WELLNESS_LOOKBACK_DAYS = 7


@pytest.fixture
async def seeded_plan(db_conn: psycopg.Connection) -> AsyncIterator[tuple[UUID, UUID, str]]:
    athlete_id, goal_id = uuid4(), uuid4()
    event_id = f"mat-{athlete_id}-tue"
    seed_athlete(db_conn, athlete_id, weekly_training_days=5)
    seed_goal(db_conn, athlete_id, goal_id, TODAY + timedelta(days=45))
    seed_run_history(db_conn, athlete_id, TODAY)
    seed_session(db_conn, athlete_id, goal_id, event_id, MONDAY + timedelta(days=1), "easy", 8000)
    wellness_days = [
        (TODAY - timedelta(days=offset), 62.0, 52, 27000)
        for offset in range(WELLNESS_LOOKBACK_DAYS, 0, -1)
    ]
    wellness_days.append((TODAY, 64.0, 51, 27600))
    seed_wellness(db_conn, athlete_id, wellness_days)
    await open_pool()
    try:
        yield athlete_id, goal_id, event_id
    finally:
        delete_athlete(db_conn, athlete_id)


async def test_materialize_replace_deterministically_computes_prescription_and_baseline(
    seeded_plan: tuple[UUID, UUID, str],
) -> None:
    athlete_id, goal_id, event_id = seeded_plan
    intents = [{"op": "replace", "event_id": event_id, "training_type": "easy", "duration_min": 40}]
    async with get_pool().connection() as conn:
        result = await materialize_and_validate_proposal(
            conn, athlete_id, goal_id, intents, target_day=TODAY
        )

    assert result["ok"] is True
    assert result["plan_version"] == INITIAL_PLAN_VERSION
    assert result["affected_event_ids"] == [event_id]
    diff_summary = cast(list[str], result["diff_summary"])
    assert diff_summary
    changes = cast(list[dict[str, object]], result["changes"])
    assert len(changes) == 1
    rx = cast(dict[str, object], changes[0]["prescription"])
    assert float(cast(float | int, rx["predicted_distance_m"])) > 0
    assert float(cast(float | int, rx["predicted_tss"])) > 0
    assert cast(list[object], rx["segments"])
    baseline = cast(list[dict[str, object]], result["baseline"])
    assert len(baseline) == 1 and baseline[0]["event_id"] == event_id


async def test_materialize_raises_missing_when_no_pace_source_exists(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id, goal_id = uuid4(), uuid4()
    seed_athlete(db_conn, athlete_id)
    with db_conn.cursor() as cur:
        cur.execute(
            "INSERT INTO goals (goal_id, athlete_id, type, title, target_date, race_distance_m) "
            "VALUES (%s, %s, 'event', '无成绩目标', %s, 42195)",
            (goal_id, athlete_id, TODAY + timedelta(days=60)),
        )
    db_conn.commit()
    await open_pool()
    try:
        intents = [
            {
                "op": "add",
                "day": (TODAY + timedelta(days=2)).isoformat(),
                "training_type": "easy",
                "duration_min": 35,
            }
        ]
        async with get_pool().connection() as conn:
            with pytest.raises(DraftMissingError):
                await materialize_and_validate_proposal(
                    conn, athlete_id, goal_id, intents, target_day=TODAY
                )
    finally:
        delete_athlete(db_conn, athlete_id)


async def test_materialize_rejects_load_or_intensity_increase_without_evidence(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id, goal_id = uuid4(), uuid4()
    seed_athlete(db_conn, athlete_id)
    seed_goal(db_conn, athlete_id, goal_id, TODAY + timedelta(days=45))
    await open_pool()
    try:
        intents = [
            {
                "op": "add",
                "day": TODAY.isoformat(),
                "training_type": "intervals",
                "duration_min": 40,
            }
        ]
        async with get_pool().connection() as conn:
            result = await materialize_and_validate_proposal(
                conn, athlete_id, goal_id, intents, target_day=TODAY
            )
        assert result["ok"] is False
        codes = {
            str(item["code"])
            for item in cast(list[dict[str, object]], result["violations"])
        }
        assert "missing_volume_baseline" in codes
        assert "missing_readiness_evidence" in codes
    finally:
        delete_athlete(db_conn, athlete_id)
