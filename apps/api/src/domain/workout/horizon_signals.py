"""Pure domain evaluation for CIM Signal #4: Horizon / Time-Progression Signals."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Final
from uuid import UUID

RACE_COUNTDOWN_DAYS: Final[frozenset[int]] = frozenset({21, 14, 7, 3, 1})


@dataclass(frozen=True)
class PlannedDaySession:
    event_id: str
    local_day: date
    scheduled_at: datetime
    training_type: str
    name: str


@dataclass(frozen=True)
class RaceHorizon:
    goal_id: UUID
    title: str
    target_date: date


@dataclass(frozen=True)
class HorizonInput:
    athlete_id: UUID
    timezone: str
    local_day: date
    local_hour: int
    latest_activity_at: datetime | None
    latest_wellness_day: date | None
    yesterday_unfinished: Sequence[PlannedDaySession] = ()
    upcoming_races: Sequence[RaceHorizon] = ()


@dataclass(frozen=True)
class HorizonSignal:
    kind: str
    dedupe_key: str
    severity: str
    summary: str
    metadata: dict[str, object] = field(default_factory=dict)

    def to_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "dedupe_key": self.dedupe_key,
            "severity": self.severity,
            "summary": self.summary,
            "metadata": self.metadata,
        }


def is_horizon_data_fresh(data: HorizonInput) -> bool:
    """Distinguish fresh athlete telemetry from a stale/unsynced wearable."""
    if data.latest_wellness_day is not None and data.latest_wellness_day >= data.local_day:
        return True
    if not data.yesterday_unfinished or data.latest_activity_at is None:
        return False
    max_scheduled = max(session.scheduled_at for session in data.yesterday_unfinished)
    return data.latest_activity_at >= max_scheduled


def evaluate_horizon_signals(data: HorizonInput) -> list[HorizonSignal]:
    """Derive deterministic time-progression signals without LLM involvement."""
    signals: list[HorizonSignal] = []
    if data.yesterday_unfinished:
        fresh = is_horizon_data_fresh(data)
        yesterday_iso = (data.yesterday_unfinished[0].local_day).isoformat()
        event_ids = [item.event_id for item in data.yesterday_unfinished]
        training_types = [item.training_type for item in data.yesterday_unfinished]
        if fresh:
            names = "、".join(item.name or item.training_type for item in data.yesterday_unfinished)
            signals.append(
                HorizonSignal(
                    kind="missed_session",
                    dedupe_key=f"horizon:missed:{data.local_day.isoformat()}",
                    severity="warning",
                    summary=f"昨日（{yesterday_iso}）计划课表未完成：{names}（设备数据已同步）。",
                    metadata={
                        "day": yesterday_iso,
                        "event_ids": event_ids,
                        "training_types": training_types,
                        "fresh": True,
                    },
                )
            )
        else:
            signals.append(
                HorizonSignal(
                    kind="sync_stale",
                    dedupe_key=f"horizon:sync_stale:{data.local_day.isoformat()}",
                    severity="info",
                    summary=(
                        f"昨日（{yesterday_iso}）课表尚未标记完成，且今日健康/运动同步数据"
                        "未更新，请先确认是否设备未同步。"
                    ),
                    metadata={
                        "day": yesterday_iso,
                        "event_ids": event_ids,
                        "fresh": False,
                    },
                )
            )

    for race in data.upcoming_races:
        days_left = (race.target_date - data.local_day).days
        if days_left in RACE_COUNTDOWN_DAYS:
            signals.append(
                HorizonSignal(
                    kind="race_countdown",
                    dedupe_key=f"horizon:race:{race.goal_id}:{days_left}",
                    severity="info",
                    summary=f"距离目标赛事「{race.title}」还有 {days_left} 天。",
                    metadata={
                        "goal_id": str(race.goal_id),
                        "days_left": days_left,
                        "target_date": race.target_date.isoformat(),
                    },
                )
            )
    return signals
