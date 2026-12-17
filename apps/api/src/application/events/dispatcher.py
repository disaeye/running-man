"""Hand pending domain events to the agent: at least once, with backoff.

Runs inside the API's lifespan task group next to the recompute worker. It
stays idle until ``AGENT_INTERNAL_URL`` and ``AGENT_EVENTS_SECRET`` are set,
so deploying the outbox ahead of the agent changes nothing for the athlete.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

import anyio
import httpx
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.db.pool import get_pool
from infrastructure.events.settings import settings
from infrastructure.repositories.domain_events import DomainEventRepo

logger = logging.getLogger(__name__)

BATCH_SIZE = 50
IDLE_SLEEP_SECONDS = 5.0
BACKOFF_BASE = timedelta(seconds=60)
DEFAULT_MAX_ATTEMPTS = 20
MAX_ERROR_LENGTH = 500
HTTP_OK_MIN = 200
HTTP_OK_EXCLUSIVE = 300


def event_body(event: DictRow) -> bytes:
    """The wire shape of one outbox row."""
    payload = event["payload"]
    if isinstance(payload, str):
        payload = json.loads(payload)
    created_at = event["created_at"]
    if not isinstance(created_at, datetime):
        raise TypeError("domain_events.created_at must be a datetime")
    athlete_id = event["athlete_id"]
    return json.dumps(
        {
            "event_id": str(event["event_id"]),
            "athlete_id": None if athlete_id is None else str(athlete_id),
            "subject_id": str(event["subject_id"]),
            "event_type": event["event_type"],
            "data_class": event["data_class"],
            "payload": payload,
            "created_at": created_at.isoformat(),
        },
        ensure_ascii=False,
    ).encode("utf-8")


class DomainEventDispatcher:
    def __init__(
        self,
        *,
        url: str | None,
        secret: str | None,
        client: httpx.AsyncClient | None = None,
        max_attempts: int = DEFAULT_MAX_ATTEMPTS,
        timeout: float = 5.0,
        poll_interval_seconds: float = IDLE_SLEEP_SECONDS,
    ) -> None:
        self.url = (url or "").strip()
        self.secret = (secret or "").strip()
        self.max_attempts = max_attempts
        self.timeout = timeout
        self.poll_interval_seconds = max(0.0, poll_interval_seconds)
        self._client = client
        self._owned_client: httpx.AsyncClient | None = None
        self._wake_event: asyncio.Event | None = None
        self._wake_requested = False

    def wake(self) -> None:
        """Signal an event-driven dispatcher (poll interval 0) to run now."""
        self._wake_requested = True
        event = self._wake_event
        if event is not None:
            event.set()

    async def _idle(self) -> None:
        if self.poll_interval_seconds > 0:
            await anyio.sleep(self.poll_interval_seconds)
            return
        event = self._wake_event
        if event is None:
            await anyio.sleep(IDLE_SLEEP_SECONDS)
            return
        if self._wake_requested:
            self._wake_requested = False
            event.clear()
            return
        await event.wait()
        event.clear()
        self._wake_requested = False

    @property
    def deliverable(self) -> bool:
        """False until an agent endpoint and secret are configured."""
        return bool(self.url and self.secret)

    def signature(self, body: bytes) -> str:
        return hmac.new(self.secret.encode("utf-8"), body, hashlib.sha256).hexdigest()

    async def dispatch_once(self, limit: int = BATCH_SIZE) -> int:
        """Deliver up to ``limit`` due events; returns how many were accepted."""
        if not self.deliverable:
            return 0
        delivered = 0
        async with get_pool().connection() as conn:
            for event in await DomainEventRepo().claim_due(conn, limit):
                delivered += await self._deliver(conn, event)
            await conn.commit()
        return delivered

    async def _deliver(self, conn: AsyncConnection[DictRow], event: DictRow) -> int:
        body = event_body(event)
        try:
            response = await self._post(body, str(event["event_id"]))
            accepted = HTTP_OK_MIN <= response.status_code < HTTP_OK_EXCLUSIVE
            detail = "" if accepted else f"HTTP {response.status_code}"
        except httpx.HTTPError as error:
            accepted, detail = False, f"{type(error).__name__}: {error}"
        repo = DomainEventRepo()
        if accepted:
            await repo.mark_delivered(conn, event)
            return 1
        attempts = int(event["attempts"]) + 1
        retry_at = self._retry_at(attempts)
        await repo.mark_failed(
            conn,
            UUID(str(event["event_id"])),
            error=detail[:MAX_ERROR_LENGTH],
            attempts=attempts,
            retry_at=retry_at,
        )
        return 0

    def _retry_at(self, attempts: int) -> datetime | None:
        """When to try again, or ``None`` once the attempts are used up."""
        if attempts >= self.max_attempts:
            return None
        return datetime.now(UTC) + BACKOFF_BASE * (2 ** (attempts - 1))

    def _new_client(self) -> httpx.AsyncClient:
        """The client this dispatcher owns.

        ``trust_env=False`` is deliberate: the agent lives on loopback, and a
        ``HTTP_PROXY``/``ALL_PROXY`` in the container environment (present for
        outbound integrations) must not capture that hop. ``NO_PROXY`` covers it
        today, but only as long as every deployment remembers to set it.
        """
        return httpx.AsyncClient(timeout=self.timeout, trust_env=False)

    async def _post(self, body: bytes, event_id: str) -> httpx.Response:
        headers = {
            "Content-Type": "application/json",
            "X-Event-Id": event_id,
            "X-Signature": self.signature(body),
        }
        if self._client is None:
            self._owned_client = self._owned_client or self._new_client()
            self._client = self._owned_client
        return await self._client.post(self.url, content=body, headers=headers)

    async def aclose(self) -> None:
        """Release the client this dispatcher created; an injected one stays open."""
        if self._owned_client is None:
            return
        if self._client is self._owned_client:
            self._client = None
        owned, self._owned_client = self._owned_client, None
        # Closing awaits; without a shield the task group's cancellation would
        # interrupt the pool shutdown and leak the connections it holds.
        with anyio.CancelScope(shield=True):
            await owned.aclose()

    async def run(
        self, task_status: anyio.abc.TaskStatus[None] = anyio.TASK_STATUS_IGNORED
    ) -> None:
        """Task-group entry: deliver until the group is cancelled, then close the client."""
        self._wake_event = asyncio.Event()
        task_status.started()
        try:
            while True:
                try:
                    delivered = await self.dispatch_once()
                except Exception:
                    logger.exception("领域事件分发失败")
                    delivered = 0
                if delivered >= BATCH_SIZE:
                    continue
                await self._idle()
        finally:
            self._wake_event = None
            self._wake_requested = False
            await self.aclose()


_active_dispatcher: dict[str, DomainEventDispatcher | None] = {"instance": None}


def dispatcher_from_settings() -> DomainEventDispatcher:
    return DomainEventDispatcher(
        url=settings.agent_internal_url,
        secret=settings.agent_events_secret,
        poll_interval_seconds=settings.event_dispatch_poll_interval_seconds,
    )


def wake_domain_event_dispatcher() -> None:
    dispatcher = _active_dispatcher["instance"]
    if dispatcher is not None:
        dispatcher.wake()


async def start_domain_event_dispatcher(task_group: anyio.abc.TaskGroup) -> None:
    dispatcher = dispatcher_from_settings()

    async def _run(
        task_status: anyio.abc.TaskStatus[None] = anyio.TASK_STATUS_IGNORED,
    ) -> None:
        try:
            await dispatcher.run(task_status)
        finally:
            if _active_dispatcher["instance"] is dispatcher:
                _active_dispatcher["instance"] = None

    _active_dispatcher["instance"] = dispatcher
    await task_group.start(_run)
