"""Plan adjustment proposals: what was suggested, and what the athlete decided.

A proposal is a row here before it is anything else. The calendar keeps its
original prescription until the athlete accepts, so this table is the record of
what was suggested, what was accepted, and what was kept.

Three states:

* ``pending`` — suggested, not decided.
* ``applied`` — accepted; the calendar's prescription was rewritten.
* ``reverted`` — kept the original plan.
"""

from __future__ import annotations

import json
from typing import Final, cast
from uuid import UUID

from psycopg import AsyncConnection, AsyncCursor
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool

PENDING: Final = "pending"
APPLIED: Final = "applied"
REVERTED: Final = "reverted"

_STATUSES: Final = frozenset({PENDING, APPLIED, REVERTED})

_COLUMNS: Final = """
adjustment_id, event_id, created_at, decided_at, trigger_type,
trigger_summary, original_prescription, adjusted_prescription,
load_delta_pct, status
"""


def _connect() -> ConnectionContext:
    return get_pool().connection()


class PlanAdjustmentRepo:
    """Reads and writes the adjustment proposals."""

    async def list_for_athlete(
        self, athlete_id: UUID, status: str | None = None
    ) -> list[dict[str, object]]:
        """The athlete's proposals, newest first."""
        if status is not None and status not in _STATUSES:
            raise ValueError(f"unknown adjustment status: {status}")
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                f"""
                SELECT {_COLUMNS} FROM plan_adjustments
                WHERE athlete_id = %s
                  AND (%s::text IS NULL OR status = %s::text)
                ORDER BY created_at DESC
                """,
                (athlete_id, status, status),
            )
            rows = await cur.fetchall()
        return [_row(row) for row in rows]

    async def latest_pending_for_event(
        self, athlete_id: UUID, event_id: str
    ) -> dict[str, object] | None:
        """The newest undecided proposal for one session."""
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                f"""
                SELECT {_COLUMNS} FROM plan_adjustments
                WHERE athlete_id = %s AND event_id = %s AND status = 'pending'
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (athlete_id, event_id),
            )
            row = await cur.fetchone()
        return _row(row) if row is not None else None

    async def insert(
        self,
        athlete_id: UUID,
        event_id: str,
        trigger_type: str,
        trigger_summary: str,
        original_prescription: dict[str, object] | None,
        adjusted_prescription: dict[str, object] | None,
        load_delta_pct: float,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> dict[str, object]:
        """Record a proposal.

        ``conn`` makes the write part of the caller's transaction, so the
        outbound event that announces it commits with it.
        """
        values = (
            athlete_id,
            event_id,
            trigger_type,
            trigger_summary,
            json.dumps(original_prescription, ensure_ascii=True)
            if original_prescription is not None
            else None,
            json.dumps(adjusted_prescription, ensure_ascii=True)
            if adjusted_prescription is not None
            else None,
            load_delta_pct,
        )
        if conn is None:
            async with _connect() as own_conn, own_conn.cursor() as cur:
                return await self._insert(cur, values)
        async with conn.cursor() as cur:
            return await self._insert(cur, values)

    async def _insert(
        self, cur: AsyncCursor[DictRow], values: tuple[object, ...]
    ) -> dict[str, object]:
        _ = await cur.execute(
            f"""
            INSERT INTO plan_adjustments (
                athlete_id, event_id, trigger_type, trigger_summary,
                original_prescription, adjusted_prescription, load_delta_pct, status
            ) VALUES (%s, %s, %s, %s, %s::jsonb, %s::jsonb, %s, 'pending')
            RETURNING {_COLUMNS}
            """,
            values,
        )
        row = await cur.fetchone()
        assert row is not None
        return _row(row)

    async def decide(
        self,
        athlete_id: UUID,
        adjustment_id: UUID,
        status: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> dict[str, object] | None:
        """Record the athlete's decision on one proposal.

        Only a proposal that is still pending can be decided: deciding twice
        would leave the record contradicting itself. ``conn`` puts the write
        in the caller's transaction so the outcome event commits with it.
        """
        if status not in {APPLIED, REVERTED}:
            raise ValueError(f"unexpected decision status: {status}")
        if conn is None:
            async with _connect() as own_conn, own_conn.cursor() as cur:
                return await self._decide(cur, athlete_id, adjustment_id, status)
        async with conn.cursor() as cur:
            return await self._decide(cur, athlete_id, adjustment_id, status)

    async def _decide(
        self,
        cur: AsyncCursor[DictRow],
        athlete_id: UUID,
        adjustment_id: UUID,
        status: str,
    ) -> dict[str, object] | None:
        _ = await cur.execute(
            f"""
            UPDATE plan_adjustments
            SET status = %s, decided_at = now()
            WHERE adjustment_id = %s AND athlete_id = %s AND status = 'pending'
            RETURNING {_COLUMNS}
            """,
            (status, adjustment_id, athlete_id),
        )
        row = await cur.fetchone()
        return _row(row) if row is not None else None

    async def apply_prescription(
        self,
        athlete_id: UUID,
        event_id: str,
        prescription_json: str,
        conn: AsyncConnection[DictRow] | None = None,
    ) -> int:
        """Rewrite one calendar session's prescription with the accepted adjustment.

        The same JSON feeds the stored document and the predicted-distance
        extraction so the two can never disagree. Returns the number of rows
        rewritten: ``0`` means the session is gone and the caller must not
        leave the proposal marked as applied.
        """
        if conn is None:
            async with _connect() as own_conn, own_conn.cursor() as cur:
                return await self._apply_prescription(cur, athlete_id, event_id, prescription_json)
        async with conn.cursor() as cur:
            return await self._apply_prescription(cur, athlete_id, event_id, prescription_json)

    async def _apply_prescription(
        self,
        cur: AsyncCursor[DictRow],
        athlete_id: UUID,
        event_id: str,
        prescription_json: str,
    ) -> int:
        _ = await cur.execute(
                """
                UPDATE training_calendar
                SET workout_prescription = %s::jsonb,
                    predicted_distance_m = COALESCE(
                        (%s::jsonb ->> 'predicted_distance_m')::double precision,
                        predicted_distance_m
                    ),
                    athlete_edited = true
                WHERE athlete_id = %s AND event_id = %s
                """,
                (prescription_json, prescription_json, athlete_id, event_id),
            )
        return cur.rowcount

    async def apply_for_events(
        self,
        conn: AsyncConnection[DictRow],
        athlete_id: UUID,
        event_ids: list[str],
        agent_draft_id: UUID,
    ) -> int:
        """Close every pending proposal on these sessions as applied by the draft.

        A proposal the agent's draft supersedes must not keep showing on the
        Today page after the athlete approved the draft: the two are the same
        decision seen from two places.
        """
        if not event_ids:
            return 0
        async with conn.cursor() as cur:
            _ = await cur.execute(
                "UPDATE plan_adjustments "
                "SET status = 'applied', decided_at = now(), agent_draft_id = %s "
                "WHERE athlete_id = %s AND event_id = ANY(%s) AND status = 'pending'",
                (agent_draft_id, athlete_id, event_ids),
            )
            return cur.rowcount


def _row(row: DictRow | object) -> dict[str, object]:
    """One proposal as a dict, with its two prescriptions parsed."""
    values: dict[str, object] = {
        str(key): value for key, value in cast(dict[str, object], row).items()
    }
    for key in ("original_prescription", "adjusted_prescription"):
        raw = values.get(key)
        if isinstance(raw, str):
            values[key] = json.loads(raw)
    return values
