"""第一阶段的验收：目标生命周期在真实接口与真实数据库上的行为。

验收标准有三条，这里逐条钉住：

* **删 A 不影响 B。** 移除一个目标，另一个目标的课、待处理建议和历史一字不动。
* **应保留的历史仍在。** 完成的课、过去的课、真实活动、里程碑和计划版本留下；
  只有「尚未执行」的部分退出计划。
* **失败会回滚。** 终止过程中的任何一步失败，目标、课表和待处理建议都回到原样。

这些测试走 HTTP 接口和真实数据库：规则活在 SQL 与事务里，用假仓储证明不了。
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from infrastructure.auth.models import Athlete
from infrastructure.db.pool import get_pool
from infrastructure.repositories import goal_termination
from main import app
from presentation.auth.deps import get_current_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


class _Case:
    def __init__(self, athlete_id: UUID, today: date) -> None:
        self.athlete_id = athlete_id
        self.today = today


@pytest_asyncio.fixture(loop_scope="session")
async def case() -> AsyncIterator[_Case]:
    athlete_id = uuid4()
    athlete = Athlete(
        athlete_id, f"lifecycle-{athlete_id}@example.test", "hash", timezone="UTC"
    )
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) "
            "VALUES (%s, %s, 'hash', 'UTC')",
            (athlete_id, athlete.email),
        )
    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete
    yield _Case(athlete_id, datetime.now(UTC).date())
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))
    app.dependency_overrides.pop(get_current_athlete, None)


async def test_removing_a_goal_leaves_the_other_goal_untouched(case: _Case) -> None:
    goal_a = await _seed_goal(case, "A")
    goal_b = await _seed_goal(case, "B")
    a_future = await _seed_session(case, goal_a, case.today + timedelta(days=2))
    b_future = await _seed_session(case, goal_b, case.today + timedelta(days=2))
    a_done = await _seed_session(case, goal_a, case.today - timedelta(days=1), status="completed")
    b_done = await _seed_session(case, goal_b, case.today - timedelta(days=1), status="completed")
    a_pending = await _seed_adjustment(case, a_future)
    b_pending = await _seed_adjustment(case, b_future)
    await _seed_activity(case, a_future)

    async with _client() as client:
        response = await client.delete(f"/api/v1/goals/{goal_a}")

    assert response.status_code == 204

    statuses = await _session_statuses(case)
    # A 未执行的当前/未来课退出计划；已完成的课是事实，留在原处。
    assert statuses[a_future] == "cancelled"
    assert statuses[a_done] == "completed"
    # B 的一切一字不动。
    assert statuses[b_future] == "planned"
    assert statuses[b_done] == "completed"
    assert await _adjustment_status(case, a_pending) == "cancelled"
    assert await _adjustment_status(case, b_pending) == "pending"
    # 真实活动不受影响。
    assert await _activity_exists(case, a_future) is True


async def test_the_history_of_a_removed_goal_stays(case: _Case) -> None:
    goal_a = await _seed_goal(case, "A")
    done = await _seed_session(case, goal_a, case.today - timedelta(days=1), status="completed")
    missed = await _seed_session(case, goal_a, case.today - timedelta(days=3))
    await _seed_milestone(case, goal_a)
    await _seed_activity(case, done)

    async with _client() as client:
        response = await client.delete(f"/api/v1/goals/{goal_a}")

    assert response.status_code == 204

    # 目标离开列表，但行还在：历史不是被抹掉，而是被移出当前业务。
    listed = await _goal_ids_in_list(case)
    assert str(goal_a) not in listed
    row = await _goal_row(case, goal_a)
    assert row is not None
    assert row["deleted_at"] is not None
    assert row["terminated_at"] is not None
    # 已完成的课与过去的课都还在。
    statuses = await _session_statuses(case)
    assert statuses[done] == "completed"
    assert statuses[missed] == "planned"
    # 里程碑与活动仍在。
    assert await _milestone_count(case, goal_a) == 1
    assert await _activity_exists(case, done) is True


async def test_abandoning_through_the_form_keeps_the_goal_visible(case: _Case) -> None:
    goal_a = await _seed_goal(case, "A")
    future = await _seed_session(case, goal_a, case.today + timedelta(days=1))

    async with _client() as client:
        response = await client.put(
            f"/api/v1/goals/{goal_a}", json={"status": "abandoned"}
        )

    assert response.status_code == 200
    # 放弃的目标仍在列表里，运动员还能回头看它的进度。
    assert str(goal_a) in await _goal_ids_in_list(case)
    # 但它不再是有效目标：未执行的课退出计划。
    statuses = await _session_statuses(case)
    assert statuses[future] == "cancelled"


async def test_a_failure_during_termination_rolls_everything_back(case: _Case) -> None:
    goal_a = await _seed_goal(case, "A")
    future = await _seed_session(case, goal_a, case.today + timedelta(days=2))
    pending = await _seed_adjustment(case, future)

    async def _boom(self: object, cur: object, athlete_id: UUID, goal_id: UUID) -> int:
        raise RuntimeError("withdraw failed")

    with pytest.MonkeyPatch.context() as patcher:
        patcher.setattr(
            goal_termination.GoalTerminationRepo, "_withdraw_sessions", _boom
        )
        async with _client() as client:
            response = await client.delete(f"/api/v1/goals/{goal_a}")

    assert response.status_code == 500
    # 目标、课表与待处理建议都回到原样。
    row = await _goal_row(case, goal_a)
    assert row is not None
    assert row["deleted_at"] is None
    assert row["terminated_at"] is None
    assert row["status"] == "active"
    statuses = await _session_statuses(case)
    assert statuses[future] == "planned"
    assert await _adjustment_status(case, pending) == "pending"


def _client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def _seed_goal(case: _Case, title: str) -> UUID:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO goals (athlete_id, type, title, target_date, race_distance_m) "
            "VALUES (%s, 'event', %s, %s, 42195) RETURNING goal_id",
            (case.athlete_id, title, case.today + timedelta(days=30)),
        )
        return (await cur.fetchone())["goal_id"]


async def _seed_session(
    case: _Case,
    goal_id: UUID,
    day: date,
    status: str = "planned",
    done: bool = False,
) -> str:
    event_id = f"lifecycle-{uuid4()}"
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO training_calendar (event_id, athlete_id, start_time, category, "
            "sport_type, name, predicted_tss, status, done, plan_goal_id, plan_source) "
            "VALUES (%s, %s, %s, 'workout', 'run', %s, 40, %s, %s, %s, 'generator')",
            (
                event_id,
                case.athlete_id,
                datetime(day.year, day.month, day.day, 6, tzinfo=UTC),
                event_id,
                status,
                done,
                goal_id,
            ),
        )
    return event_id


async def _seed_adjustment(case: _Case, event_id: str) -> UUID:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO plan_adjustments (athlete_id, event_id, trigger_type, trigger_summary) "
            "VALUES (%s, %s, 'hrv', 'test') RETURNING adjustment_id",
            (case.athlete_id, event_id),
        )
        return (await cur.fetchone())["adjustment_id"]


async def _seed_activity(case: _Case, activity_id: str) -> None:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport, duration_s) "
            "VALUES (%s, %s, %s, 'run', 3600)",
            (
                case.athlete_id,
                f"activity-{activity_id}",
                datetime(case.today.year, case.today.month, case.today.day, 6, tzinfo=UTC),
            ),
        )


async def _seed_milestone(case: _Case, goal_id: UUID) -> None:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO milestones (goal_id, title, target_value, unit) "
            "VALUES (%s, '阶段跑量', 40, 'km')",
            (goal_id,),
        )


async def _session_statuses(case: _Case) -> dict[str, str]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT event_id, status FROM training_calendar WHERE athlete_id = %s",
            (case.athlete_id,),
        )
        return {str(row["event_id"]): str(row["status"]) for row in await cur.fetchall()}


async def _adjustment_status(case: _Case, adjustment_id: UUID) -> str:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT status FROM plan_adjustments WHERE adjustment_id = %s",
            (adjustment_id,),
        )
        row = await cur.fetchone()
    assert row is not None
    return str(row["status"])


async def _goal_row(case: _Case, goal_id: UUID) -> dict[str, object] | None:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT status, terminated_at, deleted_at FROM goals WHERE goal_id = %s",
            (goal_id,),
        )
        row = await cur.fetchone()
    return dict(row) if row is not None else None


async def _goal_ids_in_list(case: _Case) -> list[str]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT goal_id FROM goals WHERE athlete_id = %s AND deleted_at IS NULL",
            (case.athlete_id,),
        )
        return [str(row["goal_id"]) for row in await cur.fetchall()]


async def _milestone_count(case: _Case, goal_id: UUID) -> int:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT count(*) FROM milestones WHERE goal_id = %s", (goal_id,)
        )
        row = await cur.fetchone()
    assert row is not None
    return int(row["count"])


async def _activity_exists(case: _Case, activity_id: str) -> bool:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT 1 FROM activity_summary WHERE athlete_id = %s AND activity_id = %s",
            (case.athlete_id, f"activity-{activity_id}"),
        )
        return await cur.fetchone() is not None
