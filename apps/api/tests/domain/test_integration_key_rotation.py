"""Versioned credential migration and reversal without production keys."""

import pytest
from cryptography.exceptions import InvalidTag

from infrastructure.auth.settings import settings
from infrastructure.integrations.crypto import decrypt, encrypt, rotate_ciphertext

DATA: dict[str, object] = {"api_key": "fixture-only", "athlete": "42"}
LEGACY = "unit-test-user-key-that-is-long-enough"
NEW = "unit-test-integration-key-that-is-long-enough"


def test_legacy_migration_and_rollback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "jwt_secret", LEGACY)
    monkeypatch.setattr(settings, "integration_secrets_key", None)
    legacy = encrypt(DATA)
    monkeypatch.setattr(settings, "integration_secrets_key", NEW)
    assert decrypt(legacy) == DATA
    assert encrypt(DATA).startswith("v2:")
    migrated = rotate_ciphertext(legacy)
    assert migrated.startswith("v2:") and decrypt(migrated) == DATA
    assert rotate_ciphertext(migrated) == migrated
    rollback = rotate_ciphertext(migrated, to_legacy=True)
    assert rotate_ciphertext(rollback, to_legacy=True) == rollback
    monkeypatch.setattr(settings, "integration_secrets_key", None)
    assert decrypt(rollback) == DATA
    with pytest.raises(ValueError, match="INTEGRATION_SECRETS_KEY"):
        decrypt(migrated)


def test_versioned_credentials_survive_cookie_key_rotation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "jwt_secret", LEGACY)
    monkeypatch.setattr(settings, "integration_secrets_key", NEW)
    current = encrypt(DATA)
    monkeypatch.setattr(settings, "jwt_secret", "another-test-cookie-key-long-enough")
    assert decrypt(current) == DATA
    monkeypatch.setattr(settings, "integration_secrets_key", "a-different-test-key-long-enough")
    with pytest.raises(InvalidTag):
        decrypt(current)


def test_no_key_reuse_or_fallback_for_wrong_version(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "jwt_secret", LEGACY)
    monkeypatch.setattr(settings, "integration_secrets_key", None)
    legacy = encrypt(DATA)
    monkeypatch.setattr(settings, "integration_secrets_key", NEW)
    with pytest.raises(InvalidTag):
        decrypt("v2:" + legacy)
    monkeypatch.setattr(settings, "integration_secrets_key", LEGACY)
    with pytest.raises(ValueError, match="independently"):
        encrypt(DATA)
