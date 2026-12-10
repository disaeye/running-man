"""Unit tests for pure domain horizon signal evaluation (CIM Signal #4)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

from domain.workout.horizon_signals import (
    HorizonInput,
    PlannedDaySession,
    RaceHorizon,
    evaluate_horizon_signals,
)

DAYS_THREE = 3
COUNT_TWO = 2


def test_missed_session_vs_sync_stale_distinction() -> None:
    athlete_id = uuid4()
    today = date(2026, 12, 10)
    yesterday = today - timedelta(days=1)
    scheduled = datetime(2026, 12, 9, 6, 0, tzinfo=UTC)
    unfinished = [
        PlannedDaySession(
            event_id="evt-1",
            local_day=yesterday,
            scheduled_at=scheduled,
            training_type="tempo",
            name="节奏跑 45 分钟",
        )
    ]

    stale = evaluate_horizon_signals(
        HorizonInput(
            athlete_id=athlete_id,
            timezone="Asia/Shanghai",
            local_day=today,
            local_hour=9,
            latest_activity_at=scheduled - timedelta(days=1),
            latest_wellness_day=yesterday,
            yesterday_unfinished=unfinished,
        )
    )
    assert [s.kind for s in stale] == ["sync_stale"]
    assert stale[0].severity == "info"
    assert stale[0].metadata["fresh"] is False

    fresh = evaluate_horizon_signals(
        HorizonInput(
            athlete_id=athlete_id,
            timezone="Asia/Shanghai",
            local_day=today,
            local_hour=9,
            latest_activity_at=scheduled - timedelta(days=1),
            latest_wellness_day=today,
            yesterday_unfinished=unfinished,
        )
    )
    assert [s.kind for s in fresh] == ["missed_session"]
    assert fresh[0].severity == "warning"
    assert fresh[0].metadata["fresh"] is True


def test_race_countdown_and_quiet_day() -> None:
    athlete_id = uuid4()
    today = date(2026, 12, 10)
    goal_id = uuid4()
    races = [
        RaceHorizon(goal_id=goal_id, title="上海半马", target_date=today + timedelta(days=DAYS_THREE)),
        RaceHorizon(goal_id=uuid4(), title="远期全马", target_date=today + timedelta(days=45)),
    ]
    out = evaluate_horizon_signals(
        HorizonInput(
            athlete_id=athlete_id,
            timezone="UTC",
            local_day=today,
            local_hour=8,
            latest_activity_at=None,
            latest_wellness_day=None,
            yesterday_unfinished=(),
            upcoming_races=races,
        )
    )
    assert len(out) == 1
    assert out[0].kind == "race_countdown"
    assert out[0].metadata["days_left"] == DAYS_THREE

    quiet = evaluate_horizon_signals(
        HorizonInput(
            athlete_id=athlete_id,
            timezone="UTC",
            local_day=today,
            local_hour=8,
            latest_activity_at=None,
            latest_wellness_day=today,
            yesterday_unfinished=(),
            upcoming_races=[RaceHorizon(goal_id=goal_id, title="远期", target_date=today + timedelta(days=12))],
        )
    )
    assert quiet == []
    assert len([*stale_check(athlete_id, today)]) == COUNT_TWO


def stale_check(athlete_id, today: date):
    return evaluate_horizon_signals(
        HorizonInput(
            athlete_id=athlete_id,
            timezone="UTC",
            local_day=today,
            local_hour=8,
            latest_activity_at=None,
            latest_wellness_day=today,
            yesterday_unfinished=[
                PlannedDaySession(
                    "e",
                    today - timedelta(days=1),
                    datetime(2026, 12, 9, 6, 0, tzinfo=UTC),
                    "easy",
                    "轻松跑",
                )
            ],
            upcoming_races=[
                RaceHorizon(uuid4(), "半马", today + timedelta(days=7)),
            ],
        )
    )
