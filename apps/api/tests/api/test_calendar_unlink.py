"""Verify update semantics through the calendar API and real repository."""

from datetime import UTC, datetime
from uuid import uuid4

import psycopg
import pytest
from httpx import ASGITransport, AsyncClient

from infrastructure.auth.models import Athlete
from main import app
from presentation.auth.deps import get_current_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_calendar_update_omitted_link_preserves_it_and_null_removes_it(
    db_conn: psycopg.Connection,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    athlete_id = uuid4()
    athlete = Athlete(athlete_id, f"calendar-unlink-{athlete_id}@example.test", "hash")
    event_id = f"unlink-{athlete_id.hex}"
    start = datetime(2026, 11, 20, 10, 0, tzinfo=UTC)
    monkeypatch.setattr(app, "dependency_overrides", {get_current_athlete: lambda: athlete})

    with db_conn.transaction():
        db_conn.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, %s)",
            (athlete_id, athlete.email, athlete.password_hash),
        )
        db_conn.execute(
            "INSERT INTO training_calendar (athlete_id, event_id, start_time, category, sport_type, "
            "linked_activity_id, done, status) VALUES (%s, %s, %s, 'workout', 'Run', %s, true, 'completed')",
            (athlete_id, event_id, start, "linked-run"),
        )
    path = f"/api/v1/calendar/{event_id}"
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            edited = await client.put(path, json={"name": "Tempo"})
            assert edited.status_code == 200
            assert edited.json()["linked_activity_id"] == "linked-run"

            unlinked = await client.put(
                path, json={"linked_activity_id": None, "done": False, "status": "planned"}
            )
            assert unlinked.status_code == 200
            assert unlinked.json()["linked_activity_id"] is None
            assert unlinked.json()["done"] is False
            assert unlinked.json()["status"] == "planned"

            listed = await client.get(
                "/api/v1/calendar", params={"from": "2026-11-19", "to": "2026-11-21"}
            )
            assert listed.status_code == 200
            assert (
                next(row for row in listed.json() if row["event_id"] == event_id)[
                    "linked_activity_id"
                ]
                is None
            )
    finally:
        with db_conn.transaction():
            db_conn.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))
