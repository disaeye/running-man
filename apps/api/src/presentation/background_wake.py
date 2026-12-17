"""Wake in-process background workers after a write request finishes.

In cloud/free-tier mode the recompute worker and domain-event dispatcher run
event-driven (poll interval 0): no database polling while idle, so both the
app service and the Neon compute can sleep. A committed write in this process
is the signal that there is work again; this middleware sets it after the
final response body is sent. The scheduled cloud job drains anything created
by other processes (sync jobs, MCP tools).
"""

from __future__ import annotations

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from application.computation.queue_worker import wake_recompute_worker
from application.events.dispatcher import wake_domain_event_dispatcher

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


class BackgroundWakeMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") in _SAFE_METHODS:
            await self.app(scope, receive, send)
            return

        async def send_and_wake(message: Message) -> None:
            await send(message)
            if message["type"] == "http.response.body" and not message.get("more_body", False):
                wake_recompute_worker()
                wake_domain_event_dispatcher()

        await self.app(scope, receive, send_and_wake)


__all__ = ["BackgroundWakeMiddleware"]
