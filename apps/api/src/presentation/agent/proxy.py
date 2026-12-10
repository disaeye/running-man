"""The one public boundary in front of the agent service (ADR-0007, ADR-0010)."""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Final
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.background import BackgroundTask

from application.auth import agent_keys
from application.auth.agent_tokens import AgentRequestBinding, AgentSigner
from application.auth.service_tokens import (
    SCOPE_AGENT_ADMIN_WRITE,
    SCOPE_AGENT_CHAT,
    SCOPE_AGENT_DRAFT_CONFIRM,
    SCOPE_PLAN_COMMIT,
    SCOPE_READ,
)
from infrastructure.auth.models import Athlete
from presentation.agent.proxy_routes import (
    ADMIN_PREFIX,
    COMMIT_TOKEN_HEADER,
    MAX_BODY_BYTES,
    MCP_TOKEN_HEADER,
    PROXY_ROUTES,
    SERVICE_HEADER,
    USER_TOKEN_HEADER,
    extract_access_token,
    is_agent_admin,
    resolve_route,
)
from presentation.auth.deps import get_current_athlete

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/agent", tags=["agent"])

_HOP_BY_HOP: Final = frozenset(
    {
        "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
        "te", "trailers", "transfer-encoding", "upgrade",
    }
)


class AgentUnavailableError(Exception):
    """The agent service is not configured or did not answer."""


def agent_base_url(request: Request) -> str:
    """The agent's internal base URL, e.g. ``http://agent-api:31005``."""
    base = getattr(request.app.state, "agent_api_url", "").strip()
    if not base:
        raise AgentUnavailableError("agent service is not configured")
    return base.rstrip("/")


def _client(request: Request) -> httpx.AsyncClient:
    client = getattr(request.app.state, "agent_http_client", None)
    if client is None:
        raise AgentUnavailableError("agent HTTP client is not configured")
    return client


def _operation_id(request: Request, path: str, body: bytes) -> UUID:
    """Bind chat and draft confirm retries to the caller's operation UUID."""
    if path == "chat" or (path.startswith("drafts/") and path.endswith("/confirm")):
        field = "client_message_id" if path == "chat" else "resolution_id"
        try:
            payload = json.loads(body)
            if not isinstance(payload, dict):
                raise ValueError("body must be a JSON object")
            return UUID(str(payload.get(field)))
        except (ValueError, TypeError, AttributeError) as error:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{field} required; malformed payload",
            ) from error
    request_id = getattr(request.state, "request_id", None)
    try:
        return UUID(hex=str(request_id).replace("-", "").ljust(32, "0")[:32])
    except (ValueError, TypeError):
        return uuid4()


def _binding(request: Request, path: str, body: bytes) -> AgentRequestBinding:
    target = f"{path}?{request.url.query}" if request.url.query else path
    return AgentRequestBinding.from_request(
        request.method, target, body, _operation_id(request, path, body),
    )


async def _stream(response: httpx.Response) -> AsyncIterator[bytes]:
    try:
        async for block in response.aiter_raw(64 * 1024):
            yield block
    except httpx.HTTPError as error:
        logger.warning("agent stream interrupted (%s)", type(error).__name__)
    finally:
        await response.aclose()


@asynccontextmanager
async def _open_upstream(
    client: httpx.AsyncClient, method: str, url: str, body: bytes, headers: dict[str, str],
) -> AsyncIterator[httpx.Response]:
    """Hold the HTTPX stream open until Starlette has sent the final SSE chunk."""
    request = client.build_request(method, url, content=body, headers=headers)
    response = await client.send(request, stream=True)
    try:
        yield response
    finally:
        await response.aclose()


def _passthrough(response: httpx.Response) -> dict[str, str]:
    hidden = _HOP_BY_HOP | {"content-length", "x-api-version", "x-request-id", "set-cookie"}
    return {key: value for key, value in response.headers.items() if key.lower() not in hidden}


async def _proxy(request: Request, athlete: Athlete) -> tuple[str, str]:
    """Authorize and resolve the route; returns ``(scope, upstream_path)``."""
    clean = request.url.path.partition("/agent")[2]
    resolved = resolve_route(clean, request.method)
    if resolved is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "not found")
    upstream_path, scope = resolved
    if upstream_path.startswith(ADMIN_PREFIX) and not is_agent_admin(
        athlete.email, getattr(request.app.state, "agent_admin_emails", None)
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "not an agent admin")
    return scope, upstream_path


def _signer_for(scope: str) -> AgentSigner | None:
    if scope == SCOPE_AGENT_ADMIN_WRITE:
        return agent_keys.api_admin_write_signer()
    return agent_keys.api_signer("agent-api")


async def _read_bounded_body(request: Request) -> bytes:
    declared = request.headers.get("content-length")
    if declared and int(declared) > MAX_BODY_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "request too large")
    body = await request.body()
    if len(body) > MAX_BODY_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "request too large")
    return body


def _upstream_headers(
    request: Request,
    athlete: Athlete,
    scope: str,
    upstream_path: str,
    token: str,
    binding: AgentRequestBinding,
) -> dict[str, str]:
    denied = _HOP_BY_HOP | {
        "host", "content-length", "cookie", "authorization",
        "x-agent-service", "x-agent-user-token", "x-agent-mcp-token", "x-agent-commit-token",
    }
    headers = {k: v for k, v in request.headers.items() if k.lower() not in denied}
    headers[SERVICE_HEADER] = token
    headers["X-Request-Id"] = str(getattr(request.state, "request_id", ""))
    needs_mcp = (scope == SCOPE_AGENT_CHAT and upstream_path in {"chat", "chat/steer"}) or (
        scope == SCOPE_AGENT_DRAFT_CONFIRM
    )
    if needs_mcp:
        user_token = extract_access_token(request)
        if user_token:
            headers[USER_TOKEN_HEADER] = user_token
        mcp_signer = agent_keys.api_signer("mcp")
        if mcp_signer is not None:
            headers[MCP_TOKEN_HEADER] = mcp_signer.issue(athlete.id, SCOPE_READ)
    if scope == SCOPE_AGENT_DRAFT_CONFIRM:
        commit_signer = agent_keys.api_plan_commit_signer()
        if commit_signer is not None:
            headers[COMMIT_TOKEN_HEADER] = commit_signer.issue(
                athlete.id, SCOPE_PLAN_COMMIT, binding=binding
            )
    return headers


async def _handle(request: Request, athlete: Athlete) -> StreamingResponse:
    scope, upstream_path = await _proxy(request, athlete)
    signer = _signer_for(scope)
    if signer is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "agent unavailable")
    body = await _read_bounded_body(request)
    client = _client(request)
    url = f"{agent_base_url(request)}/v1/{upstream_path}"
    if request.url.query:
        url = f"{url}?{request.url.query}"
    binding = _binding(request, upstream_path, body)
    token = signer.issue(athlete.id, scope, binding=binding)
    headers = _upstream_headers(request, athlete, scope, upstream_path, token, binding)
    headers["Content-Length"] = str(len(body))
    try:
        upstream_context = _open_upstream(client, request.method, url, body, headers)
        upstream = await upstream_context.__aenter__()
    except (httpx.HTTPError, AgentUnavailableError) as error:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "agent unavailable") from error

    async def close_upstream() -> None:
        await upstream_context.__aexit__(None, None, None)

    return StreamingResponse(
        _stream(upstream), status_code=upstream.status_code, headers=_passthrough(upstream),
        background=BackgroundTask(close_upstream),
    )


async def _handler(request: Request) -> StreamingResponse:
    athlete = await get_current_athlete(request)
    return await _handle(request, athlete)


@router.get("/access", include_in_schema=False)
async def agent_access(request: Request) -> JSONResponse:
    """Return whether agent routes are enabled and whether the user is an agent admin."""
    athlete = await get_current_athlete(request)
    base = getattr(request.app.state, "agent_api_url", "").strip()
    enabled = bool(base and agent_keys.api_signer("agent-api") is not None)
    admin = is_agent_admin(athlete.email, getattr(request.app.state, "agent_admin_emails", None))
    return JSONResponse({"enabled": enabled, "is_admin": admin})


for _path, _methods in PROXY_ROUTES:
    for _method in _methods:
        router.add_api_route(_path, _handler, methods=[_method], include_in_schema=False)


__all__ = [
    "COMMIT_TOKEN_HEADER",
    "MCP_TOKEN_HEADER",
    "SERVICE_HEADER",
    "USER_TOKEN_HEADER",
    "is_agent_admin",
    "resolve_route",
    "router",
]
