import json
from typing import cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool
from infrastructure.repositories.session_effectiveness import IN_PLAN_PREDICATE


def _connect() -> ConnectionContext:
    return get_pool().connection()


async def create_manual_activity(
    athlete_id: UUID,
    activity: dict[str, object],
    event_link: dict[str, object] | None = None,
    conn: AsyncConnection[DictRow] | None = None,
) -> dict[str, object]:
    """Store a hand-written activity.

    With ``conn`` the write runs on the caller's connection and takes part in
    the caller's transaction, so the activity and the note about what it
    invalidates commit together. Without it, the write commits on its own.
    """
    query = """
    INSERT INTO activity_summary (
        activity_id, athlete_id, start_time, sport, distance_m, duration_s,
        avg_hr, max_hr, external_id, source, file_type, device_name, raw_data,
        has_gps, has_hr, has_power, has_cadence, has_streams, stream_sample_count
    ) VALUES (
        %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
        %s::jsonb, false, %s, false, false, false, 0
    ) RETURNING activity_id, start_time, sport, distance_m, duration_s, avg_hr, max_hr
    """
    values = (
        activity["activity_id"],
        athlete_id,
        activity["start_time"],
        activity["sport"],
        activity.get("distance_m"),
        activity["duration_s"],
        activity.get("avg_hr"),
        activity.get("max_hr"),
        activity["external_id"],
        activity["source"],
        activity["file_type"],
        activity["name"],
        json.dumps(activity["raw_data"], ensure_ascii=True),
        activity.get("avg_hr") is not None,
    )
    if conn is not None:
        return await _write_on(conn, athlete_id, activity, event_link, query, values)
    async with _connect() as own_conn:
        result = await _write_on(own_conn, athlete_id, activity, event_link, query, values)
        await own_conn.commit()
        return result


async def _write_on(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    activity: dict[str, object],
    event_link: dict[str, object] | None,
    query: str,
    values: tuple[object, ...],
) -> dict[str, object]:
    async with conn.cursor() as cur:
        _ = await cur.execute(query, values)
        row = await cur.fetchone()
        if row is None:
            raise RuntimeError("manual activity insert returned no row")
        if event_link is not None:
            raw_data = cast(dict[str, object], activity["raw_data"])
            _ = await cur.execute(
                f"""
                UPDATE training_calendar AS session SET done = true, status = 'completed',
                    linked_activity_id = %s, completed_distance_m = %s,
                    completed_duration_s = %s, completed_avg_hr = %s,
                    completed_rpe = %s, actual_logged_at = now()
                WHERE session.athlete_id = %s AND session.event_id = %s
                  AND (session.start_time AT TIME ZONE %s)::date = %s
                  AND session.status = 'planned' AND session.done = false
                  AND session.linked_activity_id IS NULL
                  AND {IN_PLAN_PREDICATE}
                RETURNING session.event_id
                """,
                (
                    activity["activity_id"],
                    activity.get("distance_m"),
                    activity["duration_s"],
                    activity.get("avg_hr"),
                    raw_data.get("rpe"),
                    athlete_id,
                    event_link["event_id"],
                    event_link["timezone"],
                    event_link["local_day"],
                ),
            )
            if await cur.fetchone() is None:
                raise LookupError("计划训练不存在")
        return dict(row)


async def set_activity_rpe(athlete_id: UUID, activity_id: str, rpe: int | None) -> bool:
    """写入自评用力程度；同时同步已关联计划事件的 completed_rpe。"""
    update_activity = (
        "UPDATE activity_summary SET rpe = %s "
        "WHERE athlete_id = %s AND activity_id = %s RETURNING activity_id"
    )
    update_event = (
        "UPDATE training_calendar SET completed_rpe = %s "
        "WHERE athlete_id = %s AND linked_activity_id = %s"
    )
    async with _connect() as conn, conn.cursor() as cur:
        _ = await cur.execute(update_activity, (rpe, athlete_id, activity_id))
        updated = await cur.fetchone() is not None
        if updated:
            _ = await cur.execute(update_event, (rpe, athlete_id, activity_id))
        return updated
