"""Persistence for authoritative HITL draft resolutions and idempotent RPE operations."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow


@dataclass(frozen=True)
class DraftResolutionInsert:
    resolution_id: UUID
    athlete_id: UUID
    draft_id: UUID
    goal_id: UUID
    payload_sha256: str
    commit_deadline: datetime
    status: str
    reason_code: str | None
    revision_id: UUID | None
    receipt_json: dict[str, object]


class DraftResolutionRepo:
    async def find_by_draft(
        self, conn: AsyncConnection[DictRow], athlete_id: UUID, draft_id: UUID
    ) -> DictRow | None:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT resolution_id, athlete_id, draft_id, goal_id, payload_sha256,
                       commit_deadline, status, reason_code, revision_id, receipt_json, created_at
                FROM plan_draft_resolutions
                WHERE athlete_id = %s AND draft_id = %s
                """,
                (athlete_id, draft_id),
            )
            return await cur.fetchone()

    async def find_by_resolution(
        self, conn: AsyncConnection[DictRow], athlete_id: UUID, resolution_id: UUID
    ) -> DictRow | None:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT resolution_id, athlete_id, draft_id, goal_id, payload_sha256,
                       commit_deadline, status, reason_code, revision_id, receipt_json, created_at
                FROM plan_draft_resolutions
                WHERE athlete_id = %s AND resolution_id = %s
                """,
                (athlete_id, resolution_id),
            )
            return await cur.fetchone()

    async def insert_resolution(
        self, conn: AsyncConnection[DictRow], record: DraftResolutionInsert
    ) -> DictRow:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                """
                INSERT INTO plan_draft_resolutions (
                    resolution_id, athlete_id, draft_id, goal_id, payload_sha256,
                    commit_deadline, status, reason_code, revision_id, receipt_json
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
                RETURNING resolution_id, athlete_id, draft_id, goal_id, payload_sha256,
                          commit_deadline, status, reason_code, revision_id,
                          receipt_json, created_at
                """,
                (
                    record.resolution_id,
                    record.athlete_id,
                    record.draft_id,
                    record.goal_id,
                    record.payload_sha256,
                    record.commit_deadline,
                    record.status,
                    record.reason_code,
                    record.revision_id,
                    json.dumps(record.receipt_json, ensure_ascii=True, default=str),
                ),
            )
            row = await cur.fetchone()
        assert row is not None
        return row

    async def find_rpe_operation(
        self, conn: AsyncConnection[DictRow], athlete_id: UUID, operation_id: UUID
    ) -> DictRow | None:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT operation_id, athlete_id, activity_id, rpe, source, created_at
                FROM agent_rpe_operations
                WHERE athlete_id = %s AND operation_id = %s
                """,
                (athlete_id, operation_id),
            )
            return await cur.fetchone()

    async def insert_rpe_operation(
        self,
        conn: AsyncConnection[DictRow],
        athlete_id: UUID,
        operation_id: UUID,
        activity_id: str,
        rpe: int | None,
        source: str,
    ) -> None:
        async with conn.cursor() as cur:
            _ = await cur.execute(
                """
                INSERT INTO agent_rpe_operations (
                    operation_id, athlete_id, activity_id, rpe, source
                ) VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (operation_id) DO NOTHING
                """,
                (operation_id, athlete_id, activity_id, rpe, source),
            )
