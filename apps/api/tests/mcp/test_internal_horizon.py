"""Tests for /internal/horizon/* worker-only routes on the MCP server."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID, uuid4

import httpx
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from application.auth.agent_tokens import (
    AgentSigner,
    AgentTokenPolicy,
    AgentTokenVerifier,
    AgentVerifierKey,
)
from presentation.mcp.server import SERVICE_HEADER, mcp_app
from tests.integration.draft_helpers import seed_athlete, seed_session, seed_wellness
from tests.integration.plan_generation_helpers import delete_athlete, seed_goal

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

READ = "mcp:read"
HTTP_FORBIDDEN = 403
HTTP_OK = 200


def _horizon_auth() -> tuple[AgentTokenVerifier, AgentSigner, AgentSigner]:
    worker_kp = Ed25519PrivateKey.generate()
    api_kp = Ed25519PrivateKey.generate()
    worker = AgentSigner(
        "worker-1",
        worker_kp,
        AgentTokenPolicy("running-man-agent-worker", "mcp", "agent-worker", frozenset({READ})),
    )
    api = AgentSigner(
        "api-1",
        api_kp,
        AgentTokenPolicy("running-man-api", "mcp", "api-server", frozenset({READ})),
    )
    verifier = AgentTokenVerifier(
        {
            worker.kid: AgentVerifierKey(worker_kp.public_key(), worker.policy),
            api.kid: AgentVerifierKey(api_kp.public_key(), api.policy),
        },
        "mcp",
    )
    return verifier, worker, api


@pytest.fixture
async def horizon_athlete(db_conn: psycopg.Connection) -> AsyncIterator[UUID]:
    athlete_id, goal_id = uuid4(), uuid4()
    today = datetime.now(UTC).date()
    yesterday = today - timedelta(days=1)
    seed_athlete(db_conn, athlete_id)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=7))
    seed_session(db_conn, athlete_id, goal_id, f"hz-{athlete_id}-y", yesterday, "easy", 6000)
    seed_wellness(db_conn, athlete_id, [(today, 65.0, 50, 27000)])
    try:
        yield athlete_id
    finally:
        delete_athlete(db_conn, athlete_id)


async def test_internal_horizon_enforces_worker_actor_and_returns_signals(
    horizon_athlete: UUID,
) -> None:
    verifier, worker, api = _horizon_auth()
    app = mcp_app(verifier)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://mcp.test"
    ) as client:
        unauth = await client.get("/internal/horizon/athletes")
        assert unauth.status_code == HTTP_FORBIDDEN

        non_worker = await client.get(
            "/internal/horizon/athletes",
            headers={SERVICE_HEADER: api.issue(horizon_athlete, READ)},
        )
        assert non_worker.status_code == HTTP_FORBIDDEN

        athletes_res = await client.get(
            "/internal/horizon/athletes",
            headers={SERVICE_HEADER: worker.issue(horizon_athlete, READ)},
        )
        assert athletes_res.status_code == HTTP_OK
        assert str(horizon_athlete) in athletes_res.json()["athlete_ids"]

        unauth_sig = await client.get("/internal/horizon/signals")
        assert unauth_sig.status_code == HTTP_FORBIDDEN

        sig_res = await client.get(
            "/internal/horizon/signals",
            headers={SERVICE_HEADER: worker.issue(horizon_athlete, READ)},
        )
        assert sig_res.status_code == HTTP_OK
        body = sig_res.json()
        assert body["data_freshness"] == "fresh"
        kinds = {item["kind"] for item in cast(list[dict[str, object]], body["signals"])}
        assert "missed_session" in kinds
        assert "race_countdown" in kinds


async def test_internal_horizon_validate_proposal_worker_only(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id, goal_id = uuid4(), uuid4()
    today = datetime.now(UTC).date()
    seed_athlete(db_conn, athlete_id)
    seed_goal(db_conn, athlete_id, goal_id, today + timedelta(days=14))
    try:
        verifier, worker, api = _horizon_auth()
        app = mcp_app(verifier)
        payload = {
            "goal_id": str(goal_id),
            "changes": [
                {
                    "op": "add",
                    "day": str(today + timedelta(days=2)),
                    "training_type": "easy",
                    "duration_min": 40,
                }
            ],
        }
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://mcp.test"
        ) as client:
            denied = await client.post(
                "/internal/horizon/validate-proposal",
                json=payload,
                headers={SERVICE_HEADER: api.issue(athlete_id, READ)},
            )
            assert denied.status_code == HTTP_FORBIDDEN

            ok_res = await client.post(
                "/internal/horizon/validate-proposal",
                json=payload,
                headers={SERVICE_HEADER: worker.issue(athlete_id, READ)},
            )
            assert ok_res.status_code == HTTP_OK
            data = ok_res.json()
            assert data["goal_id"] == str(goal_id)
            assert len(data["changes"]) == 1
    finally:
        delete_athlete(db_conn, athlete_id)
