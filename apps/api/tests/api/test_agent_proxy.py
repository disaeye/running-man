"""The agent proxy: the one public boundary, with a faux upstream and real signing keys."""

import base64
import json
from uuid import UUID, uuid4

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import FastAPI

from application.auth import agent_keys
from application.auth.agent_tokens import (
    AgentRequestBinding,
    AgentSigner,
    AgentTokenVerifier,
    AgentVerifierKey,
)
from domain.auth.tokens import create_access_token
from infrastructure.auth.models import Athlete
from presentation.agent import proxy
from presentation.errors import register_error_handlers
from presentation.middleware import ErrorHandlingMiddleware

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _b64(seed: bytes) -> str:
    return base64.b64encode(seed).decode("ascii")


class Upstream:
    """Records what the proxy forwarded, and answers with a fixed SSE-ish stream."""

    def __init__(self, status: int = 200) -> None:
        self.seen: list[httpx.Request] = []
        self.status = status

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        return httpx.Response(
            self.status,
            headers={"content-type": "text/event-stream"},
            stream=httpx.ByteStream(b"data: done\n"),
        )

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler))


def _app(upstream: Upstream, *, admin_emails: str = "") -> FastAPI:
    app = FastAPI()
    app.include_router(proxy.router, prefix="/api/v1")
    app.add_middleware(ErrorHandlingMiddleware)
    # The real app registers these; they turn HTTPException into the shared envelope.
    register_error_handlers(app)
    app.state.agent_api_url = "http://agent-api:31005"
    app.state.agent_admin_emails = admin_emails
    app.state.agent_http_client = upstream.client()
    return app


@pytest.fixture
def signing_key(monkeypatch: pytest.MonkeyPatch) -> tuple[AgentSigner, AgentTokenVerifier]:
    """Configure the API's signing key and expose a verifier for the forwarded grant."""
    private = Ed25519PrivateKey.generate()
    monkeypatch.setenv("AGENT_SIGNING_KID", "api-1")
    monkeypatch.setenv("AGENT_SIGNING_SEED", _b64(private.private_bytes_raw()))
    signer = agent_keys.api_signer("agent-api")
    assert signer is not None
    verifier = AgentTokenVerifier({signer.kid: AgentVerifierKey(signer.private_key.public_key(), signer.policy)}, "agent-api")
    return signer, verifier


def _athlete(monkeypatch: pytest.MonkeyPatch, email: str = "athlete@example.com") -> Athlete:
    athlete = Athlete(uuid4(), email, "hash", timezone="UTC")
    # Short-circuit the DB lookup: the proxy's dependency only needs the athlete.
    async def _current(_request):
        return athlete

    monkeypatch.setattr(proxy, "get_current_athlete", _current)
    return athlete


def _client(app: FastAPI, athlete: Athlete) -> httpx.AsyncClient:
    token = create_access_token(athlete.id, "unit-test-jwt-secret-that-is-long-enough!!")
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test",
        headers={"Cookie": f"access_token={token}"},
    )


async def test_unknown_route_is_404_before_contacting_the_agent(
    monkeypatch: pytest.MonkeyPatch, signing_key,
) -> None:
    athlete = _athlete(monkeypatch)
    upstream = Upstream()
    async with _client(_app(upstream), athlete) as client:
        response = await client.post("/api/v1/agent/anything", json={})
        traversal = await client.get("/api/v1/agent/sessions/not-a-uuid")
    assert response.status_code == 404 and traversal.status_code == 404
    assert upstream.seen == []


async def test_forwarded_grant_is_single_scope_and_travels_in_a_header(
    monkeypatch: pytest.MonkeyPatch, signing_key,
) -> None:
    _, verifier = signing_key
    athlete = _athlete(monkeypatch)
    upstream = Upstream()
    app = _app(upstream)
    async with _client(app, athlete) as client:
        response = await client.post(
            "/api/v1/agent/chat",
            content=b'{"message":"hi","client_message_id":"00000000-0000-0000-0000-000000000001"}',
        )
    assert response.status_code == 200 and response.text == "data: done\n"
    sent = upstream.seen[0]
    assert sent.url.path == "/v1/chat"
    # The grant is a header, bound to the athlete, and scoped to exactly agent:chat.
    binding = AgentRequestBinding.from_request(
        "POST", "chat", sent.content,
        UUID("00000000-0000-0000-0000-000000000001"),
    )
    grant = verifier.verify(
        sent.headers["X-Agent-Service"], "agent:chat", subject=athlete.id, binding=binding,
    )
    assert grant.scope == "agent:chat"
    assert grant.operation_id == UUID("00000000-0000-0000-0000-000000000001")
    assert "_agent_scope" not in str(sent.url)
    # Chat also carries user + mcp delegation tokens; cookies never cross to the agent.
    assert sent.headers[proxy.USER_TOKEN_HEADER]
    assert sent.headers[proxy.MCP_TOKEN_HEADER]
    assert "cookie" not in {k.lower() for k in sent.headers}


async def test_admin_routes_are_fail_closed_without_an_allow_list(
    monkeypatch: pytest.MonkeyPatch, signing_key,
) -> None:
    athlete = _athlete(monkeypatch)
    upstream = Upstream()
    async with _client(_app(upstream, admin_emails=""), athlete) as client:
        response = await client.get("/api/v1/agent/admin/config")
    assert response.status_code == 403 and upstream.seen == []


async def test_admin_route_allows_only_a_listed_email(monkeypatch: pytest.MonkeyPatch, signing_key) -> None:
    _, verifier = signing_key
    athlete = _athlete(monkeypatch, email="boss@example.com")
    upstream = Upstream()
    async with _client(_app(upstream, admin_emails="other@example.com, Boss@Example.com "), athlete) as client:
        denied = await client.get("/api/v1/agent/admin/runs")
    assert denied.status_code == 200 and upstream.seen[0].url.path == "/v1/admin/runs"
    request_id = UUID(hex=upstream.seen[0].headers["X-Request-Id"].ljust(32, "0")[:32])
    binding = AgentRequestBinding.from_request(
        "GET", "admin/runs", b"", request_id,
    )
    grant = verifier.verify(
        upstream.seen[0].headers["X-Agent-Service"], "agent:admin:read",
        subject=athlete.id, binding=binding,
    )
    assert grant.scope == "agent:admin:read"
    outsider = _athlete(monkeypatch, email="nobody@example.com")
    async with _client(_app(Upstream(), admin_emails="boss@example.com"), outsider) as client:
        response = await client.get("/api/v1/agent/admin/runs")
    assert response.status_code == 403


async def test_unconfigured_delegation_is_503_not_an_unauthenticated_forward(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for name in ("AGENT_SIGNING_KID", "AGENT_SIGNING_SEED"):
        monkeypatch.delenv(name, raising=False)
    athlete = _athlete(monkeypatch)
    upstream = Upstream()
    async with _client(_app(upstream), athlete) as client:
        response = await client.post(
            "/api/v1/agent/chat",
            content=b'{"client_message_id":"00000000-0000-0000-0000-000000000002"}',
        )
    assert response.status_code == 503
    assert json.loads(response.text)["error"]["code"] == "SERVICE_UNAVAILABLE"
    assert upstream.seen == []


async def test_upstream_failure_is_503_with_the_shared_envelope(monkeypatch: pytest.MonkeyPatch, signing_key) -> None:
    athlete = _athlete(monkeypatch)
    app = _app(Upstream())
    app.state.agent_http_client = httpx.AsyncClient(transport=httpx.MockTransport(_refuse))
    async with _client(app, athlete) as client:
        response = await client.post(
            "/api/v1/agent/chat",
            content=b'{"client_message_id":"00000000-0000-0000-0000-000000000002"}',
        )
    assert response.status_code == 503
    assert response.headers["x-api-version"] == "1"


def _refuse(_request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("connection refused")


async def test_access_endpoint_reports_enabled_and_admin_flags(
    monkeypatch: pytest.MonkeyPatch, signing_key,
) -> None:
    boss = _athlete(monkeypatch, email="boss@example.com")
    async with _client(_app(Upstream(), admin_emails="boss@example.com"), boss) as client:
        ok = await client.get("/api/v1/agent/access")
    assert ok.status_code == 200 and ok.json() == {"enabled": True, "is_admin": True}
    other = _athlete(monkeypatch, email="runner@example.com")
    async with _client(_app(Upstream(), admin_emails=""), other) as client:
        plain = await client.get("/api/v1/agent/access")
    assert plain.status_code == 200 and plain.json() == {"enabled": True, "is_admin": False}


async def test_admin_write_uses_separate_signing_key_and_rejects_when_missing(
    monkeypatch: pytest.MonkeyPatch, signing_key,
) -> None:
    athlete = _athlete(monkeypatch, email="boss@example.com")
    upstream = Upstream()
    for name in ("AGENT_ADMIN_SIGNING_KID", "AGENT_ADMIN_SIGNING_SEED"):
        monkeypatch.delenv(name, raising=False)
    async with _client(_app(upstream, admin_emails="boss@example.com"), athlete) as client:
        denied = await client.patch("/api/v1/agent/admin/config", json={"agent_enabled": False})
    assert denied.status_code == 503 and upstream.seen == []

    admin_key = Ed25519PrivateKey.generate()
    monkeypatch.setenv("AGENT_ADMIN_SIGNING_KID", "admin-1")
    monkeypatch.setenv("AGENT_ADMIN_SIGNING_SEED", _b64(admin_key.private_bytes_raw()))
    signer = agent_keys.api_admin_write_signer()
    assert signer is not None
    verifier = AgentTokenVerifier(
        {"admin-1": AgentVerifierKey(admin_key.public_key(), signer.policy)}, "agent-api",
    )
    async with _client(_app(upstream, admin_emails="boss@example.com"), athlete) as client:
        ok = await client.patch("/api/v1/agent/admin/config", json={"agent_enabled": False})
    assert ok.status_code == 200 and upstream.seen[0].url.path == "/v1/admin/config"
    sent = upstream.seen[0]
    assert proxy.USER_TOKEN_HEADER not in sent.headers and proxy.MCP_TOKEN_HEADER not in sent.headers
    req_id = UUID(hex=sent.headers["X-Request-Id"].ljust(32, "0")[:32])
    binding = AgentRequestBinding.from_request("PATCH", "admin/config", sent.content, req_id)
    grant = verifier.verify(sent.headers["X-Agent-Service"], "agent:admin:write", subject=athlete.id, binding=binding)
    assert grant.scope == "agent:admin:write"


async def test_draft_confirm_mints_commit_token_and_strips_spoofed_header(
    monkeypatch: pytest.MonkeyPatch, signing_key,
) -> None:
    _, verifier = signing_key
    mcp_verifier = agent_keys.mcp_verifier()
    assert mcp_verifier is not None
    athlete = _athlete(monkeypatch)
    upstream = Upstream()
    draft_id = UUID("00000000-0000-0000-0000-0000000000aa")
    resolution_id = UUID("00000000-0000-0000-0000-0000000000bb")
    body = json.dumps({"resolution_id": str(resolution_id), "payload_sha256": "a" * 64}).encode("utf-8")

    async with _client(_app(upstream), athlete) as client:
        bad = await client.post(
            f"/api/v1/agent/drafts/{draft_id}/confirm",
            json={"payload_sha256": "a" * 64},
        )
        assert bad.status_code == 422 and upstream.seen == []
        ok = await client.post(
            f"/api/v1/agent/drafts/{draft_id}/confirm",
            content=body,
            headers={"Content-Type": "application/json", proxy.COMMIT_TOKEN_HEADER: "evil"},
        )
    assert ok.status_code == 200 and len(upstream.seen) == 1
    sent = upstream.seen[0]
    assert sent.url.path == f"/v1/drafts/{draft_id}/confirm"
    binding = AgentRequestBinding.from_request("POST", f"drafts/{draft_id}/confirm", sent.content, resolution_id)
    service_grant = verifier.verify(sent.headers["X-Agent-Service"], "agent:draft:confirm", subject=athlete.id, binding=binding)
    assert service_grant.operation_id == resolution_id
    commit_token = sent.headers[proxy.COMMIT_TOKEN_HEADER]
    assert commit_token != "evil"
    commit_grant = mcp_verifier.verify(commit_token, "mcp:plan:commit", subject=athlete.id, binding=binding)
    assert commit_grant.scope == "mcp:plan:commit"
    assert sent.headers[proxy.USER_TOKEN_HEADER]
    assert sent.headers[proxy.MCP_TOKEN_HEADER]
