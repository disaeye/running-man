"""Retrying one error type reruns only the items that failed in that phase."""

from __future__ import annotations

from types import SimpleNamespace
from uuid import UUID

import psycopg
import pytest

from application.integrations import sync_retry
from application.integrations.sync_retry import UnknownSyncJobError, retry_job_errors
from infrastructure.integrations.intervals.sync import StreamSyncResult
from infrastructure.integrations.intervals.sync_types import IntervalSyncResult
from infrastructure.repositories import sync_jobs
from infrastructure.repositories.derived_dirty_ranges import DirtyRangeRepo
from infrastructure.repositories.sync_jobs import SyncJobRepo
from tests.integration.test_sync_jobs import SOURCE, _delete_athlete, _new_athlete, _SyncPool

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]

CREDENTIALS: dict[str, object] = {"api_key": "k", "athlete_id": "i1"}
ERRORS: list[dict[str, object]] = [
    {"activity_id": "s2", "message": "fit download failed", "kind": "streams"},
    {"activity_id": "s1", "message": "fit download failed", "kind": "streams"},
    {"activity_id": "i1", "message": "intervals unavailable", "kind": "intervals"},
    {"activity_id": "w1", "message": "weather service down", "kind": "weather"},
]


async def _job_with_errors(db_conn: psycopg.Connection, athlete_id: UUID) -> UUID:
    job = await SyncJobRepo().create(athlete_id, SOURCE, "incremental", "manual", None, None, 0)
    job_id = UUID(str(job["id"]))
    # A real finished job: queued -> running -> partial, carrying its item errors.
    assert sync_jobs.mark_running(db_conn, job_id)
    sync_jobs.store_errors(db_conn, job_id, ERRORS)
    assert sync_jobs.finish_job(db_conn, job_id, "partial", None)
    db_conn.commit()
    return job_id


def _record(monkeypatch: pytest.MonkeyPatch, db_conn: psycopg.Connection) -> dict[str, list[str]]:
    """Stand in for the provider and weather calls, keeping what each one was asked."""
    calls: dict[str, list[str]] = {"streams": [], "intervals": [], "weather": []}

    async def _streams(
        _athlete: object, _client: object, _conn: object, ids: list[str], **_kw: object
    ) -> StreamSyncResult:
        calls["streams"].extend(ids)
        return StreamSyncResult(inserted=len(ids))

    async def _intervals(
        _athlete: object, _client: object, _conn: object, ids: list[str]
    ) -> IntervalSyncResult:
        calls["intervals"].extend(ids)
        return IntervalSyncResult(fetched=len(ids))

    def _weather(_conn: object, row: dict[str, object], _client: object) -> SimpleNamespace:
        calls["weather"].append(str(row["activity_id"]))
        return SimpleNamespace(written=True, error=None)

    monkeypatch.setattr(sync_retry, "get_sync_pool", lambda: _SyncPool(db_conn))
    monkeypatch.setattr(sync_retry, "sync_activity_streams", _streams)
    monkeypatch.setattr(sync_retry, "sync_activity_intervals", _intervals)
    monkeypatch.setattr(sync_retry, "fetch_for_activity", _weather)
    monkeypatch.setattr(
        sync_retry,
        "activities_without_weather",
        lambda _conn, _athlete: [{"activity_id": "w1"}, {"activity_id": "w9"}],
    )
    return calls


async def test_each_kind_retries_only_its_own_failed_items(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete_id = _new_athlete(db_conn)
    job_id = await _job_with_errors(db_conn, athlete_id)
    calls = _record(monkeypatch, db_conn)

    streams = await retry_job_errors(athlete_id, SOURCE, job_id, "streams", None, CREDENTIALS)
    assert (streams.kind, streams.retried, streams.failed) == ("streams", 2, 0)
    assert calls == {"streams": ["s1", "s2"], "intervals": [], "weather": []}
    assert await DirtyRangeRepo().pending(athlete_id) != []

    intervals = await retry_job_errors(athlete_id, SOURCE, job_id, "intervals", None, CREDENTIALS)
    assert (intervals.retried, intervals.failed) == (1, 0)
    weather = await retry_job_errors(athlete_id, SOURCE, job_id, "weather", None, CREDENTIALS)
    assert (weather.retried, weather.failed) == (1, 0)
    assert calls == {"streams": ["s1", "s2"], "intervals": ["i1"], "weather": ["w1"]}
    _delete_athlete(db_conn, athlete_id)


async def test_one_item_and_nothing_to_retry(
    db_conn: psycopg.Connection, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete_id = _new_athlete(db_conn)
    job_id = await _job_with_errors(db_conn, athlete_id)
    calls = _record(monkeypatch, db_conn)

    single = await retry_job_errors(athlete_id, SOURCE, job_id, "streams", "s2", CREDENTIALS)
    assert (single.retried, single.failed) == (1, 0) and calls["streams"] == ["s2"]

    none = await retry_job_errors(athlete_id, SOURCE, job_id, "streams", "nope", CREDENTIALS)
    assert (none.retried, none.failed) == (0, 0) and calls["streams"] == ["s2"]

    with pytest.raises(UnknownSyncJobError):
        await retry_job_errors(athlete_id, "strava", job_id, "streams", None, CREDENTIALS)
    _delete_athlete(db_conn, athlete_id)
