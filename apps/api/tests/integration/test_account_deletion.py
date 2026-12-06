"""Deleting an account removes every row it owned and nobody else's."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

import psycopg
import pytest
from psycopg import sql

from infrastructure.db.pool import open_pool
from infrastructure.repositories.account import AccountRepo

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _seed(conn: psycopg.Connection, athlete: UUID, tag: str) -> None:
    """One row in each table kind the account owns, including the goal tree that
    only cascades cleanly when ``milestones.phase_id`` cascades with its phase."""
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO goals (goal_id, athlete_id, type, title) VALUES (%s, %s, 'event', %s)",
            (uuid4(), athlete, f"Goal {tag}"),
        )
        cur.execute(
            "INSERT INTO training_phases (phase_id, goal_id, athlete_id, name, start_date, end_date) "
            "SELECT %s, goal_id, athlete_id, 'base', '2026-01-01', '2026-02-01' "
            "FROM goals WHERE athlete_id = %s",
            (uuid4(), athlete),
        )
        cur.execute(
            "INSERT INTO milestones (goal_id, phase_id, title, target_value, unit) "
            "SELECT goal_id, phase_id, '阶段跑量', 40, 'km' FROM training_phases "
            "WHERE athlete_id = %s",
            (athlete,),
        )
        cur.execute(
            "INSERT INTO workout_templates (athlete_id, name) VALUES (%s, %s)",
            (athlete, f"Tempo {tag}"),
        )
        cur.execute(
            "INSERT INTO zone_overrides (athlete_id, metric, zone, min_pct, max_pct) "
            "VALUES (%s, 'pace', 1, 0, 50)",
            (athlete,),
        )
        cur.execute(
            "INSERT INTO activity_summary (activity_id, athlete_id, start_time, sport) "
            "VALUES (%s, %s, %s, 'run')",
            (f"del-{tag}-{athlete}", athlete, datetime(2026, 1, 1, tzinfo=UTC)),
        )
        cur.execute(
            "INSERT INTO health_wellness (athlete_id, day, weight_manual) "
            "VALUES (%s, '2026-01-05', 70)",
            (athlete,),
        )
        cur.execute(
            "INSERT INTO athlete_thresholds (athlete_id, effective_from, lthr) "
            "VALUES (%s, '2026-01-01', 160)",
            (athlete,),
        )
        cur.execute(
            "INSERT INTO derived_dirty_ranges (athlete_id, scope) VALUES (%s, 'activity_load')",
            (athlete,),
        )
    conn.commit()


def _rows_left(conn: psycopg.Connection, athlete: UUID) -> dict[str, int]:
    """Rows still carrying the athlete's id, in every base table that has the column."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
              AND table_name IN (
                  SELECT table_name FROM information_schema.columns
                  WHERE column_name = 'athlete_id')
              AND table_name !~ '_[0-9]{4}_[0-9]{2}$'
            ORDER BY table_name
            """
        )
        tables = [str(row[0]) for row in cur.fetchall()]
        left: dict[str, int] = {}
        for table in tables:
            cur.execute(
                sql.SQL("SELECT count(*) FROM {} WHERE athlete_id::text = %s").format(
                    sql.Identifier(table)
                ),
                (str(athlete),),
            )
            row = cur.fetchone()
            assert row is not None
            count = int(row[0])
            if count:
                left[table] = count
    return left


async def test_deleting_an_account_leaves_nothing_behind(db_conn: psycopg.Connection) -> None:
    # An earlier suite may have closed the async pool; the use case opens it itself.
    await open_pool()
    owner, other = uuid4(), uuid4()
    with db_conn.cursor() as cur:
        for athlete in (owner, other):
            cur.execute(
                "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
                (athlete, f"del-{athlete}@example.test"),
            )
    db_conn.commit()
    _seed(db_conn, owner, "owner")
    _seed(db_conn, other, "other")

    assert await AccountRepo().delete(owner) is True

    assert _rows_left(db_conn, owner) == {}
    assert sum(_rows_left(db_conn, other).values()) == 8
    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM milestones m JOIN goals g ON g.goal_id = m.goal_id "
            "WHERE g.athlete_id = %s",
            (other,),
        )
        row = cur.fetchone()
        assert row is not None and int(row[0]) == 1  # the other account's milestone is untouched
    with db_conn.cursor() as cur:
        cur.execute("DELETE FROM athletes WHERE id = %s", (other,))
    db_conn.commit()
