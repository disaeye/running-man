"""Record a domain event on the caller's connection, in the caller's transaction.

The contract (``contracts/agent/v1/events.yaml``, rendered into
``domain.generated.agent_events``) decides which fields each event carries.
Writing an event with the wrong shape fails here, at the write, instead of
surfacing later as an agent that silently ignores a malformed payload.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Final
from uuid import UUID

from psycopg import AsyncConnection, Connection
from psycopg.rows import DictRow

from domain.generated.agent_events import DOMAIN_EVENT_DEFINITIONS, DataClass, DomainEvent
from infrastructure.repositories.domain_events import DomainEventRepo

# The wellness columns readiness reads; a sync that wrote rows for these is
# the only wellness change worth waking the coach for.
READINESS_INPUT_FIELDS: Final[tuple[str, ...]] = ("sleep_secs", "resting_hr", "hrv")


def event_payload(event_type: DomainEvent, payload: Mapping[str, object]) -> str:
    """Validate ``payload`` against the contract and serialize it."""
    definition = DOMAIN_EVENT_DEFINITIONS[event_type.value]
    expected = set(definition["payload_fields"])
    missing = sorted(expected - set(payload))
    extra = sorted(set(payload) - expected)
    if missing:
        raise ValueError(f"{event_type.value} 缺少载荷字段：{', '.join(missing)}")
    if extra:
        raise ValueError(f"{event_type.value} 含未知载荷字段：{', '.join(extra)}")
    return json.dumps(payload, ensure_ascii=False, default=str)


def data_class_of(event_type: DomainEvent) -> str:
    return str(DOMAIN_EVENT_DEFINITIONS[event_type.value]["data_class"])


async def record_domain_event(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID | None,
    event_type: DomainEvent,
    payload: Mapping[str, object],
    *,
    subject_id: UUID | None = None,
) -> UUID:
    """Write one pending event; commits when the caller's connection does."""
    who = subject_id if subject_id is not None else athlete_id
    if who is None:
        raise ValueError("a domain event needs an athlete or an explicit subject")
    return await DomainEventRepo().record(
        conn,
        subject_id=who,
        event_type=event_type.value,
        payload=event_payload(event_type, payload),
        data_class=data_class_of(event_type),
        athlete_id=athlete_id,
    )


def record_domain_event_sync(
    conn: Connection,
    athlete_id: UUID,
    event_type: DomainEvent,
    payload: Mapping[str, object],
) -> UUID:
    """The sync-connection twin for code paths that still run on one."""
    return DomainEventRepo().record_sync(
        conn,
        subject_id=athlete_id,
        event_type=event_type.value,
        payload=event_payload(event_type, payload),
        data_class=data_class_of(event_type),
        athlete_id=athlete_id,
    )


__all__ = [
    "READINESS_INPUT_FIELDS",
    "DataClass",
    "DomainEvent",
    "data_class_of",
    "event_payload",
    "record_domain_event",
    "record_domain_event_sync",
]
