from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from application.thresholds.effective import EffectiveThreshold, EffectiveThresholds
from domain.thresholds.resolver import ThresholdStep
from infrastructure.auth.models import Athlete
from main import app
from presentation.api import insights
from presentation.auth.deps import get_current_athlete


@pytest.mark.no_db
@pytest.mark.asyncio
@pytest.mark.parametrize("sampled", [False, True])
async def test_weekly_hr_zones_exclude_session_mean(
    monkeypatch: pytest.MonkeyPatch, sampled: bool
) -> None:
    athlete = Athlete(uuid4(), "sampled-zones@example.test", "unused", timezone="UTC")
    older_run = str(uuid4())
    newer_run = str(uuid4())
    summary_run = str(uuid4())
    ride = str(uuid4())

    async def inputs(
        athlete_id: UUID, start: date, end: date
    ) -> tuple[list[dict[str, object]], list[dict[str, object]], list[dict[str, object]]]:
        assert athlete_id == athlete.id
        assert (start, end) == (date(2026, 11, 2), date(2026, 11, 8))
        return (
            [],
            [
                {
                    "activity_id": activity_id,
                    "sport": sport,
                    "start_time": datetime(2026, 11, day, 10, tzinfo=UTC),
                    "duration_s": duration,
                    "avg_hr": 195,
                }
                for activity_id, sport, day, duration in (
                    (older_run, "Run", 2, 600),
                    (newer_run, "Run", 5, 600),
                    (summary_run, "Run", 6, 5400),
                    (ride, "Ride", 6, 3000),
                )
            ],
            [],
        )

    async def seconds_by_bpm(
        _repo: object, athlete_id: UUID, rows: list[dict[str, object]]
    ) -> dict[str, dict[float, float]]:
        assert athlete_id == athlete.id
        assert {row["activity_id"] for row in rows} == {older_run, newer_run, summary_run}
        return {older_run: {150: 7, 175: 3}, newer_run: {150: 12}} if sampled else {}

    async def history(_repo: object, _athlete_id: UUID) -> list[ThresholdStep]:
        return [
            ThresholdStep(date(2026, 11, 1), hr_max=180),
            ThresholdStep(date(2026, 11, 4), hr_max=200),
        ]

    async def effective(_athlete_id: UUID) -> EffectiveThresholds:
        missing = EffectiveThreshold(None, None)
        return EffectiveThresholds(EffectiveThreshold(200, "recorded"), missing, missing, missing)

    async def overrides(_athlete_id: UUID) -> list[object]:
        return []

    async def scheme(_athlete_id: UUID) -> str:
        return "hrmax"

    monkeypatch.setattr(insights, "_insight_inputs", inputs)
    monkeypatch.setattr(insights.InsightReadRepo, "heart_rate_interval_seconds", seconds_by_bpm)
    monkeypatch.setattr(insights.ThresholdRepo, "history", history)
    monkeypatch.setattr(insights, "resolve_effective_thresholds", effective)
    monkeypatch.setattr(insights, "list_overrides", overrides)
    monkeypatch.setattr(insights, "get_hr_scheme", scheme)
    monkeypatch.setattr(app, "dependency_overrides", {get_current_athlete: lambda: athlete})
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(
            "/api/v1/insights/intensity-distribution?from=2026-11-02&to=2026-11-08"
        )

    assert response.status_code == 200
    rows = response.json()
    if sampled:
        # The same 150 bpm is Z3 under 180 HRmax and Z2 under 200 HRmax.
        # The summary-only runs must not contribute to Z5 from their 195 bpm average.
        assert len(rows) == 1
        assert rows[0]["bucket"] == "2026-11-02"
        assert rows[0]["zone_seconds"] == [0, 12, 7, 0, 3]
    else:
        assert rows == []
