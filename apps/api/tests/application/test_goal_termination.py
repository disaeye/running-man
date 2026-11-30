"""目标终止的原子性：状态、撤课、关闭待处理建议在同一事务内。

这些测试钉住四件事：终止的目标失去计划；今天尚未执行的课也退出；已经发生
的事（完成的课、过去的课、真实活动、计划版本）不动；任一步失败时全部回滚。
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
import pytest_asyncio

from application.goals.termination import abandon_goal, reactivate_goal, remove_goal
from infrastructure.db.pool import get_pool
from infrastructure.repositories import goal_termination

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


class _Case:
    def __init__(self, athlete_id: UUID, today: date) -> None:
        self.athlete_id = athlete_id
        self.today = today


@pytest_asyncio.fixture(loop_scope="session")
async def case() -> AsyncIterator[_Case]:
    """每个测试独占一名运动员，结束时连同数据一起清理。"""
    athlete_id = uuid4()
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) "
            "VALUES (%s, %s, 'hash', 'UTC')",
            (athlete_id, f"termination-{athlete_id}@example.test"),
        )
    yield _Case(athlete_id, datetime.now(UTC).date())
    await _cleanup(athlete_id)


async def test_abandon_withdraws_current_and_future_sessions(case: _Case) -> None:
    goal_id = await _seed_goal(case, "abandoned")
    other_goal_id = await _seed_goal(case, "kept")
    today_event = await _seed_session(case, goal_id, case.today, status="planned")
    future_event = await _seed_session(case, goal_id, case.today + timedelta(days=3), status="planned")
    past_event = await _seed_session(case, goal_id, case.today - timedelta(days=2), status="planned")
    done_event = await _seed_session(
        case, goal_id, case.today - timedelta(days=1), status="completed", done=True
    )
    other_event = await _seed_session(case, other_goal_id, case.today + timedelta(days=1))

    outcome = await abandon_goal(case.athlete_id, goal_id)

    assert outcome.found is True
    assert outcome.withdrawn_sessions == 2
    statuses = await _session_statuses(case, [today_event, future_event, past_event, done_event, other_event])
    assert statuses[today_event] == "cancelled"
    assert statuses[future_event] == "cancelled"
    # 过去的课是历史，不是计划；已完成的课同样留下。
    assert statuses[past_event] == "planned"
    assert statuses[done_event] == "completed"
    assert statuses[other_event] == "planned"

    goal = await _goal_row(case, goal_id)
    assert goal["status"] == "abandoned"
    assert goal["terminated_at"] is not None
    assert goal["deleted_at"] is None


async def test_termination_marks_withdrawn_sessions_with_provenance(case: _Case) -> None:
    goal_id = await _seed_goal(case, "abandoned")
    event = await _seed_session(case, goal_id, case.today + timedelta(days=2))

    await abandon_goal(case.athlete_id, goal_id)

    assert await _session_deleted_by(case, event) == "goal_terminated"


async def test_termination_closes_pending_adjustments_only(case: _Case) -> None:
    goal_id = await _seed_goal(case, "abandoned")
    other_goal_id = await _seed_goal(case, "kept")
    target = await _seed_session(case, goal_id, case.today + timedelta(days=1))
    other = await _seed_session(case, other_goal_id, case.today + timedelta(days=1))
    pending = await _seed_adjustment(case, target, "pending")
    decided = await _seed_adjustment(case, target, "applied")
    other_pending = await _seed_adjustment(case, other, "pending")

    outcome = await abandon_goal(case.athlete_id, goal_id)

    assert outcome.cancelled_adjustments == 1
    assert await _adjustment_status(case, pending) == "cancelled"
    assert await _adjustment_status(case, decided) == "applied"
    assert await _adjustment_status(case, other_pending) == "pending"


async def test_remove_keeps_goal_history_but_hides_it_from_the_list(case: _Case) -> None:
    goal_id = await _seed_goal(case, "removed")
    event = await _seed_session(case, goal_id, case.today + timedelta(days=1))

    outcome = await remove_goal(case.athlete_id, goal_id)

    assert outcome.found is True
    goal = await _goal_row(case, goal_id)
    assert goal["status"] == "abandoned"
    assert goal["terminated_at"] is not None
    assert goal["deleted_at"] is not None
    # 历史行还在，只是不再属于有效计划。
    assert (await _session_statuses(case, [event]))[event] == "cancelled"


async def test_reactivation_makes_the_goal_effective_again(case: _Case) -> None:
    goal_id = await _seed_goal(case, "abandoned")
    event = await _seed_session(case, goal_id, case.today + timedelta(days=1))

    await abandon_goal(case.athlete_id, goal_id)
    assert await reactivate_goal(case.athlete_id, goal_id) is True

    goal = await _goal_row(case, goal_id)
    assert goal["status"] == "active"
    assert goal["terminated_at"] is None
    # 重新启用不恢复已撤下的课：运动员需要重新生成计划。
    assert (await _session_statuses(case, [event]))[event] == "cancelled"


async def test_reactivation_of_removed_goal_is_refused(case: _Case) -> None:
    goal_id = await _seed_goal(case, "removed")

    await remove_goal(case.athlete_id, goal_id)

    assert await reactivate_goal(case.athlete_id, goal_id) is False
    goal = await _goal_row(case, goal_id)
    assert goal["deleted_at"] is not None


async def test_termination_of_unknown_goal_changes_nothing(case: _Case) -> None:
    goal_id = await _seed_goal(case, "abandoned")
    event = await _seed_session(case, goal_id, case.today + timedelta(days=1))

    outcome = await abandon_goal(case.athlete_id, uuid4())

    assert outcome.found is False
    assert outcome.withdrawn_sessions == 0
    assert (await _session_statuses(case, [event]))[event] == "planned"


async def test_failure_inside_the_transaction_rolls_everything_back(case: _Case) -> None:
    goal_id = await _seed_goal(case, "abandoned")
    event = await _seed_session(case, goal_id, case.today + timedelta(days=1))
    pending = await _seed_adjustment(case, event, "pending")

    with pytest.MonkeyPatch.context() as patcher:
        patcher.setattr(
            goal_termination.GoalTerminationRepo,
            "_withdraw_sessions",
            _boom,
        )
        with pytest.raises(RuntimeError):
            await abandon_goal(case.athlete_id, goal_id)

    goal = await _goal_row(case, goal_id)
    assert goal["status"] == "active"
    assert goal["terminated_at"] is None
    assert (await _session_statuses(case, [event]))[event] == "planned"
    assert await _adjustment_status(case, pending) == "pending"


async def _boom(self: Any, cur: Any, athlete_id: UUID, goal_id: UUID) -> int:
    """让撤课这一步失败，用来验证整个事务回滚。"""
    raise RuntimeError("withdraw failed")


async def _cleanup(athlete_id: UUID) -> None:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))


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
    event_id = f"termination-{uuid4()}"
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


async def _seed_adjustment(case: _Case, event_id: str, status: str) -> UUID:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO plan_adjustments (athlete_id, event_id, trigger_type, trigger_summary, "
            "status) VALUES (%s, %s, 'hrv', 'test', %s) RETURNING adjustment_id",
            (case.athlete_id, event_id, status),
        )
        return (await cur.fetchone())["adjustment_id"]


async def _goal_row(case: _Case, goal_id: UUID) -> dict[str, Any]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT status, terminated_at, deleted_at FROM goals WHERE goal_id = %s",
            (goal_id,),
        )
        row = await cur.fetchone()
    assert row is not None
    return dict(row)


async def _session_statuses(case: _Case, event_ids: list[str]) -> dict[str, str]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT event_id, status FROM training_calendar WHERE athlete_id = %s AND event_id = ANY(%s)",
            (case.athlete_id, list(event_ids)),
        )
        rows = await cur.fetchall()
    return {str(row["event_id"]): str(row["status"]) for row in rows}


async def _session_deleted_by(case: _Case, event_id: str) -> str | None:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT deleted_by FROM training_calendar WHERE athlete_id = %s AND event_id = %s",
            (case.athlete_id, event_id),
        )
        row = await cur.fetchone()
    assert row is not None
    value = row["deleted_by"]
    return str(value) if value is not None else None


async def _adjustment_status(case: _Case, adjustment_id: UUID) -> str:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT status FROM plan_adjustments WHERE adjustment_id = %s",
            (adjustment_id,),
        )
        row = await cur.fetchone()
    assert row is not None
    return str(row["status"])
