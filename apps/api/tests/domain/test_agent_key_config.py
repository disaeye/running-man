"""ADR-0010 key configuration: sign/verify round trips and malformed-key rejection."""

import base64
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from application.auth import agent_keys as keys
from application.auth.agent_tokens import signer_from_seed
from application.auth.service_tokens import SCOPE_READ, InvalidServiceTokenError

WORKER_KID = "worker-1"


def _b64(seed: bytes) -> str:
    return base64.b64encode(seed).decode("ascii")


@pytest.fixture
def configured(monkeypatch: pytest.MonkeyPatch):
    """API signing key + agent worker public key, both real Ed25519 seeds."""
    api_seed = Ed25519PrivateKey.generate().private_bytes_raw()
    worker_seed = Ed25519PrivateKey.generate().private_bytes_raw()
    monkeypatch.setenv("AGENT_SIGNING_KID", "api-1")
    monkeypatch.setenv("AGENT_SIGNING_SEED", _b64(api_seed))
    monkeypatch.setenv("AGENT_WORKER_KID", WORKER_KID)
    monkeypatch.setenv("AGENT_WORKER_PUBLIC_SEED", _b64(worker_seed))
    return api_seed, worker_seed


def test_signer_and_verifier_are_wired_from_configuration(configured) -> None:
    _api_seed, worker_seed = configured
    chat = keys.api_signer("agent-api")
    read = keys.api_signer("mcp")
    assert chat is not None and read is not None
    assert chat.policy.audience == "agent-api" and read.policy.audience == "mcp"
    # The API may only grant chat on agent-api; it cannot mint admin or commit grants.
    with pytest.raises(InvalidServiceTokenError):
        chat.issue(uuid4(), "agent:admin:write")
    # The worker presents a read-only token; the API's verifier accepts it and nothing wider.
    verifier = keys.agent_verifier()
    assert verifier is not None and verifier.audience == "mcp"
    worker = signer_from_seed(WORKER_KID, worker_seed, verifier.keys[WORKER_KID].policy)
    subject = uuid4()
    assert verifier.verify(worker.issue(subject, SCOPE_READ), SCOPE_READ, subject=subject).subject == subject
    with pytest.raises(InvalidServiceTokenError):
        verifier.verify(worker.issue(subject, SCOPE_READ), "mcp:plan:commit")


def test_nothing_is_issued_or_trusted_without_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("AGENT_SIGNING_KID", "AGENT_SIGNING_SEED", "AGENT_WORKER_KID", "AGENT_WORKER_PUBLIC_SEED"):
        monkeypatch.delenv(name, raising=False)
    assert keys.api_signer("agent-api") is None
    assert keys.api_signer("mcp") is None
    assert keys.agent_verifier() is None


@pytest.mark.parametrize(
    ("kid_env", "seed_env", "seed"),
    [
        ("AGENT_SIGNING_KID", "AGENT_SIGNING_SEED", b"too-short"),
        ("AGENT_SIGNING_KID", "AGENT_SIGNING_SEED", b"x" * 33),
    ],
)
def test_malformed_signing_seed_is_refused(
    monkeypatch: pytest.MonkeyPatch, kid_env: str, seed_env: str, seed: bytes
) -> None:
    monkeypatch.setenv(kid_env, "api-1")
    monkeypatch.setenv(seed_env, _b64(seed))
    with pytest.raises(ValueError, match="bytes"):
        keys.api_signer("agent-api")


def test_non_base64_seed_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AGENT_WORKER_KID", WORKER_KID)
    monkeypatch.setenv("AGENT_WORKER_PUBLIC_SEED", "!!!not-base64!!!")
    with pytest.raises(ValueError, match="base64"):
        keys.agent_verifier()
