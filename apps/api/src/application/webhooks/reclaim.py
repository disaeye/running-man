"""A webhook delivery is claimed, and stays claimable until it has been handled.

The route records a delivery and asks for everything that should run now: the
delivery itself when it is new or still pending, plus the athlete's earlier
deliveries that were never completed. Handling that fails, or that finds a
sync already running, leaves the delivery pending for the next claim.
"""

from __future__ import annotations

import logging
from typing import Protocol
from uuid import UUID

from infrastructure.webhooks.repo import WebhookEventStore
from presentation.webhooks.schemas import WebhookPayload, event_key

logger = logging.getLogger(__name__)

Delivery = tuple[str, WebhookPayload, UUID | None]


class DeliveryHandler(Protocol):
    async def handle(self, payload: WebhookPayload, athlete_id: UUID | None = None) -> None: ...


async def claim_deliveries(
    store: WebhookEventStore, payload: WebhookPayload, athlete_id: UUID | None
) -> list[Delivery]:
    """Record one delivery and return every delivery that should run now."""
    key = event_key(payload)
    owner = str(athlete_id) if athlete_id is not None else None
    if not await store.insert_once(key, payload.type, owner, _stored(payload)):
        return []
    earlier = [
        (str(row["event_key"]), _restored(row["payload"]), athlete_id)
        for row in await store.pending_for(owner)
        if str(row["event_key"]) != key
    ]
    return [(key, payload, athlete_id), *earlier]


async def run_delivery(
    store: WebhookEventStore,
    handler: DeliveryHandler,
    event_key: str,
    payload: WebhookPayload,
    athlete_id: UUID | None,
) -> None:
    """Handle one delivery. Only a handled delivery stops being claimable."""
    try:
        await handler.handle(payload, athlete_id)
    except Exception as error:
        logger.warning("webhook %s 未处理完成，等待重领：%s", event_key, error)
        return
    await store.mark_done(event_key)


def _stored(payload: WebhookPayload) -> dict[str, object]:
    # The secret authenticated the request; it is not needed to handle it again.
    return payload.model_dump(mode="json", exclude={"secret"})


def _restored(data: object) -> WebhookPayload:
    fields = data if isinstance(data, dict) else {}
    return WebhookPayload.model_validate({**fields, "secret": ""})
