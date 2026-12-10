"""Build the read-only MCP server. Phase 1 exposes exactly four read tools and no writes."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from application.auth.agent_tokens import AgentTokenVerifier
from infrastructure.db.pool import close_pool, get_pool, open_pool
from presentation.mcp import internal_horizon, internal_plan, tools
from presentation.mcp.context import McpRejectedError, principal_from_headers

SERVICE_HEADER = "x-agent-service"
INTERNAL_PLAN_PREFIX = "/internal/plan/"
INTERNAL_HORIZON_PREFIX = "/internal/horizon/"


class _AuthenticationMiddleware:
    """Pure ASGI: every HTTP request is authenticated before any tool can run."""

    def __init__(self, app: ASGIApp, verifier: AgentTokenVerifier) -> None:
        self.app, self.verifier = app, verifier

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = str(scope.get("path", ""))
        if path.startswith((INTERNAL_PLAN_PREFIX, INTERNAL_HORIZON_PREFIX)):
            # Internal routes perform explicit route-specific cryptographic verification.
            await self.app(scope, receive, send)
            return
        headers = Request(scope).headers
        try:
            principal = await principal_from_headers(
                headers.get("authorization", ""), headers.get(SERVICE_HEADER, ""), self.verifier,
            )
        except McpRejectedError as rejected:
            body = {"error": {"code": rejected.code, "message": rejected.message}}
            await JSONResponse(body, status_code=rejected.status)(scope, receive, send)
            return
        # Not every ASGI server pre-populates "state"; create it rather than assume.
        scope.setdefault("state", {})["mcp_principal"] = principal
        await self.app(scope, receive, send)


@asynccontextmanager
async def _pool_lifespan(_app: Starlette) -> AsyncIterator[None]:
    """Own the DB pool for the HTTP app's lifetime when opened by this lifespan."""
    opened_here = bool(get_pool().closed)
    if opened_here:
        await open_pool()
    try:
        yield
    finally:
        if opened_here:
            await close_pool()


def build_mcp_server(
    verifier: AgentTokenVerifier, *, allowed_hosts: list[str] | None = None,
) -> FastMCP:
    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True, allowed_hosts=allowed_hosts or [],
    )
    server = FastMCP(
        "running-man-data", instructions="Read-only training facts for one athlete.",
        stateless_http=True, json_response=True, transport_security=security,
    )
    expected = {
        "get_athlete_snapshot",
        "query_workouts",
        "query_sleep_recovery",
        "get_active_plan",
        "validate_plan_proposal",
        "record_session_rpe",
    }
    tools.register(server)
    registered = {tool.name for tool in server._tool_manager.list_tools()}
    if registered != expected:
        raise RuntimeError(f"MCP tool surface drifted: {sorted(registered)}")
    return server


def mcp_parts(
    verifier: AgentTokenVerifier, *, allowed_hosts: list[str] | None = None,
) -> tuple[ASGIApp, Starlette]:
    """The wrapped ASGI app and the inner Starlette app that owns the lifespan.

    The MCP SDK rejects unrecognized Host headers (421) to prevent DNS rebinding.
    Tests drive this app entirely in memory, so the exact test hostname is allowed.
    """
    hosts = allowed_hosts if allowed_hosts is not None else ["mcp.test"]
    inner = build_mcp_server(verifier, allowed_hosts=hosts).streamable_http_app()
    inner.router.routes.extend(internal_plan.routes(verifier))
    inner.router.routes.extend(internal_horizon.routes(verifier))
    session_lifespan = inner.router.lifespan_context

    @asynccontextmanager
    async def lifespan(app: Starlette) -> AsyncIterator[None]:
        async with session_lifespan(app), _pool_lifespan(app):
            yield

    inner.router.lifespan_context = lifespan
    return _AuthenticationMiddleware(inner, verifier), inner


def mcp_app(
    verifier: AgentTokenVerifier, *, allowed_hosts: list[str] | None = None,
) -> ASGIApp:
    return mcp_parts(verifier, allowed_hosts=allowed_hosts)[0]


__all__ = ["SERVICE_HEADER", "build_mcp_server", "mcp_app", "mcp_parts"]
