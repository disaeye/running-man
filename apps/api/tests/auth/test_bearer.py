"""The header variant of the athlete dependency, for MCP and internal callers."""

from __future__ import annotations

from collections.abc import AsyncIterator
from uuid import uuid4

import psycopg
import pytest
from fastapi import HTTPException
from starlette.requests import Request

from domain.auth.constants import JWT_ALGORITHM
from domain.auth.tokens import create_access_token, create_refresh_token
from infrastructure.auth.models import Athlete
from infrastructure.db.pool import open_pool
from presentation.auth.bearer import get_current_athlete_from_headers
from tests.integration.plan_generation_helpers import delete_athlete, seed_athlete

pytestmark = [pytest.mark.no_db]
SECRET = "bearer-test-secret-that-is-long-enough-0123456789"


def _request(token: str | None) -> Request:
    headers: list[tuple[bytes, bytes]] = (
        [(b"authorization", f"Bearer {token}".encode())] if token else []
    )
    return Request(
        {"type": "http", "method": "GET", "url": "http://test/mcp", "headers": headers}
    )


@pytest.fixture
async def athlete(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Athlete]:
    from infrastructure.auth import settings as auth_settings

    monkeypatch.setattr(auth_settings.settings, "jwt_secret", SECRET)
    athlete = Athlete(uuid4(), f"bearer-{uuid4()}@example.com", "hash", timezone="UTC")
    seed_athlete(db_conn, athlete)
    await open_pool()
    try:
        yield athlete
    finally:
        delete_athlete(db_conn, athlete.id)


async def test_a_valid_access_token_resolves_the_athlete(athlete: Athlete) -> None:
    resolved = await get_current_athlete_from_headers(
        _request(create_access_token(athlete.id, SECRET))
    )

    assert resolved.id == athlete.id


async def test_a_missing_token_is_unauthorized() -> None:
    with pytest.raises(HTTPException) as caught:
        await get_current_athlete_from_headers(_request(None))

    assert caught.value.status_code == 401


async def test_a_refresh_token_is_not_an_access_token(athlete: Athlete) -> None:
    with pytest.raises(HTTPException) as caught:
        await get_current_athlete_from_headers(_request(create_refresh_token(athlete.id, SECRET)))

    assert caught.value.status_code == 401


async def test_a_token_for_an_unknown_athlete_is_unauthorized() -> None:
    with pytest.raises(HTTPException) as caught:
        await get_current_athlete_from_headers(_request(create_access_token(uuid4(), SECRET)))

    assert caught.value.status_code == 401


def test_algorithm_is_pinned() -> None:
    assert JWT_ALGORITHM == "HS256"
