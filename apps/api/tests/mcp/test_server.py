"""MCP authentication and the read-only tool surface, driven in memory."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from dataclasses import replace
from uuid import UUID, uuid4

import httpx
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client
from mcp.server.fastmcp import FastMCP
from mcp.shared._httpx_utils import create_mcp_http_client
from mcp.types import CallToolResult, TextContent

from application.auth.agent_tokens import (
    AgentSigner,
    AgentTokenPolicy,
    AgentTokenVerifier,
    AgentVerifierKey,
)
from application.auth.service_tokens import SCOPE_AGENT_CHAT, InvalidServiceTokenError
from domain.auth.tokens import create_access_token
from infrastructure.auth import settings as auth_settings
from presentation.mcp.server import SERVICE_HEADER, build_mcp_server, mcp_app, mcp_parts
from tests.integration.draft_helpers import seed_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

READ = "mcp:read"
EMPTY_RECOVERY = {
    "days": [],
    "baseline_7d": {
        "hrv": None,
        "resting_hr": None,
        "sleep_secs": None,
        "sleep_score": None,
        "soreness": None,
        "readiness": None,
    },
    "missing_when_null": ["hrv", "resting_hr", "sleep_secs"],
}


@pytest.fixture
async def athlete(db_conn: psycopg.Connection) -> AsyncIterator[UUID]:
    """One athlete with a real session token; the session pool fixture owns the app pool."""
    athlete_id = uuid4()
    seed_athlete(db_conn, athlete_id)
    yield athlete_id


def _verifier() -> tuple[AgentTokenVerifier, AgentSigner]:
    signer = AgentSigner(
        "api-1", Ed25519PrivateKey.generate(),
        AgentTokenPolicy("running-man-api", "mcp", "api-server", frozenset({READ})),
    )
    verifier = AgentTokenVerifier(
        {signer.kid: AgentVerifierKey(signer.private_key.public_key(), signer.policy)}, "mcp",
    )
    return verifier, signer


def _headers(athlete_id: UUID, signer: AgentSigner, *, service: str | None = READ) -> dict[str, str]:
    headers = {"Authorization": f"Bearer {create_access_token(athlete_id, auth_settings.settings.jwt_secret)}"}
    if service is not None:
        headers[SERVICE_HEADER] = signer.issue(athlete_id, service)
    return headers


async def _call(
    verifier: AgentTokenVerifier, headers: dict[str, str], tool: str, arguments: dict[str, object] | None = None,
) -> CallToolResult:
    """Drive the real wrapped app in memory; no network or DNS."""
    app, inner = mcp_parts(verifier)
    transport = httpx.ASGITransport(app=app)

    def _factory(headers=None, timeout=None, auth=None):
        client = create_mcp_http_client(headers=headers, timeout=timeout, auth=auth)
        return httpx.AsyncClient(
            transport=transport, base_url="http://mcp.test", headers=client.headers, timeout=client.timeout,
        )

    async with inner.router.lifespan_context(inner):
        async with streamablehttp_client(
            "http://mcp.test/mcp", headers=headers, httpx_client_factory=_factory,
        ) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                return await session.call_tool(tool, arguments or {})


def _structured(result: CallToolResult) -> dict[str, object]:
    """Read a tool result; errors carry our envelope after the SDK's prefix."""
    if not result.isError:
        return dict(result.structuredContent or {})
    first = result.content[0]
    assert isinstance(first, TextContent), "tool errors must be reported as text"
    # The SDK prefixes "Error executing tool <name>: " before our JSON envelope.
    parsed = json.loads(first.text[first.text.index("{") :])
    assert isinstance(parsed, dict)
    return parsed


async def test_server_exposes_exactly_the_six_phase2_tools() -> None:
    verifier, _ = _verifier()
    server: FastMCP = build_mcp_server(verifier)
    tools = server._tool_manager.list_tools()
    tool_names = {tool.name for tool in tools}
    assert tool_names == {
        "get_athlete_snapshot",
        "query_workouts",
        "query_sleep_recovery",
        "get_active_plan",
        "validate_plan_proposal",
        "record_session_rpe",
    }
    assert "commit_plan_draft" not in tool_names
    for tool in tools:
        assert "user_id" not in (tool.parameters or {}).get("properties", {})


async def test_requests_without_both_credentials_are_rejected_before_any_tool(athlete: UUID) -> None:
    verifier, signer = _verifier()
    app = mcp_app(verifier)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://mcp.test") as client:
        response = await client.post("/mcp", headers={"Authorization": "Bearer not-a-token"}, json={})
        assert response.status_code == 401
        response = await client.post("/mcp", headers=_headers(athlete, signer, service=None), json={})
        assert response.status_code == 403
        # There is no unauthenticated route, including for a bare GET.
        response = await client.get("/mcp")
        assert response.status_code == 401


async def test_token_subject_must_match_the_user_session(athlete: UUID) -> None:
    verifier, signer = _verifier()
    app = mcp_app(verifier)
    headers = _headers(athlete, signer)
    headers[SERVICE_HEADER] = signer.issue(uuid4(), READ)  # a different athlete in the service token
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://mcp.test") as client:
        response = await client.post("/mcp", headers=headers, json={})
    assert response.status_code == 403


async def test_tool_returns_only_the_session_athletes_data(athlete: UUID, db_conn: psycopg.Connection) -> None:
    verifier, signer = _verifier()
    seed_athlete(db_conn, uuid4())  # a second athlete must never leak into the result
    db_conn.commit()
    result = await _call(
        verifier, _headers(athlete, signer), "query_sleep_recovery", {"start": "2026-06-01", "end": "2026-06-07"},
    )
    assert _structured(result) == EMPTY_RECOVERY


async def test_window_and_scope_are_enforced(athlete: UUID) -> None:
    verifier, signer = _verifier()
    too_long = _structured(await _call(
        verifier, _headers(athlete, signer), "query_workouts", {"start": "2026-01-01", "end": "2026-06-01"},
    ))
    error = too_long["error"]
    assert isinstance(error, dict) and error["code"] == "CONFLICT"
    chat = replace(signer, policy=replace(signer.policy, scopes=frozenset({SCOPE_AGENT_CHAT})))
    with pytest.raises(InvalidServiceTokenError, match="作用域"):
        chat.issue(athlete, READ)


async def test_internal_plan_routes_fail_closed_without_valid_tokens(athlete: UUID) -> None:
    verifier, signer = _verifier()
    app = mcp_app(verifier)
    draft_id = uuid4()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://mcp.test") as client:
        commit_res = await client.post("/internal/plan/commit", json={})
        assert commit_res.status_code == 401
        receipt_res = await client.get(f"/internal/plan/receipt/{draft_id}")
        assert receipt_res.status_code == 403
        bad_settle_res = await client.post(
            "/internal/plan/settle-deadline",
            headers={SERVICE_HEADER: signer.issue(athlete, READ)},
            json={},
        )
        assert bad_settle_res.status_code == 403
