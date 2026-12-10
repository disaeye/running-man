"""Versioned AES-GCM for integration credentials; legacy JWT ciphertext is read only by format."""

from __future__ import annotations

import json
import os
from base64 import b64decode, b64encode
from hashlib import sha256
from typing import cast

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from infrastructure.auth.settings import settings

NONCE_BYTES = 12
_PREFIX = "v2:"
_AAD = b"running-man:user-integrations:v2"


def _legacy_cipher() -> AESGCM:
    return AESGCM(sha256(settings.jwt_secret.encode()).digest())


def _independent_cipher() -> AESGCM:
    secret = settings.integration_secrets_key
    if secret is None or secret == settings.jwt_secret:
        raise ValueError("INTEGRATION_SECRETS_KEY must be configured independently of JWT_SECRET")
    return AESGCM(sha256(secret.encode()).digest())


def _seal(data: dict[str, object], cipher: AESGCM, aad: bytes | None = None) -> str:
    nonce = os.urandom(NONCE_BYTES)
    plain = json.dumps(data, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode()
    return b64encode(nonce + cipher.encrypt(nonce, plain, aad)).decode("ascii")


def encrypt(data: dict[str, object]) -> str:
    if settings.integration_secrets_key is None:
        # Compatibility before migration; required gate for enabling internal Agent traffic.
        return _seal(data, _legacy_cipher())
    return _PREFIX + _seal(data, _independent_cipher(), _AAD)


def decrypt(data: str) -> dict[str, object]:
    versioned = data.startswith(_PREFIX)
    payload = data.removeprefix(_PREFIX) if versioned else data
    cipher = _independent_cipher() if versioned else _legacy_cipher()
    raw = b64decode(payload, validate=True)
    plaintext = cipher.decrypt(raw[:NONCE_BYTES], raw[NONCE_BYTES:], _AAD if versioned else None)
    value = cast(object, json.loads(plaintext))
    if not isinstance(value, dict):
        raise ValueError("encrypted credentials must decode to an object")
    return cast("dict[str, object]", value)


def rotate_ciphertext(data: str, *, to_legacy: bool = False) -> str:
    """Convert or reverse a stored ciphertext, idempotently, after authenticating it."""
    plain = decrypt(data)
    if to_legacy:
        return _seal(plain, _legacy_cipher()) if data.startswith(_PREFIX) else data
    return data if data.startswith(_PREFIX) else _PREFIX + _seal(plain, _independent_cipher(), _AAD)
