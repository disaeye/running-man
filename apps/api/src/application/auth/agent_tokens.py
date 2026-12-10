"""ADR-0010 internal delegation. User session JWTs are not accepted here."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

from application.auth.service_tokens import (
    CLOCK_SKEW,
    KNOWN_SCOPES,
    MAX_TTL,
    SCOPE_AGENT_ADMIN_WRITE,
    SCOPE_AGENT_DRAFT_CONFIRM,
    SCOPE_PLAN_COMMIT,
    InvalidServiceTokenError,
)

_KIND = "agent-service"
_ALGORITHM = "EdDSA"
_HIGH_RISK = frozenset({SCOPE_AGENT_ADMIN_WRITE, SCOPE_AGENT_DRAFT_CONFIRM, SCOPE_PLAN_COMMIT})
_SHORT_TTL = timedelta(minutes=2)
ED25519_SEED_BYTES = 32


@dataclass(frozen=True)
class AgentRequestBinding:
    method: str
    path: str
    body_sha256: str
    operation_id: UUID

    @classmethod
    def from_request(
        cls, method: str, path: str, body: bytes, operation_id: UUID,
    ) -> AgentRequestBinding:
        return cls(method.upper(), path, hashlib.sha256(body).hexdigest(), operation_id)

    def claims(self) -> dict[str, str]:
        return {
            "method": self.method, "path": self.path,
            "body_sha256": self.body_sha256, "operation_id": str(self.operation_id),
        }


@dataclass(frozen=True)
class AgentTokenPolicy:
    issuer: str
    audience: str
    actor: str
    scopes: frozenset[str]

    def __post_init__(self) -> None:
        if not self.issuer or not self.audience or not self.actor:
            raise ValueError("issuer, audience and actor are required")
        if not self.scopes or not self.scopes <= KNOWN_SCOPES:
            raise ValueError("an explicit set of known scopes is required")


@dataclass(frozen=True)
class AgentVerifierKey:
    public_key: Ed25519PublicKey
    policy: AgentTokenPolicy


@dataclass(frozen=True)
class AgentGrant:
    subject: UUID
    scope: str
    expires_at: datetime
    operation_id: UUID | None = None
    actor: str = ""


@dataclass(frozen=True)
class AgentSigner:
    kid: str
    private_key: Ed25519PrivateKey
    policy: AgentTokenPolicy

    def issue(
        self, subject: UUID, scope: str, *, binding: AgentRequestBinding | None = None,
        now: datetime | None = None,
    ) -> str:
        _expect_scope(self.policy, scope)
        _require_binding(scope, binding)
        issued = int((now or datetime.now(UTC)).timestamp())
        claims: dict[str, object] = {
            "type": _KIND, "iss": self.policy.issuer, "aud": self.policy.audience,
            "act": {"sub": self.policy.actor}, "sub": str(subject), "scope": [scope],
            "iat": issued, "exp": issued + int(_ttl(scope).total_seconds()),
        }
        if binding is not None:
            claims.update({"request": binding.claims(), "jti": str(binding.operation_id)})
        return jwt.encode(claims, self.private_key, algorithm=_ALGORITHM, headers={"kid": self.kid})


@dataclass(frozen=True)
class AgentTokenVerifier:
    keys: Mapping[str, AgentVerifierKey]
    audience: str

    def verify(
        self, token: str, required_scope: str, *, subject: UUID | None = None,
        binding: AgentRequestBinding | None = None, now: datetime | None = None,
    ) -> AgentGrant:
        """Verify token and request binding; the writer must persist the operation result."""
        key = self._trusted_key(token)
        _expect_scope(key.policy, required_scope)
        claims = _decode(token, key)
        if claims.get("act") != {"sub": key.policy.actor} or claims.get("type") != _KIND:
            raise InvalidServiceTokenError("令牌类型或调用方不匹配")
        if claims.get("scope") != [required_scope]:
            raise InvalidServiceTokenError("令牌作用域不匹配")
        principal = _subject(claims, subject)
        expires_at = _expiry(claims, now or datetime.now(UTC), required_scope)
        _check_request(claims, required_scope, binding)
        operation_id = binding.operation_id if binding else None
        return AgentGrant(
            principal, required_scope, expires_at, operation_id, actor=key.policy.actor
        )

    def _trusted_key(self, token: str) -> AgentVerifierKey:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as error:
            raise InvalidServiceTokenError("服务令牌头无效") from error
        if header.get("alg") != _ALGORITHM or set(header) != {"alg", "kid", "typ"}:
            raise InvalidServiceTokenError("服务令牌头不受信任")
        kid = header.get("kid")
        key = self.keys.get(kid) if isinstance(kid, str) else None
        if key is None or key.policy.audience != self.audience:
            raise InvalidServiceTokenError("服务令牌密钥不受信任")
        return key


def _decode(token: str, key: AgentVerifierKey) -> dict[str, object]:
    try:
        return jwt.decode(
            token, key.public_key, algorithms=[_ALGORITHM],
            issuer=key.policy.issuer, audience=key.policy.audience,
            options={
                "strict_aud": True, "verify_iat": False, "verify_exp": False,
                "require": ["sub", "iss", "aud", "type", "act", "scope", "iat", "exp"],
            },
        )
    except jwt.PyJWTError as error:
        raise InvalidServiceTokenError("服务令牌无效") from error


def _subject(claims: dict[str, object], expected: UUID | None) -> UUID:
    try:
        subject = UUID(str(claims["sub"]))
    except ValueError as error:
        raise InvalidServiceTokenError("服务令牌主体必须是 UUID") from error
    if expected is not None and subject != expected:
        raise InvalidServiceTokenError("服务令牌主体不匹配")
    return subject


def _expect_scope(policy: AgentTokenPolicy, required: str) -> None:
    if required not in policy.scopes:
        raise InvalidServiceTokenError("此签发方无权授予所需作用域")


def _require_binding(scope: str, binding: AgentRequestBinding | None) -> None:
    if scope in _HIGH_RISK and binding is None:
        raise InvalidServiceTokenError("高权限请求必须有操作绑定")
    if binding is not None and not re.fullmatch(r"[0-9a-f]{64}", binding.body_sha256):
        raise InvalidServiceTokenError("请求摘要无效")


def _check_request(
    claims: dict[str, object], scope: str, binding: AgentRequestBinding | None,
) -> None:
    _require_binding(scope, binding)
    if binding is not None:
        if (
            claims.get("request") != binding.claims()
            or claims.get("jti") != str(binding.operation_id)
        ):
            raise InvalidServiceTokenError("操作标识或请求内容不匹配")
    elif "request" in claims or "jti" in claims:
        raise InvalidServiceTokenError("此凭据必须按绑定请求使用")


def _ttl(scope: str) -> timedelta:
    return _SHORT_TTL if scope in _HIGH_RISK else MAX_TTL


def _expiry(claims: dict[str, object], now: datetime, scope: str) -> datetime:
    issued, expires = claims["iat"], claims["exp"]
    if type(issued) is not int or type(expires) is not int:
        raise InvalidServiceTokenError("服务令牌时间必须是整数秒")
    if expires <= issued or expires - issued > _ttl(scope).total_seconds():
        raise InvalidServiceTokenError("服务令牌有效期无效")
    if expires <= now.timestamp() or issued > (now + CLOCK_SKEW).timestamp():
        raise InvalidServiceTokenError("服务令牌已过期或尚不可用")
    return datetime.fromtimestamp(expires, tz=UTC)


def signer_from_seed(kid: str, seed: bytes, policy: AgentTokenPolicy) -> AgentSigner:
    """Build a signer from a 32-byte Ed25519 seed (the form stored in configuration)."""
    if len(seed) != ED25519_SEED_BYTES:
        raise ValueError(f"Ed25519 seed for kid {kid!r} must be 32 bytes")
    return AgentSigner(kid, Ed25519PrivateKey.from_private_bytes(seed), policy)


def public_key_from_seed(seed: bytes) -> Ed25519PublicKey:
    if len(seed) != ED25519_SEED_BYTES:
        raise ValueError("Ed25519 seed must be 32 bytes")
    return Ed25519PrivateKey.from_private_bytes(seed).public_key()
