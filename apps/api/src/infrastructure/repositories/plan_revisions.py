"""计划版本：每次生成的整份快照，以及历史版本的读取。"""

from __future__ import annotations

import json
from datetime import datetime
from typing import cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool

_COLUMNS = "revision_id, goal_id, reason, events, phases, created_at"

_INSERT_SQL = (
    "INSERT INTO plan_revisions (athlete_id, goal_id, reason, events, phases) "
    "VALUES (%s, %s, %s, %s::jsonb, %s::jsonb) RETURNING revision_id"
)

# An agent commit writes its snapshot under the draft's id. A second attempt
# with the same draft finds the unique key taken and returns nothing, which
# is how committing twice still writes the plan once.
_AGENT_INSERT_SQL = (
    "INSERT INTO plan_revisions (athlete_id, goal_id, reason, events, phases, agent_draft_id) "
    "VALUES (%s, %s, %s, %s::jsonb, %s::jsonb, %s) "
    "ON CONFLICT (agent_draft_id) DO NOTHING RETURNING revision_id"
)


def _connect() -> ConnectionContext:
    return get_pool().connection()


class PlanRevisionRepo:
    async def insert(
        self,
        athlete_id: UUID,
        goal_id: UUID,
        reason: str,
        events: list[dict[str, object]],
        phases: list[dict[str, object]],
        conn: AsyncConnection[DictRow] | None = None,
    ) -> UUID:
        """写入一次生成的快照，返回版本号。

        ``conn`` makes the write part of the caller's transaction. A plan
        revision that records a plan nobody has is worse than no revision at
        all: the version list would promise a plan that was never written.
        """
        values = (
            athlete_id,
            goal_id,
            reason,
            json.dumps(events, ensure_ascii=True),
            json.dumps(phases, ensure_ascii=True),
        )
        if conn is not None:
            async with conn.cursor() as cur:
                await cur.execute(_INSERT_SQL, values)
                row = await cur.fetchone()
            assert row is not None
            return cast(UUID, row["revision_id"])
        async with _connect() as own_conn, own_conn.cursor() as cur:
            await cur.execute(_INSERT_SQL, values)
            row = await cur.fetchone()
        assert row is not None
        return cast(UUID, row["revision_id"])

    async def insert_if_new(
        self,
        athlete_id: UUID,
        goal_id: UUID,
        reason: str,
        events: list[dict[str, object]],
        phases: list[dict[str, object]],
        agent_draft_id: UUID,
        conn: AsyncConnection[DictRow],
    ) -> UUID | None:
        """Write an agent commit's snapshot; ``None`` when the draft was already committed."""
        values = (
            athlete_id,
            goal_id,
            reason,
            json.dumps(events, ensure_ascii=True),
            json.dumps(phases, ensure_ascii=True),
            agent_draft_id,
        )
        async with conn.cursor() as cur:
            _ = await cur.execute(_AGENT_INSERT_SQL, values)
            row = await cur.fetchone()
        return cast(UUID, row["revision_id"]) if row is not None else None

    async def find_by_agent_draft(
        self,
        athlete_id: UUID,
        agent_draft_id: UUID,
        conn: AsyncConnection[DictRow],
    ) -> DictRow | None:
        """The authoritative receipt, including warnings, for a committed draft."""
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT revision_id, agent_receipt FROM plan_revisions "
                "WHERE athlete_id = %s AND agent_draft_id = %s",
                (athlete_id, agent_draft_id),
            )
            return await cur.fetchone()

    async def record_agent_receipt(
        self,
        conn: AsyncConnection[DictRow],
        revision_id: UUID,
        receipt: dict[str, object],
        before_rows: list[dict[str, object]],
    ) -> None:
        """Persist the receipt and before-images in the calendar transaction."""
        async with conn.cursor() as cur:
            await cur.execute(
                "UPDATE plan_revisions SET agent_receipt = %s::jsonb, "
                "agent_before_rows = %s::jsonb WHERE revision_id = %s",
                (
                    json.dumps(receipt, ensure_ascii=True, default=str),
                    json.dumps(before_rows, ensure_ascii=True, default=str),
                    revision_id,
                ),
            )

    async def list_for_goal(self, athlete_id: UUID, goal_id: UUID) -> list[dict[str, object]]:
        """一个目标的全部版本，最新在前。"""
        async with _connect() as conn, conn.cursor() as cur:
            await cur.execute(
                f"SELECT {_COLUMNS} FROM plan_revisions "
                "WHERE athlete_id = %s AND goal_id = %s ORDER BY created_at DESC",
                (athlete_id, goal_id),
            )
            rows = await cur.fetchall()
        return [_summary(row) for row in rows]

    async def get(self, athlete_id: UUID, revision_id: UUID) -> dict[str, object] | None:
        """单个版本的完整快照。"""
        async with _connect() as conn, conn.cursor() as cur:
            await cur.execute(
                f"SELECT {_COLUMNS} FROM plan_revisions WHERE athlete_id = %s AND revision_id = %s",
                (athlete_id, revision_id),
            )
            row = await cur.fetchone()
        return _detail(row) if row else None


def _summary(row: object) -> dict[str, object]:
    values = dict(cast(dict[str, object], row))
    events = values.get("events")
    phases = values.get("phases")
    return {
        "revision_id": str(values["revision_id"]),
        "reason": str(values["reason"]),
        "created_at": values["created_at"],
        "events_created": len(events) if isinstance(events, list) else 0,
        "phases_created": len(phases) if isinstance(phases, list) else 0,
    }


def _detail(row: object) -> dict[str, object]:
    values = dict(cast(dict[str, object], row))
    summary = _summary(row)
    created = values.get("created_at")
    summary["created_at"] = created if isinstance(created, datetime) else None
    summary["events"] = values.get("events") if isinstance(values.get("events"), list) else []
    summary["phases"] = values.get("phases") if isinstance(values.get("phases"), list) else []
    return summary
