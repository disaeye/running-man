"""Exercise Intervals.icu activity identity against the migrated database."""

from datetime import UTC, date, datetime
from uuid import uuid4

import httpx
import psycopg
import pytest

from infrastructure.integrations.intervals.client import IntervalsClient
from infrastructure.integrations.intervals.sync import sync_incremental_window
from infrastructure.integrations.intervals.sync_streams import sync_activity_streams
from tests.factories.fit_generator import generate_fit_stream


class _Provider:
    def __init__(self, *rows: dict[str, object]) -> None:
        self.rows = list(rows)

    async def get_activities(
        self, athlete_id: int | str, oldest: str, newest: str
    ) -> list[dict[str, object]]:
        return self.rows


class _FitProvider:
    def __init__(self) -> None:
        self.downloads: list[str] = []

    async def download_fit(self, activity_id: str) -> bytes:
        self.downloads.append(activity_id)
        return generate_fit_stream(duration_seconds=3)


def _owner(conn: psycopg.Connection) -> str:
    owner = str(uuid4())
    conn.execute(
        "INSERT INTO athletes (id, email, password_hash, timezone) VALUES (%s, %s, 'hash', 'UTC')",
        (owner, f"sync-identity-{owner}@example.test"),
    )
    return owner


def _activity(remote_id: str, start: str) -> dict[str, object]:
    return {"id": remote_id, "start_date": start, "type": "Run", "distance": 5000, "moving_time": 1800}


def _rows(conn: psycopg.Connection, owner: str) -> list[tuple[object, ...]]:
    return conn.execute(
        "SELECT activity_id, start_time, external_id, ignored_at IS NOT NULL "
        "FROM activity_summary WHERE athlete_id = %s ORDER BY external_id",
        (owner,),
    ).fetchall()


@pytest.mark.asyncio
async def test_provider_time_correction_preserves_id_links_and_fit_routing(
    db_conn: psycopg.Connection,
) -> None:
    owner = _owner(db_conn)
    other = _owner(db_conn)
    first = _activity("i-time-correction", "2026-06-15T10:00:00Z")
    day = date(2026, 6, 15)
    for athlete in (owner, other):
        await sync_incremental_window(athlete, _Provider(first), db_conn, day, day)
    [(local_id, _, external_id, _)] = _rows(db_conn, owner)
    other_before = _rows(db_conn, other)
    assert isinstance(local_id, str) and local_id != first["id"]
    assert other_before[0][0] != local_id
    db_conn.execute("UPDATE activity_summary SET ignored_at = now() WHERE athlete_id = %s", (owner,))
    db_conn.execute(
        "INSERT INTO training_calendar (athlete_id, event_id, start_time, category, "
        "status, done, linked_activity_id) VALUES (%s, %s, %s, 'workout', 'completed', true, %s)",
        (owner, f"identity-{owner}", first["start_date"], local_id),
    )

    corrected = _activity("i-time-correction", "2026-06-16T10:00:00Z")
    next_day = date(2026, 6, 16)
    result = await sync_incremental_window(owner, _Provider(corrected), db_conn, next_day, next_day)
    assert result.deduplicated == 1
    assert _rows(db_conn, owner) == [(local_id, datetime(2026, 6, 16, 10, tzinfo=UTC), external_id, True)]
    assert _rows(db_conn, other) == other_before
    link = db_conn.execute(
        "SELECT linked_activity_id FROM training_calendar WHERE athlete_id = %s", (owner,)
    ).fetchone()
    assert link == (local_id,)

    fit = _FitProvider()
    streams = await sync_activity_streams(owner, fit, db_conn, [local_id], force=True)
    assert not streams.errors and streams.inserted > 0
    assert fit.downloads == [first["id"]]
    stored = db_conn.execute(
        "SELECT DISTINCT activity_id FROM activity_streams WHERE athlete_id = %s", (owner,)
    ).fetchall()
    assert stored == [(local_id,)]


@pytest.mark.asyncio
@pytest.mark.parametrize("empty", [False, True])
async def test_unverified_window_never_deletes_missing_provider_record(
    db_conn: psycopg.Connection, empty: bool,
) -> None:
    owner = _owner(db_conn)
    day = date(2026, 6, 15)
    first = _activity("i-hidden-on-page", "2026-06-15T10:00:00Z")
    second = _activity("i-visible-on-page", "2026-06-15T12:00:00Z")
    await sync_incremental_window(owner, _Provider(first, second), db_conn, day, day)
    before = _rows(db_conn, owner)
    assert len(before) == 2

    page = _Provider() if empty else _Provider(second)
    result = await sync_incremental_window(owner, page, db_conn, day, day)
    assert result.ghosts_deleted == 0
    assert _rows(db_conn, owner) == before


class _NoopLimiter:
    async def acquire(self) -> None:
        pass


@pytest.mark.asyncio
@pytest.mark.parametrize("cap", [False, True])
async def test_reconcile_requires_an_uncapped_window_and_confirmed_404(
    db_conn: psycopg.Connection, cap: bool,
) -> None:
    owner, other = _owner(db_conn), _owner(db_conn)
    day = date(2026, 6, 15)
    before = [_activity(f"i-{suffix}", "2026-06-15T10:00:00Z") for suffix in ("gone", "moved", "403")]
    for athlete in (owner, other):
        await sync_incremental_window(athlete, _Provider(*before), db_conn, day, day)
    other_before = _rows(db_conn, other)
    checked: list[str] = []

    async def handle(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/athlete/upstream/activities"):
            assert request.url.params["oldest"] == request.url.params["newest"] == day.isoformat()
            limit = request.url.params.get("limit")
            if cap and limit:
                return httpx.Response(200, json=[
                    _activity(f"i-probe-{i}", "2026-06-15T10:00:00Z") for i in range(int(limit))
                ])
            return httpx.Response(200, json=[])
        if path.endswith("/fit-file"):
            return httpx.Response(200, content=generate_fit_stream(duration_seconds=3))
        checked.append(path)
        if path.endswith("/i-moved"):
            return httpx.Response(200, json=_activity("i-moved", "2026-06-16T12:00:00Z"))
        return httpx.Response(404 if path.endswith("/i-gone") else 403)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http:
        client = IntervalsClient(
            api_key="test", athlete_id="upstream", client=http, rate_limiter=_NoopLimiter()
        )
        result = await sync_incremental_window(owner, client, db_conn, day, day)

    assert result.ghosts_deleted == (0 if cap else 1)
    remaining = {row[2] for row in _rows(db_conn, owner)}
    assert remaining == ({"app:i-moved", "app:i-403", "app:i-gone"} if cap else {"app:i-moved", "app:i-403"})
    assert _rows(db_conn, other) == other_before
    assert set(checked) == (set() if cap else {f"/api/v1/activity/i-{n}" for n in ("gone", "moved", "403")})
