"""Credential key rotation against stored rows; no production data or keys."""

import json
from uuid import uuid4

import psycopg
import pytest

from infrastructure.auth.settings import settings
from infrastructure.integrations.crypto import decrypt, encrypt, rotate_ciphertext

pytestmark = pytest.mark.no_db

LEGACY = "legacy-user-session-key-for-tests-only"
NEW = "independent-integration-key-for-tests"


def _ciphertext(conn: psycopg.Connection, athlete: object, *, set: str | None = None) -> str:
    with conn.cursor() as cur:
        if set is not None:
            cur.execute(
                "UPDATE user_integrations SET credentials = jsonb_set(credentials, '{ciphertext}', to_jsonb(%s::text)) WHERE athlete_id = %s",
                (set, athlete),
            )
            conn.commit()
        cur.execute("SELECT credentials->>'ciphertext' FROM user_integrations WHERE athlete_id = %s", (athlete,))
        row = cur.fetchone()
    assert row is not None
    return str(row[0])


def test_round_trip_stored_ciphertext_both_ways(db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch) -> None:
    athlete = uuid4()
    monkeypatch.setattr(settings, "jwt_secret", LEGACY)
    monkeypatch.setattr(settings, "integration_secrets_key", None)
    legacy = encrypt({"api_key": "fixture-secret"})
    with db_conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (athlete, f"rotation-{athlete}@example.com"),
        )
        cur.execute(
            "INSERT INTO user_integrations (athlete_id, source, connected, credentials) VALUES (%s, 'intervals_icu', true, %s::jsonb)",
            (athlete, json.dumps({"ciphertext": legacy})),
        )
    db_conn.commit()
    assert not _ciphertext(db_conn, athlete).startswith("v2:")

    monkeypatch.setattr(settings, "integration_secrets_key", NEW)
    migrated = rotate_ciphertext(_ciphertext(db_conn, athlete))
    _ciphertext(db_conn, athlete, set=migrated)
    assert decrypt(_ciphertext(db_conn, athlete)) == {"api_key": "fixture-secret"}
    assert rotate_ciphertext(_ciphertext(db_conn, athlete)) == migrated

    _ciphertext(db_conn, athlete, set=rotate_ciphertext(_ciphertext(db_conn, athlete), to_legacy=True))
    monkeypatch.setattr(settings, "integration_secrets_key", None)
    assert decrypt(_ciphertext(db_conn, athlete)) == {"api_key": "fixture-secret"}
    # A v2 row without the independent key configured is refused, never downgraded.
    with pytest.raises(ValueError, match="INTEGRATION_SECRETS_KEY"):
        decrypt(migrated)
