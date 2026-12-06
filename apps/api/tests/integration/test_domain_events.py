"""The outbox: domain events are written with the change they describe, delivered at least once."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import httpx
import psycopg
import pytest

from application.events.dispatcher import DomainEventDispatcher
from application.events.outbox import record_domain_event, record_domain_event_sync
from application.plan.draft_changes import CancelChange
from application.plan.draft_commit import BaselineRow, commit_plan_draft
from domain.generated.agent_events import DataClass, DomainEvent
from infrastructure.auth.models import Athlete
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.account import AccountRepo
from tests.integration.draft_helpers import seed_session
from tests.integration.plan_generation_helpers import delete_athlete, seed_athlete, seed_goal

pytestmark = [pytest.mark.no_db, pytest.mark.usefixtures("clean_outbox")]  # asyncio auto, session loop

TODAY = date(2026, 6, 10)


@pytest.fixture
def clean_outbox(db_conn: psycopg.Connection) -> Iterator[None]:
    """``claim_due`` is global: every count starts from an empty outbox."""
    with db_conn.cursor() as cur:
        cur.execute("DELETE FROM domain_events")
    db_conn.commit()
    yield


@pytest.fixture
def athlete_row(db_conn: psycopg.Connection) -> Iterator[UUID]:
    """An athlete for the sync test, cleaned up by the test itself."""
    athlete_id = uuid4()
    seed_athlete(db_conn, Athlete(athlete_id, f"ev-{athlete_id}@example.com", "hash", timezone="UTC"))
    try:
        yield athlete_id
    finally:
        delete_athlete(db_conn, athlete_id)


@pytest.fixture
async def athlete(db_conn: psycopg.Connection) -> AsyncIterator[UUID]:
    athlete_id = uuid4()
    seed_athlete(db_conn, Athlete(athlete_id, f"ev-{athlete_id}@example.com", "hash", timezone="UTC"))
    await open_pool()
    try:
        yield athlete_id
    finally:
        delete_athlete(db_conn, athlete_id)


def _rows(db_conn: psycopg.Connection, athlete_id: UUID) -> list[dict[str, object]]:
    with db_conn.cursor() as cur:
        cur.execute(
            "SELECT event_id, athlete_id, subject_id, event_type, payload, data_class, status, "
            "attempts, last_error FROM domain_events WHERE athlete_id = %s OR subject_id = %s "
            "ORDER BY created_at",
            (athlete_id, athlete_id),
        )
        names = [column.name for column in cur.description or []]
        return [dict(zip(names, row, strict=True)) for row in cur.fetchall()]


async def test_record_writes_a_pending_row_with_the_contract_data_class(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    async with get_pool().connection() as conn:
        event_id = await record_domain_event(
            conn, athlete, DomainEvent.WORKOUT_SYNCED, {"activity_ids": [], "trigger": "sync"}
        )
        await conn.commit()

    rows = _rows(db_conn, athlete)
    assert len(rows) == 1
    assert rows[0]["event_id"] == event_id
    assert rows[0]["event_type"] == "workout_synced"
    assert rows[0]["data_class"] == DataClass.ATHLETE_FACT
    assert rows[0]["status"] == "pending"
    assert rows[0]["subject_id"] == athlete


async def test_payload_is_checked_against_the_contract() -> None:
    async with get_pool().connection() as conn:
        with pytest.raises(ValueError, match="activity_ids"):
            await record_domain_event(conn, uuid4(), DomainEvent.WORKOUT_SYNCED, {"trigger": "sync"})
        with pytest.raises(ValueError, match="surprise"):
            await record_domain_event(
                conn, uuid4(), DomainEvent.WORKOUT_SYNCED, {"activity_ids": [], "trigger": "t", "surprise": 1}
            )
        await conn.rollback()


def test_sync_record_writes_the_same_shape(db_conn: psycopg.Connection, athlete_row: UUID) -> None:
    event_id = record_domain_event_sync(
        db_conn, athlete_row, DomainEvent.WELLNESS_UPDATED, {"day": TODAY.isoformat(), "fields": ["hrv"]}
    )
    db_conn.commit()

    rows = _rows(db_conn, athlete_row)
    assert rows[0]["event_id"] == event_id
    assert rows[0]["data_class"] == DataClass.ATHLETE_WELLNESS
    payload = rows[0]["payload"]
    parsed = json.loads(payload) if isinstance(payload, str) else payload
    assert parsed == {"day": "2026-06-10", "fields": ["hrv"]}


async def test_dispatcher_delivers_signs_and_marks(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(202)

    dispatcher = DomainEventDispatcher(
        url="http://agent.test/internal/events",
        secret="events-secret",
        client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    async with get_pool().connection() as conn:
        event_id = await record_domain_event(conn, athlete, DomainEvent.PLAN_COMMITTED, {"draft_id": str(uuid4()), "revision_id": str(uuid4())})
        await conn.commit()
    assert await dispatcher.dispatch_once() == 1
    assert await dispatcher.dispatch_once() == 0  # nothing pending

    rows = _rows(db_conn, athlete)
    assert rows[0]["status"] == "delivered" and rows[0]["attempts"] == 1
    body = json.loads(seen[0].content)
    assert body["event_id"] == str(event_id)
    assert body["event_type"] == "plan_committed"
    assert seen[0].headers["X-Event-Id"] == str(event_id)
    assert seen[0].headers["X-Signature"] == dispatcher.signature(seen[0].content)


async def test_a_failed_delivery_backs_off_and_gives_up(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    attempts = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(503)

    dispatcher = DomainEventDispatcher(
        url="http://agent.test/internal/events",
        secret="events-secret",
        client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
        max_attempts=3,
    )
    async with get_pool().connection() as conn:
        await record_domain_event(conn, athlete, DomainEvent.NOTIFICATION_RAISED, {"rule_type": "recovery_risk", "severity": "warning", "day": TODAY.isoformat()})
        await conn.commit()
    for _ in range(3):
        await dispatcher.dispatch_once()
        with db_conn.cursor() as cur:  # the backoff is real; make the next attempt due now
            cur.execute(
                "UPDATE domain_events SET next_attempt_at = now() WHERE athlete_id = %s", (athlete,)
            )
        db_conn.commit()

    rows = _rows(db_conn, athlete)
    assert rows[0]["status"] == "failed"
    assert rows[0]["attempts"] == 3
    assert attempts == 3
    assert "503" in str(rows[0]["last_error"])


async def test_a_delivered_account_deleted_event_is_removed_not_kept(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    dispatcher = DomainEventDispatcher(
        url="http://agent.test/internal/events",
        secret="events-secret",
        client=httpx.AsyncClient(transport=httpx.MockTransport(lambda _r: httpx.Response(202))),
    )
    async with get_pool().connection() as conn:
        await record_domain_event(conn, None, DomainEvent.ACCOUNT_DELETED, {}, subject_id=athlete)
        await conn.commit()
    await dispatcher.dispatch_once()

    assert _rows(db_conn, athlete) == []


async def test_deleting_the_account_cascades_pending_events_and_records_the_deletion(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    async with get_pool().connection() as conn:
        await record_domain_event(conn, athlete, DomainEvent.WORKOUT_SYNCED, {"activity_ids": [], "trigger": "t"})
        await conn.commit()
    assert await AccountRepo().delete(athlete) is True

    rows = _rows(db_conn, athlete)
    assert [(r["event_type"], r["athlete_id"]) for r in rows] == [("account_deleted", None)]


async def test_a_proposed_adjustment_records_an_event_in_the_same_transaction(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    goal_id = uuid4()
    seed_goal(db_conn, athlete, goal_id, TODAY + timedelta(days=40))
    tomorrow = datetime.now(UTC).date() + timedelta(days=1)
    event_id = f"adj-{athlete}"
    seed_session(db_conn, athlete, goal_id, event_id, tomorrow, "easy", 8000)
    with db_conn.cursor() as cur:
        cur.execute(
            "INSERT INTO health_wellness (athlete_id, day, hrv) VALUES (%s, %s, 40), (%s, %s, 100)",
            (athlete, datetime.now(UTC).date(), athlete, datetime.now(UTC).date() - timedelta(days=1)),
        )
    db_conn.commit()
    from application.plan.adjustment_pipeline import maybe_detect_adjustments

    created = await maybe_detect_adjustments(athlete)

    assert created == 1
    rows = _rows(db_conn, athlete)
    assert [r["event_type"] for r in rows] == ["plan_adjustment_proposed"]
    payload = rows[0]["payload"]
    parsed = json.loads(payload) if isinstance(payload, str) else payload
    assert isinstance(parsed, dict)
    assert parsed["event_id"] == event_id
    assert parsed["triggers"] == ["hrv_drop"]


async def test_a_committed_draft_records_plan_committed(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    goal_id = uuid4()
    seed_goal(db_conn, athlete, goal_id, TODAY + timedelta(days=40))
    seed_session(db_conn, athlete, goal_id, f"pc-{athlete}", TODAY + timedelta(days=8), "easy", 8000)
    draft_id = uuid4()
    async with get_pool().connection() as conn:
        baseline = await BaselineRow.capture(conn, athlete, [f"pc-{athlete}"])
        receipt = await commit_plan_draft(
            conn, athlete, goal_id, draft_id, [CancelChange(f"pc-{athlete}")], baseline, target_day=TODAY
        )

    rows = _rows(db_conn, athlete)
    assert rows[0]["event_type"] == "plan_committed"
    payload = rows[0]["payload"]
    parsed = json.loads(payload) if isinstance(payload, str) else payload
    assert parsed == {"draft_id": str(draft_id), "revision_id": str(receipt.revision_id)}


async def test_a_fired_notification_records_an_event(
    db_conn: psycopg.Connection, athlete: UUID
) -> None:
    from application.notifications.rules import check_sync_failure

    with db_conn.cursor() as cur:  # a connected source whose last sync failed
        cur.execute(
            "INSERT INTO user_integrations (athlete_id, source, connected, last_sync_status, last_sync_error) "
            "VALUES (%s, 'intervals_icu', true, 'failed', 'upstream 500')",
            (athlete,),
        )
    db_conn.commit()
    async with get_pool().connection() as conn:
        result = await check_sync_failure(athlete, conn, TODAY)

    assert result is not None
    assert [r["event_type"] for r in _rows(db_conn, athlete)] == ["notification_raised"]
