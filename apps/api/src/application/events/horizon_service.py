"""Application orchestration for CIM Signal #4 horizon queries."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from domain.time import resolve_zone, today_in_zone
from domain.workout.horizon_signals import (
    HorizonInput,
    evaluate_horizon_signals,
    is_horizon_data_fresh,
)
from infrastructure.repositories.horizon import HorizonRepo

MAX_LIST_LIMIT = 500


async def list_horizon_athlete_ids(
    conn: AsyncConnection[DictRow], limit: int = 200
) -> list[str]:
    """Return athlete UUID strings eligible for hourly horizon sweeps."""
    capped = max(1, min(limit, MAX_LIST_LIMIT))
    ids = await HorizonRepo().list_active_athletes(conn, limit=capped)
    return [str(athlete_id) for athlete_id in ids]


async def evaluate_athlete_horizon(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    *,
    now: datetime | None = None,
) -> dict[str, object] | None:
    """Compute horizon signals for one athlete in their own local timezone."""
    repo = HorizonRepo()
    tz_name = await repo.load_athlete_timezone(conn, athlete_id)
    if tz_name is None:
        return None
    instant = now if now is not None else datetime.now(UTC)
    local_dt = instant.astimezone(resolve_zone(tz_name))
    local_day = today_in_zone(tz_name, instant)
    unfinished, latest_act, latest_well, races = await repo.load_snapshot_facts(
        conn, athlete_id, tz_name, local_day
    )
    horizon_input = HorizonInput(
        athlete_id=athlete_id,
        timezone=tz_name,
        local_day=local_day,
        local_hour=local_dt.hour,
        latest_activity_at=latest_act,
        latest_wellness_day=latest_well,
        yesterday_unfinished=unfinished,
        upcoming_races=races,
    )
    signals = evaluate_horizon_signals(horizon_input)
    return {
        "athlete_id": str(athlete_id),
        "timezone": tz_name,
        "local_day": local_day.isoformat(),
        "local_hour": local_dt.hour,
        "data_freshness": "fresh" if is_horizon_data_fresh(horizon_input) else "stale",
        "signals": [sig.to_payload() for sig in signals],
    }
