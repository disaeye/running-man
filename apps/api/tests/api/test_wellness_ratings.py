from datetime import date
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from application.athletes.changes import HealthChange
from infrastructure.auth.models import Athlete
from main import app
from presentation.api.wellness import get_wellness_repo
from presentation.auth.deps import get_current_athlete


def _row(day: date, soreness: int | None) -> dict[str, object]:
    return {
        "day": day,
        "soreness": soreness,
        "resting_hr": None,
        "weight": None,
        "sleep_secs": None,
        "sleep_score": None,
        "fatigue": None,
        "hrv": None,
        "vo2max": None,
        "steps": None,
        "stress": None,
        "mood": None,
        "motivation": None,
        "source_readiness": None,
        "comments": None,
    }


@pytest.mark.no_db
async def test_wellness_rating_saves_soreness() -> None:
    """The endpoint hands the whole change to the use case.

    The use case owns the write and the note about what it invalidates, on
    one connection; the endpoint only passes the athlete, the reading and its
    repository along.
    """
    athlete = Athlete(uuid4(), "rating@example.com", "hash")

    class Repo:
        async def update_soreness(self, athlete_id: object, day: date, soreness: int | None) -> dict[str, object]:
            _ = athlete_id
            return _row(day, soreness)

    repo = Repo()
    app.dependency_overrides[get_current_athlete] = lambda: athlete
    app.dependency_overrides[get_wellness_repo] = lambda: repo
    try:
        with patch(
            "presentation.api.wellness.record_soreness",
            new_callable=AsyncMock,
            return_value=HealthChange(row=_row(date(2026, 10, 29), 3), generation=1),
        ) as record:
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
                response = await client.put(
                    "/api/v1/wellness/ratings",
                    json={"day": "2026-10-29", "soreness": 3},
                )
        assert response.status_code == 200
        assert response.json()["soreness"] == 3
        record.assert_awaited_once_with(athlete.id, date(2026, 10, 29), 3, repo)

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            bad_high = await client.put(
                "/api/v1/wellness/ratings",
                json={"day": "2026-10-29", "soreness": 5},
            )
            assert bad_high.status_code == 422
            bad_low = await client.put(
                "/api/v1/wellness/ratings",
                json={"day": "2026-10-29", "soreness": 0},
            )
            assert bad_low.status_code == 422
    finally:
        app.dependency_overrides.clear()
