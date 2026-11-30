"""Remove provider activities only with both window and per-ID evidence."""

from __future__ import annotations

import logging
from datetime import date

import psycopg

from infrastructure.integrations.intervals.sync_helpers import (
    athlete_timezone as _athlete_timezone,
)
from infrastructure.integrations.intervals.sync_types import ActivityWindow, ReconciliationClient

logger = logging.getLogger(__name__)

_SOURCE = "intervals_icu"


async def reconcile_ghosts(
    conn: psycopg.Connection,
    athlete_id: str,
    window_start: date,
    window_end: date,
    window: ActivityWindow,
    client: ReconciliationClient,
) -> int:
    if not window.complete:
        return 0
    ids = [activity.get("id") for activity in window.activities]
    remote_ids = {id_ for id_ in ids if isinstance(id_, str) and id_}
    if len(remote_ids) != len(ids):
        return 0

    local_ids = _local_interval_ids(conn, athlete_id, window_start, window_end)
    ghosts: list[str] = []
    for local_id, remote_id in local_ids.items():
        if remote_id not in remote_ids and await client.activity_is_missing(remote_id):
            ghosts.append(local_id)
    if not ghosts:
        return 0

    deleted = 0
    with conn.cursor() as cur:
        for ghost_id in ghosts:
            _ = cur.execute(
                "DELETE FROM activity_streams WHERE athlete_id = %s AND activity_id = %s",
                (athlete_id, ghost_id),
            )
            _ = cur.execute(
                "DELETE FROM activity_laps WHERE athlete_id = %s AND activity_id = %s",
                (athlete_id, ghost_id),
            )
            _ = cur.execute(
                "DELETE FROM activity_summary WHERE athlete_id = %s AND activity_id = %s",
                (athlete_id, ghost_id),
            )
            deleted += cur.rowcount
        logger.info(
            "reconcile_ghosts: athlete=%s deleted=%d ghosts=%s",
            athlete_id,
            deleted,
            sorted(ghosts),
        )
    return deleted


def _local_interval_ids(
    conn: psycopg.Connection,
    athlete_id: str,
    window_start: date,
    window_end: date,
) -> dict[str, str]:
    # Same reason as the sync window: this filter has to select the rows the
    # upstream list call covered, and that list call is bounded by the
    # athlete's local dates. Filtering on the session zone would leave an
    # evening activity in the window unmatched and wrongly delete it as a ghost.
    zone = _athlete_timezone(conn, athlete_id)
    with conn.cursor() as cur:
        _ = cur.execute(
            """
            SELECT activity_id, COALESCE(NULLIF(regexp_replace(external_id, '^app:', ''), ''),
                                         activity_id) AS remote_id FROM activity_summary
            WHERE athlete_id = %s AND source = %s AND deleted_at IS NULL
              AND (start_time AT TIME ZONE %s)::date BETWEEN %s AND %s
            """,
            (athlete_id, _SOURCE, zone, window_start, window_end),
        )
        return {_decode_id(row[0]): _decode_id(row[1]) for row in cur.fetchall()}


def _decode_id(value: object) -> str:
    if isinstance(value, bytes):
        return value.decode()
    return str(value)

