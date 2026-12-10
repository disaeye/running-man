"""Tests for mcp_main entrypoint and multi-key mcp_verifier (ADR-0004, ADR-0010)."""

from __future__ import annotations

import base64
from uuid import uuid4

import httpx
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client
from mcp.shared._httpx_utils import create_mcp_http_client

import mcp_main
from application.auth import agent_keys
from application.auth.agent_tokens import signer_from_seed
from domain.auth.tokens import create_access_token
from infrastructure.auth import settings as auth_settings
from presentation.mcp.server import SERVICE_HEADER, mcp_parts
from tests.integration.draft_helpers import seed_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _b64(seed: bytes) -> str:
    return base64.b64encode(seed).decode("ascii")


def _configure_keys(monkeypatch: pytest.MonkeyPatch) -> tuple[bytes, bytes]:
    api_seed = Ed25519PrivateKey.generate().private_bytes_raw()
    worker_seed = Ed25519PrivateKey.generate().private_bytes_raw()
    monkeypatch.setenv("AGENT_SIGNING_KID", "api-1")
    monkeypatch.setenv("AGENT_SIGNING_SEED", _b64(api_seed))
    monkeypatch.setenv("AGENT_WORKER_KID", "worker-1")
    monkeypatch.setenv("AGENT_WORKER_PUBLIC_SEED", _b64(worker_seed))
    return api_seed, worker_seed


async def test_create_app_fails_closed_when_keys_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    for env in ("AGENT_SIGNING_KID", "AGENT_SIGNING_SEED", "AGENT_WORKER_KID", "AGENT_WORKER_PUBLIC_SEED"):
        monkeypatch.delenv(env, raising=False)
    with pytest.raises(RuntimeError, match="not configured"):
        mcp_main.create_app()


async def test_mcp_verifier_trusts_both_api_and_worker_read_grants(
    monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection,
) -> None:
    _, worker_seed = _configure_keys(monkeypatch)
    athlete_id = uuid4()
    seed_athlete(db_conn, athlete_id)

    verifier = agent_keys.mcp_verifier()
    assert verifier is not None
    api_signer = agent_keys.api_signer("mcp")
    assert api_signer is not None
    worker_signer = signer_from_seed(
        "worker-1", worker_seed, verifier.keys["worker-1"].policy,
    )
    user_jwt = create_access_token(athlete_id, auth_settings.settings.jwt_secret)

    app, inner = mcp_parts(verifier, allowed_hosts=["mcp:31007"])
    transport = httpx.ASGITransport(app=app)

    def _factory(headers=None, timeout=None, auth=None):
        client = create_mcp_http_client(headers=headers, timeout=timeout, auth=auth)
        return httpx.AsyncClient(
            transport=transport, base_url="http://mcp:31007", headers=client.headers, timeout=client.timeout,
        )

    async with inner.router.lifespan_context(inner):
        for service_token in (
            api_signer.issue(athlete_id, "mcp:read"),
            worker_signer.issue(athlete_id, "mcp:read"),
        ):
            headers = {"Authorization": f"Bearer {user_jwt}", SERVICE_HEADER: service_token}
            async with streamablehttp_client(
                "http://mcp:31007/mcp", headers=headers, httpx_client_factory=_factory,
            ) as (read, write, _):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    res = await session.call_tool("query_sleep_recovery", {"start": "2026-06-01", "end": "2026-06-07"})
                    assert res.isError is False

    # Configured entrypoint builds cleanly with custom hosts.
    monkeypatch.setenv("MCP_ALLOWED_HOSTS", "mcp:31007,127.0.0.1:31007")
    assert mcp_main.allowed_hosts_from_env() == ["mcp:31007", "127.0.0.1:31007"]
    assert callable(mcp_main.create_app())


async def test_mcp_enriched_tools_and_wildcard_import(
    monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection,
) -> None:
    from presentation.mcp import tools as mcp_tools

    ns: dict[str, object] = {}
    exec("from presentation.mcp.tools import *", ns)
    assert "register" in ns
    assert mcp_tools.__all__ == ["register"]

    _, worker_seed = _configure_keys(monkeypatch)
    athlete_id = uuid4()
    seed_athlete(db_conn, athlete_id)
    verifier = agent_keys.mcp_verifier()
    assert verifier is not None
    worker_signer = signer_from_seed("worker-1", worker_seed, verifier.keys["worker-1"].policy)
    user_jwt = create_access_token(athlete_id, auth_settings.settings.jwt_secret)
    app, inner = mcp_parts(verifier, allowed_hosts=["mcp:31007"])
    transport = httpx.ASGITransport(app=app)

    def _factory(headers=None, timeout=None, auth=None):
        client = create_mcp_http_client(headers=headers, timeout=timeout, auth=auth)
        return httpx.AsyncClient(
            transport=transport, base_url="http://mcp:31007", headers=client.headers, timeout=client.timeout,
        )

    headers = {"Authorization": f"Bearer {user_jwt}", SERVICE_HEADER: worker_signer.issue(athlete_id, "mcp:read")}
    async with inner.router.lifespan_context(inner):
        async with streamablehttp_client("http://mcp:31007/mcp", headers=headers, httpx_client_factory=_factory) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                snap = await session.call_tool("get_athlete_snapshot", {})
                assert snap.isError is False
                assert "scheduling_constraints" in snap.structuredContent
                assert "algorithm_versions" in snap.structuredContent
                recent_load = snap.structuredContent.get("recent_load")
                assert isinstance(recent_load, dict)
                for field in ("current_ctl", "current_atl", "current_tsb", "acwr"):
                    assert field in recent_load

                workouts = await session.call_tool("query_workouts", {"start": "2026-06-01", "end": "2026-06-07"})
                assert workouts.isError is False
                assert "activities" in workouts.structuredContent

                rec = await session.call_tool("query_sleep_recovery", {"start": "2026-06-01", "end": "2026-06-07"})
                assert rec.isError is False
                assert "baseline_7d" in rec.structuredContent

                plan = await session.call_tool("get_active_plan", {})
                assert plan.isError is False
                assert "revision_id" in plan.structuredContent
                assert "pending_adjustments" in plan.structuredContent
