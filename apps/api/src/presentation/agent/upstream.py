"""Wake-aware upstream transport helper for the FastAPI -> agent proxy."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Final

import httpx

logger = logging.getLogger(__name__)

RETRY_DELAYS: tuple[float, ...] = (1.0, 2.5)
WAKE_RETRY_STATUSES: Final = frozenset({502, 503, 504})
SAFE_RETRY_METHODS: Final = frozenset({"GET", "HEAD"})


def _can_retry_status(method: str, upstream_path: str) -> bool:
    """Only retry HTTP 502/503/504 for safe reads or operation-ID-bound mutations."""
    if method.upper() in SAFE_RETRY_METHODS:
        return True
    if upstream_path == "chat":
        return True
    return upstream_path.startswith("drafts/") and upstream_path.endswith("/confirm")


async def _send_with_wake_retry(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    body: bytes,
    headers: dict[str, str],
    upstream_path: str,
) -> httpx.Response:
    allow_status_retry = _can_retry_status(method, upstream_path)
    delays = RETRY_DELAYS
    for attempt in range(len(delays) + 1):
        request = client.build_request(method, url, content=body, headers=headers)
        try:
            response = await client.send(request, stream=True)
        except (httpx.ConnectError, httpx.ConnectTimeout) as error:
            if attempt >= len(delays):
                raise
            logger.info(
                "agent connect failed (%s), retrying wake attempt %d",
                type(error).__name__,
                attempt + 1,
            )
            await asyncio.sleep(delays[attempt])
            continue
        if (
            response.status_code in WAKE_RETRY_STATUSES
            and allow_status_retry
            and attempt < len(delays)
        ):
            await response.aclose()
            logger.info(
                "agent returned %d on %s %s, retrying wake attempt %d",
                response.status_code,
                method,
                upstream_path,
                attempt + 1,
            )
            await asyncio.sleep(delays[attempt])
            continue
        return response
    raise httpx.ConnectError("agent upstream retry loop exhausted")


@asynccontextmanager
async def open_upstream(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    body: bytes,
    headers: dict[str, str],
    *,
    upstream_path: str,
) -> AsyncIterator[httpx.Response]:
    """Hold the HTTPX stream open until Starlette has sent the final SSE chunk."""
    response = await _send_with_wake_retry(client, method, url, body, headers, upstream_path)
    try:
        yield response
    finally:
        await response.aclose()
