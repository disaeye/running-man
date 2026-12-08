"""调整闭环：缩放修复、检测端点返回、自动检测、计划版本。"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from application.plan.adjustment_pipeline import maybe_detect_adjustments
from infrastructure.db.pool import get_pool
from infrastructure.repositories.plan_adjustments import PlanAdjustmentRepo
from main import app
from presentation.auth.deps import get_current_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _prescription() -> dict[str, object]:
    return {
        "type": "long",
        "duration_min": 90,
        "pace_min_s_km": 340,
        "pace_max_s_km": 390,
        "segments": [
            {
                "type": "long",
                "role": "work",
                "duration_min": 90.0,
                "duration_s": 5400.0,
                "distance_m": 15000.0,
                "pace_min_s_km": 340,
                "pace_max_s_km": 390,
                "quality_target": {"work_distance_m": 15000.0, "work_duration_s": 5400.0},
            },
        ],
        "quality_target": {"work_distance_m": 15000.0, "work_duration_s": 5400.0},
    }


@pytest.fixture
def _athlete_overrides() -> Iterator[None]:
    athlete_id = uuid4()
    app.dependency_overrides[get_current_athlete] = lambda: _fake_athlete(athlete_id)
    yield
    app.dependency_overrides.pop(get_current_athlete, None)


def _fake_athlete(athlete_id: UUID) -> Any:
    from infrastructure.auth.models import Athlete

    return Athlete(athlete_id, f"adj-{athlete_id}@example.test", "hash", timezone="UTC")


@pytest_asyncio.fixture(loop_scope="session")
async def seeded() -> AsyncIterator[dict[str, object]]:
    """一名运动员：HRV 下降 + 未来一节跑步课 + 一次长距离心率漂移。"""
    athlete_id = uuid4()
    today = datetime.now(UTC).date()
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) "
            "VALUES (%s, %s, 'hash', 'UTC')",
            (athlete_id, f"adj-{athlete_id}@example.test"),
        )
        # 七日基线（60ms × 6 天）+ 今日 50ms：均值 58.6，降幅 14.7% 过阈值。
        for offset in range(1, 7):
            await cur.execute(
                "INSERT INTO health_wellness (athlete_id, day, hrv) VALUES (%s, %s, 60)",
                (athlete_id, today - timedelta(days=offset)),
            )
        await cur.execute(
            "INSERT INTO health_wellness (athlete_id, day, hrv) VALUES (%s, %s, 50)",
            (athlete_id, today),
        )
        await cur.execute(
            "INSERT INTO training_calendar (event_id, athlete_id, start_time, category, "
            "status, done, training_type, workout_prescription) "
            "VALUES (%s, %s, %s, 'workout', 'planned', false, 'long', %s::jsonb)",
            (
                f"adj-test-{athlete_id}",
                athlete_id,
                datetime.now(UTC) + timedelta(hours=24),
                __import__("json").dumps(_prescription(), ensure_ascii=True),
            ),
        )
    yield {"athlete_id": athlete_id, "event_id": f"adj-test-{athlete_id}"}
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))


async def test_maybe_detect_creates_pending_proposal(
    seeded: dict[str, object],
) -> None:
    athlete_id = cast_uuid(seeded["athlete_id"])
    created = await maybe_detect_adjustments(athlete_id)

    assert created == 1
    repo = PlanAdjustmentRepo()
    pending = await repo.latest_pending_for_event(athlete_id, str(seeded["event_id"]))
    assert pending is not None
    assert "hrv_drop" in str(pending["trigger_type"])
    adjusted = pending["adjusted_prescription"]
    assert isinstance(adjusted, dict)
    segment = adjusted["segments"][0]
    assert isinstance(segment, dict)
    assert segment["duration_min"] == pytest.approx(81.0)


async def test_maybe_detect_is_idempotent_per_event(
    seeded: dict[str, object],
) -> None:
    athlete_id = cast_uuid(seeded["athlete_id"])
    await maybe_detect_adjustments(athlete_id)
    created_again = await maybe_detect_adjustments(athlete_id)

    assert created_again == 0


async def test_detect_endpoint_returns_not_found_for_unknown_event(
    seeded: dict[str, object],
    _athlete_overrides: None,
) -> None:
    """不存在的课：404，不再是 200 状态码的异常。"""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/plan/adjustments/detect",
            json={"event_id": "no-such-event"},
        )
    assert response.status_code == 404


def cast_uuid(value: object) -> UUID:
    assert isinstance(value, UUID)
    return value


# --- accept / keep: the decision is an application step that records its outcome ---

@pytest.fixture
def _seeded_overrides(seeded: dict[str, object]) -> Iterator[None]:
    athlete_id = cast_uuid(seeded["athlete_id"])
    app.dependency_overrides[get_current_athlete] = lambda: _fake_athlete(athlete_id)
    yield
    app.dependency_overrides.pop(get_current_athlete, None)


async def _pending_id(athlete_id: UUID, event_id: str) -> UUID:
    pending = await PlanAdjustmentRepo().latest_pending_for_event(athlete_id, event_id)
    assert pending is not None
    return cast_uuid(pending["adjustment_id"])


async def _event_types(athlete_id: UUID) -> list[str]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT event_type FROM domain_events WHERE athlete_id = %s ORDER BY created_at",
            (athlete_id,),
        )
        return [str(row["event_type"]) for row in await cur.fetchall()]


async def _post(path: str) -> httpx.Response:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post(path)


async def test_keep_closes_the_proposal_and_records_the_rejection(
    seeded: dict[str, object], _seeded_overrides: None
) -> None:
    """保留原计划是一条显式行为信号：拒绝也要让运动智能体知道。"""
    athlete_id = cast_uuid(seeded["athlete_id"])
    event_id = str(seeded["event_id"])
    await maybe_detect_adjustments(athlete_id)
    adjustment_id = await _pending_id(athlete_id, event_id)

    response = await _post(f"/api/v1/plan/adjustments/{adjustment_id}/keep")

    assert response.status_code == 200
    assert response.json() == {"adjustment_id": str(adjustment_id), "status": "reverted"}
    assert await PlanAdjustmentRepo().latest_pending_for_event(athlete_id, event_id) is None
    assert await _event_types(athlete_id) == ["plan_adjustment_proposed", "plan_adjustment_rejected"]
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT payload FROM domain_events WHERE athlete_id = %s AND event_type = 'plan_adjustment_rejected'",
            (athlete_id,),
        )
        payload = (await cur.fetchone())["payload"]
    parsed = json.loads(payload) if isinstance(payload, str) else payload
    assert parsed == {"adjustment_id": str(adjustment_id), "event_id": event_id}


async def test_accept_rewrites_prescription_marks_edited_and_records_applied(
    seeded: dict[str, object], _seeded_overrides: None
) -> None:
    athlete_id = cast_uuid(seeded["athlete_id"])
    event_id = str(seeded["event_id"])
    await maybe_detect_adjustments(athlete_id)
    adjustment_id = await _pending_id(athlete_id, event_id)

    response = await _post(f"/api/v1/plan/adjustments/{adjustment_id}/accept")

    assert response.status_code == 200
    assert response.json()["status"] == "applied"
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT workout_prescription, athlete_edited FROM training_calendar WHERE event_id = %s",
            (event_id,),
        )
        cal_row = await cur.fetchone()
        await cur.execute(
            "SELECT payload FROM domain_events WHERE athlete_id = %s AND event_type = 'plan_adjustment_applied'",
            (athlete_id,),
        )
        event_row = await cur.fetchone()
    assert cal_row is not None
    stored = cal_row["workout_prescription"]
    assert isinstance(stored, dict) and stored["duration_min"] < _prescription()["duration_min"]
    assert cal_row["athlete_edited"] is True
    assert await _event_types(athlete_id) == ["plan_adjustment_proposed", "plan_adjustment_applied"]
    assert event_row is not None
    payload = event_row["payload"]
    parsed = json.loads(payload) if isinstance(payload, str) else payload
    assert parsed == {"adjustment_id": str(adjustment_id), "event_id": event_id}


async def test_deciding_twice_is_a_404_and_writes_one_rejection(
    seeded: dict[str, object], _seeded_overrides: None
) -> None:
    athlete_id = cast_uuid(seeded["athlete_id"])
    await maybe_detect_adjustments(athlete_id)
    adjustment_id = await _pending_id(athlete_id, str(seeded["event_id"]))

    first = await _post(f"/api/v1/plan/adjustments/{adjustment_id}/keep")
    again = await _post(f"/api/v1/plan/adjustments/{adjustment_id}/keep")

    assert first.status_code == 200
    assert again.status_code == 404
    assert await _event_types(athlete_id) == ["plan_adjustment_proposed", "plan_adjustment_rejected"]


async def test_accepting_a_proposal_without_an_adjusted_prescription_is_409(
    seeded: dict[str, object], _seeded_overrides: None
) -> None:
    athlete_id = cast_uuid(seeded["athlete_id"])
    event_id = str(seeded["event_id"])
    row = await PlanAdjustmentRepo().insert(athlete_id, event_id, "hrv_drop", "HRV 下降", None, None, -10.0)

    response = await _post(f"/api/v1/plan/adjustments/{row['adjustment_id']}/accept")

    assert response.status_code == 409
    assert "没有可用的调整方案" in response.json()["detail"]
    assert await _event_types(athlete_id) == []


async def test_accepting_for_a_session_that_no_longer_exists_rolls_the_decision_back(
    seeded: dict[str, object], _seeded_overrides: None
) -> None:
    """课已删：建议不能被标成 applied。decide 在前、改课表在后，改到零行就整体回滚。"""
    athlete_id = cast_uuid(seeded["athlete_id"])
    event_id = str(seeded["event_id"])
    await maybe_detect_adjustments(athlete_id)
    adjustment_id = await _pending_id(athlete_id, event_id)
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute("DELETE FROM training_calendar WHERE event_id = %s", (event_id,))

    response = await _post(f"/api/v1/plan/adjustments/{adjustment_id}/accept")

    assert response.status_code == 409
    assert "已不存在" in response.json()["detail"]
    assert await PlanAdjustmentRepo().latest_pending_for_event(athlete_id, event_id) is not None
    assert await _event_types(athlete_id) == ["plan_adjustment_proposed"]
