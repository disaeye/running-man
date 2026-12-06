"""Service tokens: short-lived, scoped, naming both the athlete and the service."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest

from application.auth.service_tokens import (
    MAX_TTL,
    SCOPE_PLAN_COMMIT,
    SCOPE_READ,
    InvalidServiceTokenError,
    verify_service_token,
)
from domain.auth.constants import JWT_ALGORITHM

SECRET = "service-secret-that-is-long-enough-0123456789"
ACTOR = "running-man-agent"
NOW = datetime(2026, 6, 10, 12, 0, tzinfo=UTC)


def _token(**overrides: object) -> str:
    claims: dict[str, object] = {
        "sub": str(uuid4()),
        "type": "service",
        "act": {"sub": ACTOR},
        "scope": [SCOPE_READ, SCOPE_PLAN_COMMIT],
        "iat": NOW,
        "exp": NOW + timedelta(minutes=5),
    }
    claims.update(overrides)
    return jwt.encode(claims, SECRET, algorithm=JWT_ALGORITHM)


def test_a_well_formed_token_verifies() -> None:
    subject = uuid4()

    claims = verify_service_token(_token(sub=str(subject)), SECRET, now=NOW, expected_actor=ACTOR)

    assert claims.subject == subject
    assert claims.actor == ACTOR
    assert claims.scopes == frozenset({SCOPE_READ, SCOPE_PLAN_COMMIT})
    assert claims.expires_at == NOW + timedelta(minutes=5)


@pytest.mark.parametrize(
    ("overrides", "reason"),
    [
        ({"type": "access"}, "type"),
        ({"act": {}}, "act"),
        ({"scope": []}, "scope"),
        ({"exp": NOW + MAX_TTL + timedelta(seconds=1)}, "有效期"),
        ({"sub": "not-a-uuid"}, "sub"),
    ],
)
def test_malformed_claims_are_rejected(overrides: dict[str, object], reason: str) -> None:
    with pytest.raises(InvalidServiceTokenError, match=reason):
        verify_service_token(_token(**overrides), SECRET, now=NOW)


def test_an_expired_token_is_rejected() -> None:
    with pytest.raises(InvalidServiceTokenError):
        verify_service_token(_token(), SECRET, now=NOW + timedelta(minutes=6))


def test_a_token_signed_with_another_secret_is_rejected() -> None:
    with pytest.raises(InvalidServiceTokenError):
        verify_service_token(_token(), "another-secret-that-is-long-enough-9876543", now=NOW)


def test_a_foreign_actor_is_rejected_when_one_is_expected() -> None:
    with pytest.raises(InvalidServiceTokenError, match="act"):
        verify_service_token(_token(act={"sub": "someone-else"}), SECRET, now=NOW, expected_actor=ACTOR)
