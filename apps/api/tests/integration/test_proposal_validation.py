"""Judging a proposed change against the athlete's own facts."""

from __future__ import annotations

from collections.abc import AsyncIterator, Sequence
from datetime import date, timedelta
from uuid import UUID, uuid4

import psycopg
import pytest

from application.plan.draft_changes import (
    AddChange,
    CancelChange,
    ReplaceChange,
    RescheduleChange,
)
from application.plan.proposal_validation import validate_changes
from domain.workout.proposal_rules import RuleViolation
from infrastructure.db.pool import get_pool, open_pool
from tests.integration.draft_helpers import (
    at_six,
    monday_of,
    seed_athlete,
    seed_session,
    seed_wellness,
)
from tests.integration.plan_generation_helpers import delete_athlete, seed_goal, seed_run_history

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

TODAY = date(2026, 6, 10)  # a Wednesday
MONDAY = monday_of(TODAY)
BASELINE_DAYS = 7


@pytest.fixture
async def athlete(db_conn: psycopg.Connection) -> AsyncIterator[tuple[UUID, UUID]]:
    athlete_id, goal_id = uuid4(), uuid4()
    seed_athlete(db_conn, athlete_id, weekly_training_days=5)
    seed_goal(db_conn, athlete_id, goal_id, TODAY + timedelta(days=40))
    seed_run_history(db_conn, athlete_id, TODAY)  # ~37.5 km average over four active weeks
    await open_pool()
    try:
        yield athlete_id, goal_id
    finally:
        delete_athlete(db_conn, athlete_id)


def _code(violations: Sequence[RuleViolation]) -> list[str]:
    return [violation.code for violation in violations]


def _good_week(db_conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, prefix: str) -> None:
    seed_session(db_conn, athlete_id, goal_id, f"{prefix}-tue", MONDAY + timedelta(days=1), "easy", 8000)
    seed_session(db_conn, athlete_id, goal_id, f"{prefix}-wed", MONDAY + timedelta(days=2), "tempo", 10000)
    seed_session(db_conn, athlete_id, goal_id, f"{prefix}-sun", MONDAY + timedelta(days=6), "long", 16000)


async def test_a_clean_replacement_passes(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    _good_week(db_conn, athlete_id, goal_id, "ok")
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [ReplaceChange("ok-tue", {"type": "recovery", "duration_min": 40, "predicted_distance_m": 6000})],
            target_day=TODAY,
        )

    assert verdict.ok, verdict.violations
    assert verdict.violations == []
    assert any("恢复度" in note for note in verdict.notes)  # no wellness data → not capped, said so


async def test_hard_session_next_to_an_existing_hard_day_is_rejected(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    _good_week(db_conn, athlete_id, goal_id, "adj")
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [ReplaceChange("adj-tue", {"type": "intervals", "duration_min": 60, "predicted_distance_m": 8000})],
            target_day=TODAY,
        )

    assert not verdict.ok
    assert _code(verdict.violations) == ["hard_session_spacing"]  # Tuesday next to Wednesday's tempo


async def test_added_volume_beyond_the_progression_cap_is_rejected(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    _good_week(db_conn, athlete_id, goal_id, "vol")  # 34 km planned; baseline 37.5 km → cap 45 km
    friday = MONDAY + timedelta(days=4)  # 48 h from Wednesday's tempo and Sunday's long run
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [AddChange("vol-fri", at_six(friday), "长距离", "run", "long", {"type": "long", "duration_min": 90, "predicted_distance_m": 15000})],
            target_day=TODAY,
        )

    assert _code(verdict.violations) == ["weekly_volume_jump"]
    assert verdict.facts.baseline_weekly_distance_m is not None
    assert verdict.facts.baseline_weekly_distance_m > 30000


async def test_rescheduling_a_hard_session_into_race_week_is_a_warning(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    _good_week(db_conn, athlete_id, goal_id, "race")
    race_date = TODAY + timedelta(days=40)  # a Monday: the day before it is the Sunday of race week
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [RescheduleChange("race-wed", at_six(race_date - timedelta(days=1)))],
            target_day=TODAY,
        )

    assert _code(verdict.violations) == ["race_week_hard"]
    assert verdict.ok  # a warning never blocks; the agent must still show it


async def test_touching_an_edited_session_needs_the_athletes_request(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    _good_week(db_conn, athlete_id, goal_id, "edit")
    with db_conn.cursor() as cur:
        cur.execute("UPDATE training_calendar SET athlete_edited = true WHERE event_id = 'edit-tue'")
    db_conn.commit()
    change = CancelChange("edit-tue")
    async with get_pool().connection() as conn:
        unrequested = await validate_changes(conn, athlete_id, goal_id, [change], target_day=TODAY)
        requested = await validate_changes(
            conn, athlete_id, goal_id, [change], target_day=TODAY, user_requested_event_ids=frozenset({"edit-tue"})
        )

    assert _code(unrequested.violations) == ["edited_session_touched"]
    assert requested.violations == []


async def test_readiness_caps_today_when_wellness_says_so(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    baseline = [(TODAY - timedelta(days=offset), 100.0, 50, 8 * 3600) for offset in range(BASELINE_DAYS, 0, -1)]
    seed_wellness(db_conn, athlete_id, [*baseline, (TODAY, 40.0, 70, 4 * 3600)])
    seed_session(db_conn, athlete_id, goal_id, "today-easy", TODAY, "easy", 8000)
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [ReplaceChange("today-easy", {"type": "intervals", "duration_min": 60, "predicted_distance_m": 8000})],
            target_day=TODAY,
        )

    assert _code(verdict.violations) == ["readiness_cap"]
    assert verdict.facts.max_intensity in {"low", "none"}


async def test_a_missing_goal_is_reported_as_missing(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, _goal_id = athlete
    async with get_pool().connection() as conn:
        with pytest.raises(LookupError, match="找不到训练目标"):
            await validate_changes(conn, athlete_id, uuid4(), [], target_day=TODAY)


async def test_reschedule_moves_the_session_before_the_window_is_built(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    _good_week(db_conn, athlete_id, goal_id, "move")
    friday = MONDAY + timedelta(days=4)  # tempo two days before Sunday's long run is allowed
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [RescheduleChange("move-wed", at_six(friday))],
            target_day=TODAY,
        )

    assert verdict.violations == []


async def test_each_touched_week_is_judged(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    next_monday = MONDAY + timedelta(days=7)
    seed_session(db_conn, athlete_id, goal_id, "w2-tue", next_monday + timedelta(days=1), "intervals", 8000)
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [AddChange("w2-wed", at_six(next_monday + timedelta(days=2)), "间歇", "run", "tempo", {"type": "tempo", "duration_min": 60, "predicted_distance_m": 12000})],
            target_day=TODAY,
        )

    assert _code(verdict.violations) == ["hard_session_spacing"]
    assert "24 小时" in verdict.violations[0].message  # found in next week's window, not this one's


async def test_violations_are_json_ready(
    db_conn: psycopg.Connection, athlete: tuple[UUID, UUID]
) -> None:
    athlete_id, goal_id = athlete
    seed_session(db_conn, athlete_id, goal_id, "long-today", TODAY, "long", 30000)
    async with get_pool().connection() as conn:
        verdict = await validate_changes(
            conn,
            athlete_id,
            goal_id,
            [ReplaceChange("long-today", {"type": "long", "duration_min": 200, "predicted_distance_m": 30000})],
            target_day=TODAY,
        )

    payload = verdict.to_payload()
    listed = payload["violations"]
    assert isinstance(listed, list)
    violation = listed[0]
    assert isinstance(violation, dict)
    assert set(violation) == {"code", "message", "date", "event_id", "severity"}
    assert isinstance(violation["date"], str)
    assert payload["ok"] is False
