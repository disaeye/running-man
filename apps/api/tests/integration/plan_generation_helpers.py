from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

import psycopg

from infrastructure.auth.models import Athlete


def seed_athlete(conn: psycopg.Connection, athlete: Athlete) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) VALUES (%s, %s, %s, %s)",
            (athlete.id, athlete.email, athlete.password_hash, athlete.timezone),
        )
    conn.commit()


def seed_run_history(conn: psycopg.Connection, athlete_id: UUID, today: date) -> None:
    current_monday = today - timedelta(days=today.weekday())
    with conn.cursor() as cur:
        for week in range(4, 0, -1):
            run_day = current_monday - timedelta(weeks=week) + timedelta(days=2)
            cur.execute(
                "INSERT INTO activity_summary "
                "(activity_id, athlete_id, start_time, sport, distance_m, duration_s) "
                "VALUES (%s, %s, %s, 'Run', %s, %s)",
                (
                    f"plan-history:{athlete_id}:{week}",
                    athlete_id,
                    datetime.combine(run_day, time(6), tzinfo=UTC),
                    30000.0 + (4 - week) * 1000,
                    10800,
                ),
            )
    conn.commit()


def seed_goal(conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, race_date: date) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO goals (goal_id, athlete_id, type, title, target_date, "
            "race_distance_m, race_target_time_s) "
            "VALUES (%s, %s, 'event', '目标比赛', %s, 42195, 14400)",
            (goal_id, athlete_id, race_date),
        )
    conn.commit()


def seed_existing_events(
    conn: psycopg.Connection,
    athlete_id: UUID,
    goal_id: UUID,
    today: date,
    preview_events: list[dict[str, object]],
) -> None:
    training_events = [event for event in preview_events if event["training_type"] != "race"]
    with conn.cursor() as cur:
        for index, event in enumerate(training_events[:3]):
            event_id = str(event["event_id"])
            status = "completed" if index == 2 else "planned"
            done = index == 2
            source = "manual" if index == 1 else "generator"
            edited = index == 1
            name = "运动员调整的训练" if edited else str(event["name"])
            cur.execute(
                "INSERT INTO training_calendar "
                "(event_id, athlete_id, start_time, category, sport_type, name, predicted_tss, "
                "predicted_distance_m, status, done, plan_goal_id, plan_source, athlete_edited) "
                "VALUES (%s, %s, %s, 'workout', 'run', %s, %s, %s, %s, %s, %s, %s, %s)",
                (
                    event_id,
                    athlete_id,
                    datetime.combine(date.fromisoformat(str(event["date"])), time(6), tzinfo=UTC),
                    name,
                    None,
                    event.get("predicted_distance_m"),
                    status,
                    done,
                    goal_id,
                    source,
                    edited,
                ),
            )
        cur.execute(
            "INSERT INTO training_calendar "
            "(event_id, athlete_id, start_time, category, status, done, plan_goal_id, plan_source) "
            "VALUES ('stale-plan', %s, %s, 'workout', 'planned', false, %s, 'generator'), "
            "('past-generated', %s, %s, 'workout', 'planned', false, %s, 'generator')",
            (
                athlete_id,
                datetime.combine(today + timedelta(days=58), time(6), tzinfo=UTC),
                goal_id,
                athlete_id,
                datetime.combine(today - timedelta(days=1), time(6), tzinfo=UTC),
                goal_id,
            ),
        )
    conn.commit()


def seed_phase(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, name: str, start_date: date
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO training_phases "
            "(athlete_id, goal_id, name, start_date, end_date, target_weekly_tss) "
            "VALUES (%s, %s, %s, %s, %s, 200)",
            (athlete_id, goal_id, name, start_date, start_date + timedelta(days=14)),
        )
    conn.commit()


def seed_existing_phases(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, today: date
) -> None:
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO training_phases "
            "(athlete_id, goal_id, name, start_date, end_date, target_weekly_tss) "
            "VALUES (%s, %s, %s, %s, %s, 200)",
            [
                (
                    athlete_id,
                    goal_id,
                    "past-phase",
                    today - timedelta(days=30),
                    today - timedelta(days=10),
                ),
                (
                    athlete_id,
                    goal_id,
                    "current-phase",
                    today - timedelta(days=7),
                    today + timedelta(days=7),
                ),
                (
                    athlete_id,
                    goal_id,
                    "future-phase",
                    today + timedelta(days=8),
                    today + timedelta(days=20),
                ),
            ],
        )
    conn.commit()


# The statements this helper counts with. A fixed statement per table keeps
# the SQL literal, with the owner bound as a parameter.
_COUNTED_TABLES = {
    "training_calendar": (
        "SELECT count(*) FROM training_calendar WHERE athlete_id = %s"
    ),
    "training_phases": "SELECT count(*) FROM training_phases WHERE goal_id = %s",
}


def count(conn: psycopg.Connection, table: str, record_id: UUID) -> int:
    query = _COUNTED_TABLES[table]
    with conn.cursor() as cur:
        cur.execute(query, (record_id,))
        row = cur.fetchone()
    assert row is not None, "count(*) 必然返回一行"
    return int(row[0])


def calendar_status(conn: psycopg.Connection, athlete_id: UUID, event_id: str) -> str | None:
    row = calendar_row(conn, athlete_id, event_id)
    return str(row[0]) if row else None


def calendar_row(
    conn: psycopg.Connection, athlete_id: UUID, event_id: str
) -> tuple[object, ...]:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT status, done, plan_source, athlete_edited, name FROM training_calendar "
            "WHERE athlete_id = %s AND event_id = %s",
            (athlete_id, event_id),
        )
        row = cur.fetchone()
        return row if row is not None else ()


def race_row(conn: psycopg.Connection, athlete_id: UUID, event_id: str) -> tuple[object, ...]:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT category, training_type, name, (start_time AT TIME ZONE 'UTC')::date "
            "FROM training_calendar WHERE athlete_id = %s AND event_id = %s",
            (athlete_id, event_id),
        )
        row = cur.fetchone()
    return row if row is not None else ()


def phase_row(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, name: str
) -> tuple[date, date] | None:
    """The dates of a phase, retired or not."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT start_date, end_date FROM training_phases "
            "WHERE athlete_id = %s AND goal_id = %s AND name = %s",
            (athlete_id, goal_id, name),
        )
        return cur.fetchone()


def phase_retired(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, name: str
) -> bool:
    """Whether a phase has left the plan.

    A retired phase keeps its row: a milestone may still point at it, so the
    plan cannot delete it. It is no longer part of the plan, though.
    """
    with conn.cursor() as cur:
        cur.execute(
            "SELECT retired_at IS NOT NULL FROM training_phases "
            "WHERE athlete_id = %s AND goal_id = %s AND name = %s",
            (athlete_id, goal_id, name),
        )
        row = cur.fetchone()
    return bool(row[0]) if row is not None else False


def phase_count(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID
) -> int:
    """How many phase rows the goal has, retired ones included."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM training_phases WHERE athlete_id = %s AND goal_id = %s",
            (athlete_id, goal_id),
        )
        row = cur.fetchone()
    assert row is not None, "count(*) 必然返回一行"
    return int(row[0])


def active_generated_count(conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID) -> int:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM training_calendar WHERE athlete_id = %s AND plan_goal_id = %s "
            "AND plan_source = 'generator' AND status = 'planned' AND done = false "
            "AND start_time > now()",
            (athlete_id, goal_id),
        )
        row = cur.fetchone()
        assert row is not None, "count(*) 必然返回一行"
        return int(row[0])


def count_future_phases(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, today: date
) -> int:
    """The phases that are still in force from today on."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM training_phases "
            "WHERE athlete_id = %s AND goal_id = %s AND start_date >= %s "
            "AND retired_at IS NULL",
            (athlete_id, goal_id, today),
        )
        row = cur.fetchone()
        assert row is not None, "count(*) 必然返回一行"
        return int(row[0])


def phase_name_count(conn: psycopg.Connection, athlete_id: UUID, name: str) -> int:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM training_phases WHERE athlete_id = %s AND name = %s",
            (athlete_id, name),
        )
        row = cur.fetchone()
        assert row is not None, "count(*) 必然返回一行"
        return int(row[0])


def delete_athlete(conn: psycopg.Connection, athlete_id: UUID) -> None:
    with conn.cursor() as cur:
        cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))
    conn.commit()
