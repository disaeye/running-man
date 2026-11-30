"""HTTP-level tests for ``PATCH /activities/{activity_id}/rpe``.

The perceived exertion the athlete reports reaches the session
classification, so the endpoint writes the value and records what it
invalidates in one transaction. These tests pin that contract: the value is
written, the note is asked for, and a value outside the scale never reaches
either.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest

from application.activities.changes import ActivityChange, ActivityNotFoundError
from infrastructure.auth.models import Athlete
from tests.api.activities_endpoint_helpers import _FakeRepo, _patch, _use_repo

ATHLETE_A = Athlete(uuid4(), "a@example.com", "hash")


# ---------------------------------------------------------------------------
# PATCH /activities/{activity_id}/rpe
# ---------------------------------------------------------------------------


@pytest.mark.no_db
async def test_update_activity_rpe() -> None:
    _use_repo(ATHLETE_A, _FakeRepo(owner_id=ATHLETE_A.id))

    with patch(
        "presentation.api.activity_rpe.set_reported_rpe",
        new_callable=AsyncMock,
        return_value=ActivityChange(generation=1),
    ) as save:
        response = await _patch("/api/v1/activities/run-1/rpe", {"rpe": 7})

    assert response.status_code == 200
    assert response.json() == {"activity_id": "run-1", "rpe": 7}
    save.assert_awaited_once_with(ATHLETE_A.id, "run-1", 7)


@pytest.mark.no_db
async def test_update_activity_rpe_can_be_cleared() -> None:
    _use_repo(ATHLETE_A, _FakeRepo(owner_id=ATHLETE_A.id))

    with patch(
        "presentation.api.activity_rpe.set_reported_rpe",
        new_callable=AsyncMock,
        return_value=ActivityChange(generation=1),
    ):
        response = await _patch("/api/v1/activities/run-1/rpe", {"rpe": None})

    assert response.status_code == 200
    assert response.json() == {"activity_id": "run-1", "rpe": None}


@pytest.mark.no_db
async def test_update_activity_rpe_rejects_out_of_range() -> None:
    _use_repo(ATHLETE_A, _FakeRepo(owner_id=ATHLETE_A.id))

    with patch(
        "presentation.api.activity_rpe.set_reported_rpe",
        new_callable=AsyncMock,
        return_value=ActivityChange(generation=1),
    ) as save:
        response = await _patch("/api/v1/activities/run-1/rpe", {"rpe": 11})

    assert response.status_code == 422
    save.assert_not_awaited()


@pytest.mark.no_db
async def test_update_activity_rpe_not_found() -> None:
    _use_repo(ATHLETE_A, _FakeRepo(owner_id=ATHLETE_A.id))

    with patch(
        "presentation.api.activity_rpe.set_reported_rpe",
        new_callable=AsyncMock,
        side_effect=ActivityNotFoundError("missing"),
    ):
        response = await _patch("/api/v1/activities/missing/rpe", {"rpe": 5})

    assert response.status_code == 404
