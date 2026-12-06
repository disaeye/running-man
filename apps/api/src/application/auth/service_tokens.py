"""Service tokens: how the agent service proves who it acts for and what it may do.

Two paths reach the data service from the agent. The interactive one forwards
the athlete's own access token, so identity is never a header that merely
asserts a user id. The background-job path has no user request: the agent
service mints a short-lived token naming the athlete in ``sub`` and itself in
``act`` (RFC 8693 token exchange shape), with explicit scopes.

Service tokens are HS256 JWTs signed with ``AGENT_SERVICE_SECRET`` — a
different key from ``JWT_SECRET``, which also encrypts stored integration
credentials and therefore never leaves the data service.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Final
from uuid import UUID

import jwt

from domain.auth.constants import JWT_ALGORITHM

SERVICE_TOKEN_TYPE: Final = "service"
MAX_TTL: Final = timedelta(minutes=10)

SCOPE_READ: Final = "mcp:read"
SCOPE_PLAN_VALIDATE: Final = "mcp:plan:validate"
SCOPE_PLAN_COMMIT: Final = "mcp:plan:commit"
SCOPE_RPE_WRITE: Final = "mcp:rpe:write"
SCOPE_NOTIFY_WRITE: Final = "mcp:notify:write"
KNOWN_SCOPES: Final[frozenset[str]] = frozenset(
    {SCOPE_READ, SCOPE_PLAN_VALIDATE, SCOPE_PLAN_COMMIT, SCOPE_RPE_WRITE, SCOPE_NOTIFY_WRITE}
)


class InvalidServiceTokenError(ValueError):
    """The token is not a service token this service issued and still honours."""


@dataclass(frozen=True)
class ServiceClaims:
    subject: UUID
    actor: str
    scopes: frozenset[str]
    expires_at: datetime


def verify_service_token(
    token: str,
    secret: str,
    *,
    now: datetime | None = None,
    expected_actor: str | None = None,
) -> ServiceClaims:
    """Decode and vet a service token; every failure names what was wrong."""
    moment = now or datetime.now(UTC)
    try:
        claims = jwt.decode(
            token, secret, algorithms=[JWT_ALGORITHM], options={"verify_exp": False}
        )
    except jwt.PyJWTError as error:
        raise InvalidServiceTokenError("服务令牌无效") from error
    if claims.get("type") != SERVICE_TOKEN_TYPE:
        raise InvalidServiceTokenError("令牌 type 不是服务令牌")
    try:
        subject = UUID(str(claims["sub"]))
    except (KeyError, ValueError) as error:
        raise InvalidServiceTokenError("sub 必须是运动员 UUID") from error
    actor = _actor(claims)
    if expected_actor is not None and actor != expected_actor:
        raise InvalidServiceTokenError(f"act 不是预期的服务：{expected_actor}")
    scopes = _scopes(claims)
    expires = _expiry(claims, moment)
    return ServiceClaims(subject, actor, scopes, expires)


def _actor(claims: dict[str, object]) -> str:
    act = claims.get("act")
    actor = act.get("sub") if isinstance(act, dict) else None
    if not isinstance(actor, str) or not actor:
        raise InvalidServiceTokenError("缺少 act（调用方服务身份）")
    return actor


def _scopes(claims: dict[str, object]) -> frozenset[str]:
    scope = claims.get("scope")
    if not isinstance(scope, list) or not scope:
        raise InvalidServiceTokenError("scope 必须是非空的权限列表")
    if any(not isinstance(item, str) or item not in KNOWN_SCOPES for item in scope):
        raise InvalidServiceTokenError("scope 含未知权限")
    return frozenset(str(item) for item in scope)


def _expiry(claims: dict[str, object], now: datetime) -> datetime:
    issued = _timestamp(claims.get("iat"), "iat")
    expires = _timestamp(claims.get("exp"), "exp")
    if expires - issued > MAX_TTL:
        raise InvalidServiceTokenError(f"有效期超过 {int(MAX_TTL.total_seconds() // 60)} 分钟")
    if expires < now:
        raise InvalidServiceTokenError("服务令牌已过期")
    return expires


def _timestamp(value: object, field: str) -> datetime:
    if isinstance(value, int | float) and not isinstance(value, bool):
        return datetime.fromtimestamp(value, tz=UTC)
    raise InvalidServiceTokenError(f"{field} 必须是时间戳")
