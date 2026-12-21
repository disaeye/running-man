"""Unit tests for Agent proxy cold-start wake retries."""

from __future__ import annotations

import httpx
import pytest

from presentation.agent import upstream


@pytest.mark.no_db
async def test_open_upstream_retries_connect_error_for_chat(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(upstream, "RETRY_DELAYS", (0.0, 0.0))
    attempts = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise httpx.ConnectError("agent sleeping")
        return httpx.Response(200, text="ok")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        async with upstream.open_upstream(
            client, "POST", "http://agent/v1/chat", b"{}", {}, upstream_path="chat"
        ) as response:
            assert response.status_code == 200
            assert attempts == 2


@pytest.mark.no_db
async def test_open_upstream_retries_502_for_safe_read_and_chat(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(upstream, "RETRY_DELAYS", (0.0, 0.0))
    attempts = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            return httpx.Response(502, text="bad gateway")
        return httpx.Response(200, json={"items": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        async with upstream.open_upstream(
            client, "GET", "http://agent/v1/sessions", b"", {}, upstream_path="sessions"
        ) as response:
            assert response.status_code == 200
            assert attempts == 2


@pytest.mark.no_db
async def test_open_upstream_does_not_retry_502_for_non_idempotent_patch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(upstream, "RETRY_DELAYS", (0.0, 0.0))
    attempts = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(502, text="bad gateway")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        async with upstream.open_upstream(
            client,
            "PATCH",
            "http://agent/v1/preferences",
            b"{}",
            {},
            upstream_path="preferences",
        ) as response:
            assert response.status_code == 502
            assert attempts == 1
