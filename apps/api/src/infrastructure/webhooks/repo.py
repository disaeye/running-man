import json
from typing import Protocol
from uuid import UUID

from psycopg.rows import dict_row

from infrastructure.db.plan_lock import bump_plan_version, lock_athlete_plan
from infrastructure.db.pool import ConnectionContext, get_pool


def _as_uuid(raw: str | None) -> UUID | None:
    if not raw:
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


class CalendarEventRecord(Protocol):
    """The calendar webhook event fields the repository persists, structurally typed.

    The pydantic payload models in the application layer satisfy this without
    the repository having to import them.
    """

    id: str
    oauth_client_id: str | None
    start_time: str | None
    category: str
    sport_type: str | None
    name: str | None
    workout_xml: str | None
    predicted_tss: float | None
    status: str


class DeletedEventRecord(Protocol):
    id: str


def _connect() -> ConnectionContext:
    return get_pool().connection()


class WebhookEventStore:
    async def insert_once(
        self, event_key: str, event_type: str, athlete_id: str | None, payload: dict[str, object]
    ) -> bool:
        """Record a delivery. True when it must be handled now.

        A key seen before is claimed again only while it is still pending.
        """
        query = """
        INSERT INTO webhook_events (event_key, event_type, athlete_id, payload)
        VALUES (%s, %s, %s, %s::jsonb)
        ON CONFLICT (event_key) DO UPDATE
        SET payload = EXCLUDED.payload, received_at = now()
        WHERE webhook_events.status = 'pending'
        RETURNING event_key
        """
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                query, (event_key, event_type, athlete_id, json.dumps(payload))
            )
            return await cur.fetchone() is not None

    async def mark_done(self, event_key: str) -> None:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "UPDATE webhook_events SET status = 'done', handled_at = now() "
                "WHERE event_key = %s",
                (event_key,),
            )

    async def pending_for(self, athlete_id: str | None) -> list[dict[str, object]]:
        query = """
        SELECT event_key, payload FROM webhook_events
        WHERE athlete_id::text = %s AND status = 'pending' ORDER BY received_at
        """
        async with _connect() as conn, conn.cursor(row_factory=dict_row) as cur:
            _ = await cur.execute(query, (athlete_id,))
            return [dict(row) for row in await cur.fetchall()]


class WebhookEffectRepo:
    async def update_activity_analysis(
        self,
        activity_id: str,
        _tss: float | None,
        _np: float | None,
        icu_ctl: float | None,
    ) -> None:
        query = """
        UPDATE activity_summary
        SET icu_ctl = COALESCE(%s, icu_ctl)
        WHERE activity_id = %s
        """
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(query, (icu_ctl, activity_id))

    async def upsert_calendar_event(self, athlete_id: str, event: CalendarEventRecord) -> None:
        uid = _as_uuid(athlete_id)
        query = """
        INSERT INTO training_calendar
        (event_id, athlete_id, start_time, category, sport_type, name, workout_xml,
         predicted_tss, external_id, status)
        VALUES (%s, %s, COALESCE(%s::timestamptz, now()), %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (event_id) DO UPDATE SET start_time = EXCLUDED.start_time,
        category = EXCLUDED.category,
        sport_type = EXCLUDED.sport_type, name = EXCLUDED.name, workout_xml = EXCLUDED.workout_xml,
        predicted_tss = EXCLUDED.predicted_tss, external_id = EXCLUDED.external_id,
        status = EXCLUDED.status
        """
        async with _connect() as conn:
            if uid is not None:
                await lock_athlete_plan(conn, uid)
            async with conn.cursor() as cur:
                _ = await cur.execute(
                    query,
                    (
                        event.id,
                        athlete_id,
                        event.start_time,
                        event.category,
                        event.sport_type,
                        event.name,
                        event.workout_xml,
                        event.predicted_tss,
                        event.oauth_client_id,
                        event.status,
                    ),
                )
            if uid is not None:
                _ = await bump_plan_version(conn, uid)

    async def delete_calendar_event(
        self, event: DeletedEventRecord, athlete_id: str | None = None
    ) -> None:
        async with _connect() as conn:
            uid = _as_uuid(athlete_id)
            if uid is None:
                async with conn.cursor() as cur:
                    _ = await cur.execute(
                        "SELECT athlete_id FROM training_calendar WHERE event_id = %s",
                        (event.id,),
                    )
                    owner = await cur.fetchone()
                    raw_owner = (
                        owner.get("athlete_id")
                        if isinstance(owner, dict)
                        else (owner[0] if owner else None)
                    )
                    uid = _as_uuid(str(raw_owner) if raw_owner is not None else None)
            if uid is not None:
                await lock_athlete_plan(conn, uid)
            async with conn.cursor() as cur:
                _ = await cur.execute(
                    "UPDATE training_calendar SET status = 'deleted' WHERE event_id = %s",
                    (event.id,),
                )
                changed = cur.rowcount > 0
            if uid is not None and changed:
                _ = await bump_plan_version(conn, uid)

    async def mark_settings_stale(self, _athlete_id: str | None) -> None:
        return None
