"""The dispatcher's own HTTP client: loopback only, and closed on shutdown.

The agent listens on 127.0.0.1. Outbound integrations put ``HTTP_PROXY`` /
``ALL_PROXY`` in the container environment, so a client that honours the
environment would route the agent hop through a proxy. ``NO_PROXY`` hides that
today; these tests pin the actual fix.
"""

from __future__ import annotations

import anyio
import httpx
import pytest

from application.events.dispatcher import DomainEventDispatcher

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

URL = "http://127.0.0.1:31005/internal/events"


def _accept(_request: httpx.Request) -> httpx.Response:
    return httpx.Response(202)


async def test_the_owned_client_ignores_proxy_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("ALL_PROXY", "http://127.0.0.1:1")
    monkeypatch.delenv("NO_PROXY", raising=False)
    dispatcher = DomainEventDispatcher(url=URL, secret="s")

    async with dispatcher._new_client() as client:
        assert client.trust_env is False


async def test_run_closes_the_client_it_created_when_cancelled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dispatcher = DomainEventDispatcher(url=URL, secret="s")
    created: list[httpx.AsyncClient] = []

    def recording_client() -> httpx.AsyncClient:
        client = httpx.AsyncClient(transport=httpx.MockTransport(_accept))
        created.append(client)
        return client

    posted = anyio.Event()

    async def post_once(limit: int = 50) -> int:
        response = await dispatcher._post(b"{}", "event-1")
        assert response.status_code == 202
        posted.set()
        return 0

    monkeypatch.setattr(dispatcher, "_new_client", recording_client)
    monkeypatch.setattr(dispatcher, "dispatch_once", post_once)

    async with anyio.create_task_group() as task_group:
        await task_group.start(dispatcher.run)
        with anyio.fail_after(2):
            await posted.wait()
        task_group.cancel_scope.cancel()

    assert len(created) == 1
    assert created[0].is_closed
    assert dispatcher._client is None
    assert dispatcher._owned_client is None


async def test_an_injected_client_is_left_to_its_owner() -> None:
    async with httpx.AsyncClient(transport=httpx.MockTransport(_accept)) as injected:
        dispatcher = DomainEventDispatcher(url=URL, secret="s", client=injected)

        _ = await dispatcher._post(b"{}", "event-1")
        await dispatcher.aclose()

        assert not injected.is_closed
        assert dispatcher._client is injected
