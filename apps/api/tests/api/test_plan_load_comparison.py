from datetime import UTC, date, datetime, time
from uuid import UUID, uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from infrastructure.auth.models import Athlete
from main import app
from presentation.api import insights_plan_quality
from presentation.auth.deps import get_current_athlete


@pytest.mark.no_db
@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("planned", "actual", "expected"),
    [
        ([100, None], [100], {"planned_tss": None, "actual_tss": 100}),
        ([100], [100, None], {"planned_tss": 100, "actual_tss": None}),
        ([100], [0], {"planned_tss": 100, "actual_tss": 0}),
        ([], [], {"planned_tss": None, "actual_tss": 0}),
    ],
)
async def test_load_comparison_does_not_expose_partial_totals(
    monkeypatch: pytest.MonkeyPatch,
    planned: list[int | None],
    actual: list[int | None],
    expected: dict[str, int | None],
) -> None:
    async def inputs(
        _athlete: UUID,
        start: date,
        _end: date,
    ) -> tuple[list[dict[str, object]], list[dict[str, object]], list[dict[str, object]]]:
        timestamp = datetime.combine(start, time(10), UTC)
        return (
            [{"start_time": timestamp, "predicted_tss": value} for value in planned],
            [{"start_time": timestamp, "tss": value} for value in actual],
            [],
        )

    monkeypatch.setattr(insights_plan_quality, "_insight_inputs", inputs)
    monkeypatch.setitem(
        app.dependency_overrides,
        get_current_athlete,
        lambda: Athlete(
            uuid4(),
            "plan-load-test@example.test",
            "unused",
            timezone="UTC",
        ),
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/api/v1/insights/plan-quality?from=2026-11-01&to=2026-11-07")
    assert response.status_code == 200
    assert response.json()["load_comparison"] == expected
