"""Seeds for the agent-draft tests: calendar rows, a run history, a wellness week."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from uuid import UUID

import psycopg
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_commit import BaselineRow
from infrastructure.auth.models import Athlete

PRESCRIPTION: dict[str, object] = {
    "version": 1,
    "type": "easy",
    "duration_min": 50,
    "pace_min_s_km": 340,
    "pace_max_s_km": 390,
    "segments": [],
    "predicted_distance_m": 8500.0,
}

ROW_COLUMNS = (
    "status, done, athlete_edited, plan_source, revision_id, deleted_by, start_time, "
    "training_type, workout_prescription, predicted_distance_m"
)


def seed_athlete(
    conn: psycopg.Connection, athlete_id: UUID, *, weekly_training_days: int = 5
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone, weekly_training_days, "
            "max_session_duration_min) VALUES (%s, %s, 'hash', 'UTC', %s, 120)",
            (athlete_id, f"draft-{athlete_id}@example.com", weekly_training_days),
        )
    conn.commit()


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


def at_six(day: date) -> datetime:
    return datetime.combine(day, time(6), tzinfo=UTC)


def seed_session(
    conn: psycopg.Connection,
    athlete_id: UUID,
    goal_id: UUID,
    event_id: str,
    day: date,
    training_type: str = "easy",
    distance_m: float = 8500.0,
    **overrides: Any,
) -> None:
    row: dict[str, Any] = {
        "status": "planned",
        "done": False,
        "athlete_edited": False,
        "plan_source": "generator",
    }
    row.update(overrides)
    prescription = {**PRESCRIPTION, "type": training_type, "predicted_distance_m": distance_m}
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO training_calendar (event_id, athlete_id, start_time, category, sport_type, "
            "name, status, done, plan_goal_id, plan_source, athlete_edited, training_type, "
            "predicted_distance_m, workout_prescription) "
            "VALUES (%s, %s, %s, 'workout', 'run', %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)",
            (
                event_id,
                athlete_id,
                at_six(day),
                event_id,
                row["status"],
                row["done"],
                goal_id,
                row["plan_source"],
                row["athlete_edited"],
                training_type,
                distance_m,
                json.dumps(prescription),
            ),
        )
    conn.commit()


def calendar_row(conn: psycopg.Connection, athlete_id: UUID, event_id: str) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT {ROW_COLUMNS} FROM training_calendar WHERE athlete_id = %s AND event_id = %s",
            (athlete_id, event_id),
        )
        row = cur.fetchone()
        columns = [column.name for column in cur.description or []]
    assert row is not None, f"{event_id} must exist"
    return dict(zip(columns, row, strict=True))


def seed_wellness(
    conn: psycopg.Connection, athlete_id: UUID, days: list[tuple[date, float, int, int]]
) -> None:
    """Rows of (day, hrv_ms, resting_hr, sleep_seconds) as readiness reads them."""
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO health_wellness (athlete_id, day, hrv, resting_hr, sleep_secs) "
            "VALUES (%s, %s, %s, %s, %s)",
            [(athlete_id, day, hrv, rhr, sleep) for day, hrv, rhr, sleep in days],
        )
    conn.commit()


def athlete_for(athlete_id: UUID) -> Athlete:
    return Athlete(athlete_id, f"draft-{athlete_id}@example.com", "hash", timezone="UTC")


# Shared by test_draft_commit.py and test_draft_baseline.py; the fixture lives in
# conftest.py so neither module has to import it.

TODAY = date(2026, 6, 10)
MONDAY = TODAY - timedelta(days=TODAY.weekday())


def ids_for(athlete_id: UUID) -> dict[str, str]:
    return {"tue": f"c-{athlete_id}-tue", "sun": f"c-{athlete_id}-sun"}


async def capture_baseline(
    conn: AsyncConnection[DictRow], athlete_id: UUID, event_ids: list[str]
) -> list[BaselineRow]:
    return await BaselineRow.capture(conn, athlete_id, event_ids)


def revisions_for(
    db_conn: psycopg.Connection, athlete_id: UUID, draft_id: UUID
) -> list[tuple[object, ...]]:
    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT revision_id, agent_draft_id, reason FROM plan_revisions "
            "WHERE athlete_id = %s AND (agent_draft_id = %s OR reason LIKE 'agent_draft:%%')",
            (athlete_id, draft_id),
        )
        return cur.fetchall()  # type: ignore[return-value]
