"""ADR-0010 signer and verifier assembly for the agent trust boundary."""

from __future__ import annotations

from collections.abc import Mapping
from functools import lru_cache
from typing import Literal

from pydantic import BaseModel

from application.auth.agent_tokens import (
    ED25519_SEED_BYTES,
    AgentSigner,
    AgentTokenPolicy,
    AgentTokenVerifier,
    AgentVerifierKey,
    public_key_from_seed,
    signer_from_seed,
)
from application.auth.service_tokens import (
    SCOPE_AGENT_ADMIN_READ,
    SCOPE_AGENT_ADMIN_WRITE,
    SCOPE_AGENT_CHAT,
    SCOPE_AGENT_DRAFT_CONFIRM,
    SCOPE_PLAN_COMMIT,
    SCOPE_PLAN_SETTLE,
    SCOPE_READ,
)
from infrastructure.auth.agent_keys import AgentKeySettings, decode_seed

API_ISSUER = "running-man-api"
API_ADMIN_ISSUER = "running-man-api-admin"
API_ACTOR = "api-server"
API_ADMIN_ACTOR = "api-admin"
AGENT_AUDIENCE = "agent-api"
MCP_AUDIENCE = "mcp"


class TrustPolicies(BaseModel, frozen=True):
    """Per-audience service token policies minted by the API server."""

    agent_api: AgentTokenPolicy
    mcp: AgentTokenPolicy


@lru_cache(maxsize=1)
def trust_policies() -> TrustPolicies:
    """Policies the API signs under: chat/admin-read/confirm on agent-api and read on mcp."""
    return TrustPolicies(
        agent_api=AgentTokenPolicy(
            API_ISSUER,
            AGENT_AUDIENCE,
            API_ACTOR,
            frozenset({SCOPE_AGENT_CHAT, SCOPE_AGENT_ADMIN_READ, SCOPE_AGENT_DRAFT_CONFIRM}),
        ),
        mcp=AgentTokenPolicy(API_ISSUER, MCP_AUDIENCE, API_ACTOR, frozenset({SCOPE_READ})),
    )


def api_signer(audience: Literal["agent-api", "mcp"]) -> AgentSigner | None:
    """The API's signer for one audience, or None when signing is not configured."""
    settings = AgentKeySettings()
    if not settings.agent_signing_kid or not settings.agent_signing_seed:
        return None
    policy = trust_policies().agent_api if audience == AGENT_AUDIENCE else trust_policies().mcp
    return signer_from_seed(
        settings.agent_signing_kid,
        decode_seed(settings.agent_signing_seed, "AGENT_SIGNING_SEED", ED25519_SEED_BYTES),
        policy,
    )


def api_plan_commit_signer() -> AgentSigner | None:
    """Dedicated high-risk signer for controlled draft commits (``mcp:plan:commit``)."""
    settings = AgentKeySettings()
    if not settings.agent_signing_kid or not settings.agent_signing_seed:
        return None
    policy = AgentTokenPolicy(
        API_ISSUER, MCP_AUDIENCE, API_ACTOR, frozenset({SCOPE_PLAN_COMMIT}),
    )
    return signer_from_seed(
        settings.agent_signing_kid,
        decode_seed(settings.agent_signing_seed, "AGENT_SIGNING_SEED", ED25519_SEED_BYTES),
        policy,
    )


def _worker_policy() -> AgentTokenPolicy:
    # A background worker may read receipts and settle expired deadlines; it can never commit plans.
    return AgentTokenPolicy(
        "running-man-agent-worker",
        MCP_AUDIENCE,
        "agent-worker",
        frozenset({SCOPE_READ, SCOPE_PLAN_SETTLE}),
    )


def api_admin_write_signer() -> AgentSigner | None:
    """Separate signer for ``agent:admin:write`` routes (ADR-0010)."""
    settings = AgentKeySettings()
    if not settings.agent_admin_signing_kid or not settings.agent_admin_signing_seed:
        return None
    policy = AgentTokenPolicy(
        API_ADMIN_ISSUER, AGENT_AUDIENCE, API_ADMIN_ACTOR, frozenset({SCOPE_AGENT_ADMIN_WRITE}),
    )
    return signer_from_seed(
        settings.agent_admin_signing_kid,
        decode_seed(
            settings.agent_admin_signing_seed,
            "AGENT_ADMIN_SIGNING_SEED",
            ED25519_SEED_BYTES,
        ),
        policy,
    )


def mcp_verifier() -> AgentTokenVerifier | None:
    """Trust table for MCP requests: API interactive signer + worker key."""
    settings = AgentKeySettings()
    keys: dict[str, AgentVerifierKey] = {}
    if settings.agent_signing_kid and settings.agent_signing_seed:
        seed = decode_seed(settings.agent_signing_seed, "AGENT_SIGNING_SEED", ED25519_SEED_BYTES)
        api_mcp_policy = AgentTokenPolicy(
            API_ISSUER,
            MCP_AUDIENCE,
            API_ACTOR,
            frozenset({SCOPE_READ, SCOPE_PLAN_COMMIT, SCOPE_PLAN_SETTLE}),
        )
        keys[settings.agent_signing_kid] = AgentVerifierKey(
            public_key_from_seed(seed), api_mcp_policy,
        )
    if settings.agent_worker_kid and settings.agent_worker_public_seed:
        seed = decode_seed(
            settings.agent_worker_public_seed,
            "AGENT_WORKER_PUBLIC_SEED",
            ED25519_SEED_BYTES,
        )
        keys[settings.agent_worker_kid] = AgentVerifierKey(
            public_key_from_seed(seed), _worker_policy(),
        )
    return AgentTokenVerifier(keys, MCP_AUDIENCE) if keys else None


def agent_verifier() -> AgentTokenVerifier | None:
    """Trust table for tokens the agent service presents to the API, or None."""
    settings = AgentKeySettings()
    if not settings.agent_worker_kid or not settings.agent_worker_public_seed:
        return None
    seed = decode_seed(
        settings.agent_worker_public_seed,
        "AGENT_WORKER_PUBLIC_SEED",
        ED25519_SEED_BYTES,
    )
    keys: Mapping[str, AgentVerifierKey] = {
        settings.agent_worker_kid: AgentVerifierKey(public_key_from_seed(seed), _worker_policy()),
    }
    return AgentTokenVerifier(keys, MCP_AUDIENCE)
