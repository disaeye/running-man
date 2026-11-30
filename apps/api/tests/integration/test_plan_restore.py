"""Plan generation and restoration: what the athlete's own actions survive.

Three rules are pinned here, because they are the ones the old code broke:

* a session the athlete deleted is not brought back by the next generation,
  and the preview says so — the previewed count and the written count agree;
* a phase a milestone points at is retired, never deleted;
* a plan revision and the plan it describes are written in one transaction, so
  a failure cannot leave a version that records a plan nobody has.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from httpx import ASGITransport, AsyncClient

from infrastructure.auth.models import Athlete
from main import app
from presentation.auth.deps import get_current_athlete
from tests.integration.plan_generation_helpers import (
    calendar_status,
    delete_athlete,
    phase_count,
    phase_retired,
    seed_athlete,
    seed_goal,
    seed_run_history,
)

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_a_deleted_session_is_not_brought_back_by_the_next_generation(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id = uuid4()
    goal_id = uuid4()
    today = datetime.now(UTC).date()
    athlete = Athlete(athlete_id, f"restore-{athlete_id}@example.com", "hash", timezone="UTC")
    seed_athlete(db_conn, athlete)
    _ensure_activity_schema(db_conn)
    seed_run_history(db_conn, athlete_id, today)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=56))
    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            preview = await _preview_plan(client, goal_id)
            await _generate_plan(client, goal_id)

            target = str(preview["events"][0]["event_id"])
            deleted = await client.delete(f"/api/v1/calendar/{target}")
            assert deleted.status_code == 204
            assert calendar_status(db_conn, athlete_id, target) == "deleted"

            regenerated = await _generate_plan(client, goal_id)
            # 预览报告这节课被保留（保持删除），写入数量与预览一致。
            assert any(item["date"] for item in regenerated["preserved"])
            assert regenerated["events_created"] == len(preview["events"]) - 1
            # 运动员删掉的课没有回来。
            assert calendar_status(db_conn, athlete_id, target) == "deleted"
    finally:
        app.dependency_overrides.pop(get_current_athlete, None)
        delete_athlete(db_conn, athlete_id)


async def test_a_deleted_session_can_be_restored_through_its_own_endpoint(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id = uuid4()
    goal_id = uuid4()
    today = datetime.now(UTC).date()
    athlete = Athlete(athlete_id, f"undo-{athlete_id}@example.com", "hash", timezone="UTC")
    seed_athlete(db_conn, athlete)
    _ensure_activity_schema(db_conn)
    seed_run_history(db_conn, athlete_id, today)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=56))
    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            preview = await _preview_plan(client, goal_id)
            await _generate_plan(client, goal_id)
            target = str(preview["events"][0]["event_id"])
            await client.delete(f"/api/v1/calendar/{target}")

            restored = await client.post(f"/api/v1/calendar/{target}/restore")
            assert restored.status_code == 200
            assert restored.json()["event_id"] == target
            assert calendar_status(db_conn, athlete_id, target) == "planned"
    finally:
        app.dependency_overrides.pop(get_current_athlete, None)
        delete_athlete(db_conn, athlete_id)


async def test_a_phase_a_milestone_points_at_is_retired_not_deleted(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id = uuid4()
    goal_id = uuid4()
    today = datetime.now(UTC).date()
    athlete = Athlete(athlete_id, f"phase-{athlete_id}@example.com", "hash", timezone="UTC")
    seed_athlete(db_conn, athlete)
    _ensure_activity_schema(db_conn)
    seed_run_history(db_conn, athlete_id, today)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=56))
    _seed_phase_with_milestone(db_conn, athlete_id, goal_id, today + timedelta(days=10))
    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            await _generate_plan(client, goal_id)
            # 阶段退出计划，但行还在：里程碑仍指着它。
            assert phase_retired(db_conn, athlete_id, goal_id, "future-phase") is True
            assert phase_count(db_conn, athlete_id, goal_id) >= 1
            with db_conn.cursor() as cur:
                cur.execute(
                    "SELECT m.phase_id IS NOT NULL FROM milestones m WHERE m.goal_id = %s",
                    (goal_id,),
                )
                row = cur.fetchone()
                assert row is not None
                assert row[0] is True
    finally:
        app.dependency_overrides.pop(get_current_athlete, None)
        delete_athlete(db_conn, athlete_id)


async def test_a_failed_generation_leaves_no_revision(
    db_conn: psycopg.Connection,
) -> None:
    """版本快照与课表写入同事务：失败时不留下「记录了却没落地」的版本。"""
    athlete_id = uuid4()
    goal_id = uuid4()
    today = datetime.now(UTC).date()
    athlete = Athlete(athlete_id, f"atomic-{athlete_id}@example.com", "hash", timezone="UTC")
    seed_athlete(db_conn, athlete)
    _ensure_activity_schema(db_conn)
    seed_run_history(db_conn, athlete_id, today)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=56))
    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            with pytest.MonkeyPatch.context() as patcher:
                from application.plan import generator_service

                async def _boom(*_args: object, **_kwargs: object) -> int:
                    raise RuntimeError("write failed")

                patcher.setattr(generator_service, "insert_events", _boom)
                # 失败被应用的错误层接住，返回 500；关键在于没有留下版本。
                failed = await client.post(
                    "/api/v1/plan/generate", json={"goal_id": str(goal_id)}
                )
                assert failed.status_code == 500

            with db_conn.cursor() as cur:
                cur.execute(
                    "SELECT count(*) FROM plan_revisions WHERE athlete_id = %s AND goal_id = %s",
                    (athlete_id, goal_id),
                )
                row = cur.fetchone()
                assert row is not None
                assert int(row[0]) == 0
    finally:
        app.dependency_overrides.pop(get_current_athlete, None)
        delete_athlete(db_conn, athlete_id)


async def _preview_plan(client: AsyncClient, goal_id: object) -> Any:
    response = await client.post(
        "/api/v1/plan/generate?dry_run=true",
        json={"goal_id": str(goal_id)},
    )
    assert response.status_code == 200, response.text
    preview: Any = response.json()
    assert preview["events"]
    return preview


async def _generate_plan(client: AsyncClient, goal_id: object) -> Any:
    response = await client.post("/api/v1/plan/generate", json={"goal_id": str(goal_id)})
    assert response.status_code == 200, response.text
    return response.json()


def _seed_phase_with_milestone(
    conn: psycopg.Connection, athlete_id: UUID, goal_id: UUID, start: date
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO training_phases "
            "(athlete_id, goal_id, name, start_date, end_date, target_weekly_tss) "
            "VALUES (%s, %s, 'future-phase', %s, %s, 200) RETURNING phase_id",
            (athlete_id, goal_id, start, start + timedelta(days=12)),
        )
        phase_row = cur.fetchone()
        assert phase_row is not None
        phase_id = phase_row[0]
        cur.execute(
            "INSERT INTO milestones (goal_id, phase_id, title, target_value, unit) "
            "VALUES (%s, %s, '阶段跑量', 40, 'km')",
            (goal_id, phase_id),
        )
    conn.commit()


def _ensure_activity_schema(conn: psycopg.Connection) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "CREATE TABLE IF NOT EXISTS plan_revisions ("
            "revision_id UUID PRIMARY KEY DEFAULT gen_random_uuid(), "
            "athlete_id UUID NOT NULL, goal_id UUID NOT NULL, reason VARCHAR NOT NULL, "
            "events JSONB NOT NULL, phases JSONB NOT NULL, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now())"
        )
        cur.execute("ALTER TABLE training_calendar ADD COLUMN IF NOT EXISTS revision_id UUID")
        cur.execute("ALTER TABLE training_calendar ADD COLUMN IF NOT EXISTS deleted_by TEXT")
        cur.execute(
            "ALTER TABLE training_phases ADD COLUMN IF NOT EXISTS retired_at TIMESTAMPTZ"
        )
        cur.execute(
            "ALTER TABLE activity_summary ADD COLUMN IF NOT EXISTS "
            "is_race BOOLEAN NOT NULL DEFAULT false;"
            "ALTER TABLE activity_summary ADD COLUMN IF NOT EXISTS "
            "is_ignored BOOLEAN NOT NULL DEFAULT false;"
            "ALTER TABLE activity_summary ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;"
            "ALTER TABLE activity_summary ADD COLUMN IF NOT EXISTS ignored_at TIMESTAMPTZ;"
            "INSERT INTO sport_definitions (sport_key, display_name, family) "
            "VALUES ('run', 'Run', 'running') ON CONFLICT DO NOTHING;"
            "INSERT INTO sport_definitions (sport_key, display_name, family) "
            "VALUES ('Run', 'Run', 'running') ON CONFLICT DO NOTHING"
        )
        cur.execute("DROP VIEW IF EXISTS activity_compute")
        cur.execute(
            "CREATE VIEW activity_compute AS SELECT * FROM activity_summary "
            "WHERE deleted_at IS NULL AND ignored_at IS NULL"
        )
    conn.commit()
