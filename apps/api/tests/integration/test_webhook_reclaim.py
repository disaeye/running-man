"""A webhook delivery stays claimable until it has been handled."""

from __future__ import annotations

from uuid import UUID, uuid4

import psycopg
import pytest

from application.webhooks.reclaim import Delivery, claim_deliveries, run_delivery
from infrastructure.db.pool import get_pool
from infrastructure.webhooks.repo import WebhookEventStore
from presentation.webhooks.schemas import WebhookPayload, event_key

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _payload(n: int, tag: str) -> WebhookPayload:
    # The event key is the primary key, so every run has to use its own.
    return WebhookPayload(
        secret="s",
        type="ACTIVITY_UPLOADED",
        timestamp=f"2026-06-16T00:00:0{n}Z",
        athlete_id="i1",
        activity_id=f"a{n}-{tag}",
    )


class _Handler:
    """Handles deliveries, refusing the ones whose sync is still running."""

    def __init__(self, busy: set[str] | None = None) -> None:
        self.busy = busy or set()
        self.handled: list[str] = []

    async def handle(self, payload: WebhookPayload, athlete_id: UUID | None = None) -> None:
        if payload.activity_id in self.busy:
            raise RuntimeError("sync already running")
        self.handled.append(str(payload.activity_id))


def _seed(conn: psycopg.Connection) -> UUID:
    athlete_id = uuid4()
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (athlete_id, f"reclaim-{athlete_id}@example.test"),
        )
    conn.commit()
    return athlete_id


async def _statuses(athlete_id: UUID) -> dict[str, str]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT event_key, status FROM webhook_events WHERE athlete_id::text = %s",
            (str(athlete_id),),
        )
        return {str(row["event_key"]): str(row["status"]) for row in await cur.fetchall()}


async def _run(
    store: WebhookEventStore, handler: _Handler, deliveries: list[Delivery]
) -> None:
    for key, delivery, owner in deliveries:
        await run_delivery(store, handler, key, delivery, owner)


async def test_a_failed_delivery_is_claimed_again_by_the_next_one(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id, other = _seed(db_conn), _seed(db_conn)
    first, second = _payload(1, str(athlete_id)), _payload(2, str(athlete_id))
    first_id, second_id = str(first.activity_id), str(second.activity_id)
    store, handler = WebhookEventStore(), _Handler(busy={first_id})

    # The first delivery finds a sync running: it stays pending, not consumed.
    deliveries = await claim_deliveries(store, first, athlete_id)
    assert [str(d.activity_id) for _, d, _ in deliveries] == [first_id]
    await _run(store, handler, deliveries)
    assert handler.handled == []
    assert await _statuses(athlete_id) == {event_key(first): "pending"}

    # The next delivery for the athlete brings the pending one along.
    handler.busy.clear()
    deliveries = await claim_deliveries(store, second, athlete_id)
    assert [str(d.activity_id) for _, d, _ in deliveries] == [second_id, first_id]
    await _run(store, handler, deliveries)
    assert sorted(handler.handled) == [first_id, second_id]
    assert await _statuses(athlete_id) == {
        event_key(first): "done",
        event_key(second): "done",
    }

    # A handled delivery is not claimed again by a repeated delivery.
    assert await claim_deliveries(store, first, athlete_id) == []
    assert handler.handled.count(first_id) == 1
    # Another athlete's deliveries are untouched.
    assert await _statuses(other) == {}
    with db_conn.cursor() as cur:
        cur.execute(
            "DELETE FROM webhook_events WHERE athlete_id::text IN (%s, %s)",
            (str(athlete_id), str(other)),
        )
        cur.execute("DELETE FROM athletes WHERE id = ANY(%s)", ([athlete_id, other],))
    db_conn.commit()
