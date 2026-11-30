"""终止目标后，它的课退出计划，但历史与其他目标不受影响。

这些测试对着真实数据库跑：规则活在 SQL 里，用假仓储证明不了任何事。
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
import pytest_asyncio

from application.goals.termination import abandon_goal
from application.notifications.rules import _today_unfinished_event
from infrastructure.db.pool import get_pool
from infrastructure.repositories.calendar import CalendarRepo
from infrastructure.repositories.insight_reads import InsightReadRepo
from infrastructure.repositories.plan_week import week_sessions
from presentation.api.plan_adjustment_inputs import session_row

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


class _Case:
    def __init__(self, athlete_id: UUID, today: date) -> None:
        self.athlete_id = athlete_id
        self.today = today


@pytest_asyncio.fixture(loop_scope="session")
async def case() -> AsyncIterator[_Case]:
    athlete_id = uuid4()
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) "
            "VALUES (%s, %s, 'hash', 'UTC')",
            (athlete_id, f"effective-{athlete_id}@example.test"),
        )
    yield _Case(athlete_id, datetime.now(UTC).date())
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))


async def test_terminated_goal_sessions_leave_the_plan_but_history_stays(case: _Case) -> None:
    goal_id = await _seed_goal(case, "ended")
    kept_goal_id = await _seed_goal(case, "kept")
    future = await _seed_session(case, goal_id, case.today + timedelta(days=2))
    earlier_today = await _seed_session(case, goal_id, case.today)
    past = await _seed_session(case, goal_id, case.today - timedelta(days=2))
    done = await _seed_session(case, goal_id, case.today - timedelta(days=1), status="completed")
    other = await _seed_session(case, kept_goal_id, case.today + timedelta(days=1))

    await abandon_goal(case.athlete_id, goal_id)

    # 终止时撤下的是当日及未来、尚未执行的课。
    statuses = await _session_statuses(case)
    assert statuses[future] == "cancelled"
    assert statuses[earlier_today] == "cancelled"
    # 过去的课是历史，完成了的是事实：两者都留在计划视图里。
    assert statuses[past] == "planned"
    assert statuses[done] == "completed"

    listed = await _plan_session_ids(case)
    assert future not in listed
    assert earlier_today not in listed
    assert past in listed
    assert done in listed
    # 另一个目标的课完全不受影响。
    assert other in listed


async def test_read_surfaces_agree_on_what_is_still_planned(case: _Case) -> None:
    goal_id = await _seed_goal(case, "ended")
    kept_goal_id = await _seed_goal(case, "kept")
    future = await _seed_session(case, goal_id, case.today + timedelta(days=2))
    other = await _seed_session(case, kept_goal_id, case.today + timedelta(days=2))

    await abandon_goal(case.athlete_id, goal_id)

    start = datetime.combine(case.today, datetime.min.time(), tzinfo=UTC)
    end = datetime.combine(case.today + timedelta(days=3), datetime.max.time(), tzinfo=UTC)
    calendar = {row["event_id"] for row in await CalendarRepo().list(case.athlete_id, start, end)}
    planned = {
        row["event_id"]
        for row in await InsightReadRepo().planned_events(
            case.athlete_id, case.today, case.today + timedelta(days=3)
        )
    }
    async with get_pool().connection() as conn:
        week = {row["event_id"] for row in await week_sessions(
            conn, case.athlete_id, case.today, case.today + timedelta(days=6)
        )}
        goal_week = {row["event_id"] for row in await week_sessions(
            conn, case.athlete_id, case.today, case.today + timedelta(days=6),
            goal_id=kept_goal_id,
        )}

    assert future not in calendar
    assert future not in planned
    assert future not in week
    assert other in calendar
    assert other in planned
    assert other in week
    # 指定目标的周计划只含该目标与无归属的课。
    assert goal_week == {other}


async def test_a_withdrawn_session_cannot_be_reminded_or_adjusted(case: _Case) -> None:
    goal_id = await _seed_goal(case, "ended")
    kept_goal_id = await _seed_goal(case, "kept")
    withdrawn = await _seed_session(case, goal_id, case.today)
    other = await _seed_session(case, kept_goal_id, case.today)

    await abandon_goal(case.athlete_id, goal_id)

    async with get_pool().connection() as conn:
        reminder = await _today_unfinished_event(conn, case.athlete_id, case.today)
        adjustable = await session_row(conn, case.athlete_id, withdrawn)

    assert reminder is not None
    assert reminder["event_id"] == other
    assert adjustable is None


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
    event_id = f"effective-{uuid4()}"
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


async def _session_statuses(case: _Case) -> dict[str, str]:
    async with get_pool().connection() as conn, conn.cursor() as cur:
        await cur.execute(
            "SELECT event_id, status FROM training_calendar WHERE athlete_id = %s",
            (case.athlete_id,),
        )
        return {str(row["event_id"]): str(row["status"]) for row in await cur.fetchall()}


async def _plan_session_ids(case: _Case) -> set[str]:
    """The sessions a plan read path returns for the whole window."""
    start = datetime.combine(case.today - timedelta(days=7), datetime.min.time(), tzinfo=UTC)
    end = datetime.combine(case.today + timedelta(days=7), datetime.max.time(), tzinfo=UTC)
    rows = await CalendarRepo().list(case.athlete_id, start, end)
    return {str(row["event_id"]) for row in rows}
