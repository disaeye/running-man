"""Tests for the internal Ed25519 trust boundary with ephemeral keys only."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from application.auth.agent_tokens import (
    AgentRequestBinding,
    AgentSigner,
    AgentTokenPolicy,
    AgentTokenVerifier,
    AgentVerifierKey,
)
from application.auth.service_tokens import InvalidServiceTokenError

NOW = datetime(2026, 12, 9, tzinfo=UTC)
SUBJECT = uuid4()
CHAT = "agent:chat"
ADMIN = "agent:admin:write"
READ = "mcp:read"


@pytest.fixture
def signer() -> AgentSigner:
    return AgentSigner(
        "api-1", Ed25519PrivateKey.generate(),
        AgentTokenPolicy("running-man-api", "agent-api", "api-server", frozenset({CHAT, ADMIN})),
    )


def _verify_using(signer: AgentSigner, audience: str = "agent-api") -> AgentTokenVerifier:
    return AgentTokenVerifier(
        {signer.kid: AgentVerifierKey(signer.private_key.public_key(), signer.policy)}, audience,
    )


def test_rotatable_trust_and_subject(signer: AgentSigner) -> None:
    token = signer.issue(SUBJECT, CHAT, now=NOW)
    assert _verify_using(signer).verify(token, CHAT, subject=SUBJECT, now=NOW).subject == SUBJECT
    with pytest.raises(InvalidServiceTokenError):
        _verify_using(signer).verify(token, CHAT, subject=uuid4(), now=NOW)
    with pytest.raises(InvalidServiceTokenError):
        _verify_using(signer, "mcp").verify(token, CHAT, now=NOW)
    with pytest.raises(InvalidServiceTokenError):
        AgentTokenVerifier({}, "agent-api").verify(token, CHAT, now=NOW)


@pytest.mark.parametrize("claim", ["iss", "aud", "act", "scope", "type", "sub"])
def test_even_valid_signature_does_not_override_policy(signer: AgentSigner, claim: str) -> None:
    token = signer.issue(SUBJECT, CHAT, now=NOW)
    raw = jwt.decode(token, options={"verify_signature": False})
    raw[claim] = "unexpected"
    modified = jwt.encode(raw, signer.private_key, algorithm="EdDSA", headers={"kid": signer.kid})
    with pytest.raises(InvalidServiceTokenError):
        _verify_using(signer).verify(modified, CHAT, now=NOW)


def test_expiry_and_future_issue(signer: AgentSigner) -> None:
    token = signer.issue(SUBJECT, CHAT, now=NOW)
    for moment in (NOW + timedelta(minutes=10), NOW - timedelta(seconds=31)):
        with pytest.raises(InvalidServiceTokenError):
            _verify_using(signer).verify(token, CHAT, now=moment)


def test_hs256_and_signature_from_different_key_are_rejected(signer: AgentSigner) -> None:
    raw = jwt.decode(signer.issue(SUBJECT, CHAT, now=NOW), options={"verify_signature": False})
    for algorithm, key in (
        ("HS256", "test-secret-only-at-least-32-bytes-long"), ("EdDSA", Ed25519PrivateKey.generate()),
    ):
        token = jwt.encode(raw, key, algorithm=algorithm, headers={"kid": signer.kid})
        with pytest.raises(InvalidServiceTokenError):
            _verify_using(signer).verify(token, CHAT, now=NOW)


def test_worker_policy_cannot_grant_privileged_scopes() -> None:
    worker = AgentSigner(
        "worker-1", Ed25519PrivateKey.generate(),
        AgentTokenPolicy("running-man-agent-worker", "mcp", "agent-worker", frozenset({READ})),
    )
    with pytest.raises(InvalidServiceTokenError):
        worker.issue(SUBJECT, "mcp:plan:commit", now=NOW)
    raw = jwt.decode(worker.issue(SUBJECT, READ, now=NOW), options={"verify_signature": False})
    raw["scope"] = ["mcp:plan:commit"]
    token = jwt.encode(raw, worker.private_key, algorithm="EdDSA", headers={"kid": worker.kid})
    with pytest.raises(InvalidServiceTokenError):
        _verify_using(worker, "mcp").verify(token, "mcp:plan:commit", now=NOW)


def test_admin_grant_exactly_binds_request_and_operation(signer: AgentSigner) -> None:
    operation = uuid4()
    binding = AgentRequestBinding.from_request("PATCH", "/v1/admin/config", b"{}", operation)
    token = signer.issue(SUBJECT, ADMIN, binding=binding, now=NOW)
    verifier = _verify_using(signer)
    assert verifier.verify(token, ADMIN, binding=binding, now=NOW).operation_id == operation
    for wrong in (
        None,
        AgentRequestBinding.from_request("POST", binding.path, b"{}", operation),
        AgentRequestBinding.from_request("PATCH", "/v1/admin/other", b"{}", operation),
        AgentRequestBinding.from_request("PATCH", binding.path, b"[]", operation),
        AgentRequestBinding.from_request("PATCH", binding.path, b"{}", uuid4()),
    ):
        with pytest.raises(InvalidServiceTokenError):
            verifier.verify(token, ADMIN, binding=wrong, now=NOW)
    with pytest.raises(InvalidServiceTokenError):
        verifier.verify(token, ADMIN, binding=binding, now=NOW + timedelta(minutes=2))
