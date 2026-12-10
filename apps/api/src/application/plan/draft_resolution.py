"""Authoritative cross-DB HITL resolution & deadline settlement (ADR-0011 Q20)."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.plan.draft_changes import PlanChange
from application.plan.draft_commit import (
    BaselineRow,
    DraftCommitOptions,
    commit_versioned_plan_draft,
)
from application.plan.draft_errors import DraftConflictError, DraftMissingError, DraftStaleError
from application.plan.draft_resolution_payload import (
    DraftResolutionReceipt,
    DraftResolutionRequest,
    decode_frozen_payload,
    receipt_from_row,
)
from application.plan.plan_lock import lock_athlete_plan, lock_draft_resolution
from application.plan.proposal_validation import violation_payload
from infrastructure.repositories.draft_resolutions import (
    DraftResolutionInsert,
    DraftResolutionRepo,
)
from infrastructure.repositories.plan_revisions import PlanRevisionRepo


@dataclass(frozen=True)
class _PreparedResolution:
    goal_id: UUID
    changes: Sequence[PlanChange]
    baseline: Sequence[BaselineRow]
    plan_version: int | None
    user_req: frozenset[str]


async def _db_now_past(conn: AsyncConnection[DictRow], moment: datetime) -> bool:
    async with conn.cursor() as cur:
        _ = await cur.execute("SELECT clock_timestamp() >= %s AS past", (moment,))
        row = await cur.fetchone()
    return bool(row["past"]) if row is not None else True


async def _persist_negative(
    conn: AsyncConnection[DictRow],
    repo: DraftResolutionRepo,
    req: DraftResolutionRequest,
    goal_id: UUID,
    reason_code: str,
    receipt_json: dict[str, object],
) -> DraftResolutionReceipt:
    row = await repo.insert_resolution(
        conn,
        DraftResolutionInsert(
            resolution_id=req.resolution_id,
            athlete_id=req.athlete_id,
            draft_id=req.draft_id,
            goal_id=goal_id,
            payload_sha256=req.payload_sha256,
            commit_deadline=req.commit_deadline,
            status="not_applied",
            reason_code=reason_code,
            revision_id=None,
            receipt_json=receipt_json,
        ),
    )
    await conn.commit()
    return receipt_from_row(row, created=True)


async def _existing_for_commit(
    conn: AsyncConnection[DictRow], repo: DraftResolutionRepo, req: DraftResolutionRequest
) -> DraftResolutionReceipt | None:
    existing = await repo.find_by_draft(conn, req.athlete_id, req.draft_id)
    if existing is not None:
        return receipt_from_row(existing, created=False)
    if await repo.find_by_resolution(conn, req.athlete_id, req.resolution_id) is not None:
        raise DraftStaleError("resolution_id 已绑定到其他草案")
    return None


async def execute_draft_resolution(
    conn: AsyncConnection[DictRow], request: DraftResolutionRequest
) -> DraftResolutionReceipt:
    """Resolve one HITL approval atomically under lock order (athlete_plan -> draft_resolution)."""
    repo = DraftResolutionRepo()
    fallback_goal = request.goal_id_hint or UUID(int=0)
    await lock_athlete_plan(conn, request.athlete_id)
    await lock_draft_resolution(conn, request.athlete_id, request.draft_id)

    prior = await _existing_for_commit(conn, repo, request)
    if prior is not None:
        return prior
    if await _db_now_past(conn, request.commit_deadline):
        return await _persist_negative(
            conn, repo, request, fallback_goal, "DEADLINE", {"message": "提交已超过授权截止时间"}
        )
    try:
        goal_id, changes, baseline, plan_ver, user_req, expires_at = decode_frozen_payload(
            request.athlete_id, request.draft_id, request.payload_sha256, request.payload_bytes
        )
    except (ValueError, KeyError, TypeError) as err:
        code = "HASH_MISMATCH" if str(err).startswith("HASH_MISMATCH:") else "INVALID_PAYLOAD"
        return await _persist_negative(
            conn, repo, request, fallback_goal, code, {"message": str(err)}
        )
    if await _db_now_past(conn, expires_at):
        return await _persist_negative(
            conn, repo, request, goal_id, "DEADLINE", {"message": "草案已过期"}
        )
    prepared = _PreparedResolution(goal_id, changes, baseline, plan_ver, user_req)
    return await _commit_within_savepoint(conn, repo, request, prepared)


async def _commit_within_savepoint(
    conn: AsyncConnection[DictRow],
    repo: DraftResolutionRepo,
    req: DraftResolutionRequest,
    prep: _PreparedResolution,
) -> DraftResolutionReceipt:
    target_day = req.target_day if isinstance(req.target_day, date) else None
    opts = DraftCommitOptions(
        target_day=target_day,
        user_requested_event_ids=prep.user_req,
        expected_plan_version=prep.plan_version,
        require_evidence_for_load_increase=True,
        commit=False,
    )
    try:
        async with conn.transaction():
            commit_receipt = await commit_versioned_plan_draft(
                conn, req.athlete_id, prep.goal_id, req.draft_id,
                prep.changes, prep.baseline, opts,
            )
        row = await repo.insert_resolution(
            conn,
            DraftResolutionInsert(
                resolution_id=req.resolution_id,
                athlete_id=req.athlete_id,
                draft_id=req.draft_id,
                goal_id=prep.goal_id,
                payload_sha256=req.payload_sha256,
                commit_deadline=req.commit_deadline,
                status="applied",
                reason_code=None,
                revision_id=commit_receipt.revision_id,
                receipt_json={
                    "warnings": [violation_payload(v) for v in commit_receipt.warnings],
                    "notes": commit_receipt.notes,
                },
            ),
        )
        await conn.commit()
        return receipt_from_row(row, created=True)
    except DraftConflictError as err:
        violations = [violation_payload(v) for v in err.violations]
        body: dict[str, object] = {"message": str(err), "violations": violations}
        return await _persist_negative(conn, repo, req, prep.goal_id, "CONFLICT", body)
    except (DraftStaleError, DraftMissingError, ValueError) as err:
        code = (
            "MISSING"
            if isinstance(err, DraftMissingError)
            else ("STALE" if isinstance(err, DraftStaleError) else "CONFLICT")
        )
        return await _persist_negative(conn, repo, req, prep.goal_id, code, {"message": str(err)})


async def settle_draft_deadline(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    draft_id: UUID,
    resolution_id: UUID,
    commit_deadline: datetime,
    *,
    goal_id: UUID | None = None,
    payload_sha256: str = "",
) -> DraftResolutionReceipt | None:
    """Settle an overdue draft resolution atomically under lock; returns None before deadline."""
    repo = DraftResolutionRepo()
    await lock_athlete_plan(conn, athlete_id)
    await lock_draft_resolution(conn, athlete_id, draft_id)
    existing = await repo.find_by_draft(conn, athlete_id, draft_id)
    if existing is not None:
        return receipt_from_row(existing, created=False)
    if not await _db_now_past(conn, commit_deadline):
        await conn.rollback()
        return None
    req = DraftResolutionRequest(
        athlete_id, draft_id, resolution_id, payload_sha256, "", commit_deadline
    )
    return await _persist_negative(
        conn, repo, req, goal_id or UUID(int=0), "DEADLINE",
        {"message": "超出提交截止时间，已权威收口为未应用"},
    )


async def lookup_draft_receipt(
    conn: AsyncConnection[DictRow], athlete_id: UUID, draft_id: UUID
) -> dict[str, object]:
    """Read authoritative draft status; unknown is non-terminal per 06c §3."""
    row = await DraftResolutionRepo().find_by_draft(conn, athlete_id, draft_id)
    if row is not None:
        return receipt_from_row(row, created=False).to_payload()
    legacy = await PlanRevisionRepo().find_by_agent_draft(athlete_id, draft_id, conn)
    if legacy is not None:
        raw = legacy.get("agent_receipt")
        receipt = dict(raw) if isinstance(raw, Mapping) else {}
        warnings = receipt.get("warnings")
        notes = receipt.get("notes")
        return {
            "found": True,
            "resolution_id": None,
            "draft_id": str(draft_id),
            "status": "applied",
            "created": False,
            "reason_code": None,
            "revision_id": str(legacy["revision_id"]),
            "warnings": warnings if isinstance(warnings, list) else [],
            "notes": notes if isinstance(notes, list) else [],
            "violations": [],
            "message": None,
        }
    return {"found": False, "status": "unknown", "draft_id": str(draft_id)}
