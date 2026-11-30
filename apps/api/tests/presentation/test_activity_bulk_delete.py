"""Source clearing routes all writes through one transaction."""

from contextlib import nullcontext
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest

from application.activities import bulk_delete
from domain.derived_scopes import ACTIVITY_CHANGE_SCOPES
from infrastructure.repositories.activity import ActivityRepo
from infrastructure.repositories.integrations import UserIntegrationRepo


@pytest.mark.parametrize(
    ("source", "sources", "clear_wellness"),
    [
        ("upload", ["fit", "gpx", "tcx"], False),
        ("intervals_icu", ["intervals_icu"], True),
        (None, None, True),
    ],
)
@pytest.mark.no_db
async def test_clear_activities_uses_one_connection(
    source: str | None,
    sources: list[str] | None,
    clear_wellness: bool,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner = uuid4()
    conn = object()
    pool = MagicMock()
    pool.connection.return_value = nullcontext(conn)
    repo = AsyncMock(spec=ActivityRepo)
    integrations = AsyncMock(spec=UserIntegrationRepo)
    wellness = AsyncMock()
    rejections = AsyncMock()
    invalidate = AsyncMock(return_value=7)
    monkeypatch.setattr(bulk_delete, "open_pool", AsyncMock())
    monkeypatch.setattr(bulk_delete, "get_pool", lambda: pool)
    monkeypatch.setattr(bulk_delete, "clear_wellness", wellness)
    monkeypatch.setattr(bulk_delete, "clear_rejections", rejections)
    monkeypatch.setattr(bulk_delete, "record_invalidation", invalidate)

    generation = await bulk_delete.clear_activities(owner, repo, integrations, source)

    assert generation == 7
    if sources is None:
        repo.delete_all.assert_awaited_once_with(owner, conn=conn)
        repo.delete_by_source.assert_not_awaited()
    else:
        assert [call.args for call in repo.delete_by_source.await_args_list] == [
            (owner, key) for key in sources
        ]
        assert all(call.kwargs == {"conn": conn} for call in repo.delete_by_source.await_args_list)
        repo.delete_all.assert_not_awaited()
    if clear_wellness:
        wellness.assert_awaited_once_with(conn, owner)
        integrations.clear_sync_state.assert_awaited_once_with(owner, source, conn=conn)
    else:
        wellness.assert_not_awaited()
        integrations.clear_sync_state.assert_not_awaited()
    rejections.assert_awaited_once_with(conn, owner, sources)
    invalidate.assert_awaited_once_with(
        conn, owner, ACTIVITY_CHANGE_SCOPES, "clear:all" if source is None else "clear:source"
    )
