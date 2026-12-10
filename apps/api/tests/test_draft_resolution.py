"""Tests for R3 authoritative HITL draft resolution & deadline settlement."""

from __future__ import annotations

import hashlib
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import UUID, uuid4

import psycopg
import pytest

from application.calendar.manual_changes import CalendarMutations
from application.plan.draft_resolution import (
    execute_draft_resolution,
    lookup_draft_receipt,
    settle_draft_deadline,
)
from application.plan.draft_resolution_payload import DraftResolutionRequest
from application.plan.proposal_materializer import materialize_and_validate_proposal
from infrastructure.db.pool import get_pool, open_pool
from tests.integration.draft_helpers import MONDAY, TODAY, calendar_row, seed_athlete, seed_session
from tests.integration.plan_generation_helpers import delete_athlete, seed_goal, seed_run_history

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


@pytest.fixture
async def resolution_athlete(db_conn: psycopg.Connection) -> AsyncIterator[tuple[UUID, UUID, str]]:
    athlete_id, goal_id = uuid4(), uuid4()
    event_id = f"res-{athlete_id}-tue"
    seed_athlete(db_conn, athlete_id, weekly_training_days=5)
    seed_goal(db_conn, athlete_id, goal_id, TODAY + timedelta(days=45))
    seed_run_history(db_conn, athlete_id, TODAY)
    seed_session(db_conn, athlete_id, goal_id, event_id, MONDAY + timedelta(days=1), "easy", 8000)
    await open_pool()
    try:
        yield athlete_id, goal_id, event_id
    finally:
        delete_athlete(db_conn, athlete_id)


def _freeze_payload(
    athlete_id: UUID,
    draft_id: UUID,
    mat: dict[str, object],
    *,
    expires_at: datetime,
) -> tuple[str, str]:
    payload_bytes = json.dumps(
        {
            "user_id": str(athlete_id),
            "draft_id": str(draft_id),
            "goal_id": mat["goal_id"],
            "scope": "daily_adjust",
            "plan_version": mat["plan_version"],
            "changes": mat["changes"],
            "baseline": mat["baseline"],
            "user_requested_event_ids": [],
            "expires_at": expires_at.isoformat(),
        },
        ensure_ascii=False,
    )
    sha = hashlib.sha256(payload_bytes.encode("utf-8")).hexdigest()
    return payload_bytes, sha


async def test_execute_resolution_applies_once_and_replays_idempotently(
    db_conn: psycopg.Connection,
    resolution_athlete: tuple[UUID, UUID, str],
) -> None:
    athlete_id, goal_id, event_id = resolution_athlete
    intents = [{"op": "cancel", "event_id": event_id}]
    async with get_pool().connection() as conn:
        mat = await materialize_and_validate_proposal(
            conn, athlete_id, goal_id, intents, target_day=TODAY
        )
        await conn.rollback()

    draft_id, res_id = uuid4(), uuid4()
    now = datetime.now(UTC)
    raw, sha = _freeze_payload(athlete_id, draft_id, mat, expires_at=now + timedelta(hours=1))
    req = DraftResolutionRequest(
        athlete_id=athlete_id,
        draft_id=draft_id,
        resolution_id=res_id,
        payload_sha256=sha,
        payload_bytes=raw,
        commit_deadline=now + timedelta(minutes=2),
        goal_id_hint=goal_id,
        target_day=TODAY,
    )
    async with get_pool().connection() as conn:
        first = await execute_draft_resolution(conn, req)
        second = await execute_draft_resolution(conn, req)
        looked = await lookup_draft_receipt(conn, athlete_id, draft_id)

    assert first.status == "applied" and first.created is True and first.revision_id is not None
    assert second.status == "applied" and second.created is False
    assert second.revision_id == first.revision_id
    assert looked["found"] is True and looked["status"] == "applied"
    assert calendar_row(db_conn, athlete_id, event_id)["status"] == "deleted"


async def test_execute_resolution_rejects_hash_mismatch_without_touching_calendar(
    db_conn: psycopg.Connection,
    resolution_athlete: tuple[UUID, UUID, str],
) -> None:
    athlete_id, goal_id, event_id = resolution_athlete
    intents = [{"op": "cancel", "event_id": event_id}]
    async with get_pool().connection() as conn:
        mat = await materialize_and_validate_proposal(
            conn, athlete_id, goal_id, intents, target_day=TODAY
        )
        await conn.rollback()

    draft_id = uuid4()
    now = datetime.now(UTC)
    raw, _ = _freeze_payload(athlete_id, draft_id, mat, expires_at=now + timedelta(hours=1))
    req = DraftResolutionRequest(
        athlete_id=athlete_id,
        draft_id=draft_id,
        resolution_id=uuid4(),
        payload_sha256="f" * 64,
        payload_bytes=raw,
        commit_deadline=now + timedelta(minutes=2),
        goal_id_hint=goal_id,
        target_day=TODAY,
    )
    async with get_pool().connection() as conn:
        receipt = await execute_draft_resolution(conn, req)

    assert receipt.status == "not_applied" and receipt.reason_code == "HASH_MISMATCH"
    assert calendar_row(db_conn, athlete_id, event_id)["status"] == "planned"


async def test_stale_version_persists_not_applied_atomically_via_savepoint_rollback(
    db_conn: psycopg.Connection,
    resolution_athlete: tuple[UUID, UUID, str],
) -> None:
    athlete_id, goal_id, event_id = resolution_athlete
    intents = [{"op": "cancel", "event_id": event_id}]
    async with get_pool().connection() as conn:
        mat = await materialize_and_validate_proposal(
            conn, athlete_id, goal_id, intents, target_day=TODAY
        )
        await conn.rollback()

    await CalendarMutations().update(athlete_id, event_id, {"name": "外部修改"})
    draft_id = uuid4()
    now = datetime.now(UTC)
    raw, sha = _freeze_payload(athlete_id, draft_id, mat, expires_at=now + timedelta(hours=1))
    req = DraftResolutionRequest(
        athlete_id=athlete_id,
        draft_id=draft_id,
        resolution_id=uuid4(),
        payload_sha256=sha,
        payload_bytes=raw,
        commit_deadline=now + timedelta(minutes=2),
        goal_id_hint=goal_id,
        target_day=TODAY,
    )
    async with get_pool().connection() as conn:
        receipt = await execute_draft_resolution(conn, req)
        looked = await lookup_draft_receipt(conn, athlete_id, draft_id)

    assert receipt.status == "not_applied" and receipt.reason_code == "STALE"
    assert looked["found"] is True and looked["status"] == "not_applied"
    assert calendar_row(db_conn, athlete_id, event_id)["status"] == "planned"


async def test_settle_draft_deadline_enforces_authoritative_not_applied(
    db_conn: psycopg.Connection,
    resolution_athlete: tuple[UUID, UUID, str],
) -> None:
    athlete_id, goal_id, event_id = resolution_athlete
    intents = [{"op": "cancel", "event_id": event_id}]
    async with get_pool().connection() as conn:
        mat = await materialize_and_validate_proposal(
            conn, athlete_id, goal_id, intents, target_day=TODAY
        )
        await conn.rollback()

    draft_id, res_id = uuid4(), uuid4()
    future_dl = datetime.now(UTC) + timedelta(minutes=5)
    past_dl = datetime.now(UTC) - timedelta(seconds=10)
    raw, sha = _freeze_payload(
        athlete_id, draft_id, mat, expires_at=datetime.now(UTC) + timedelta(hours=1)
    )
    async with get_pool().connection() as conn:
        too_early = await settle_draft_deadline(
            conn, athlete_id, draft_id, res_id, future_dl, goal_id=goal_id, payload_sha256=sha
        )
        assert too_early is None
        settled = await settle_draft_deadline(
            conn, athlete_id, draft_id, res_id, past_dl, goal_id=goal_id, payload_sha256=sha
        )
        assert settled is not None
        assert settled.status == "not_applied" and settled.reason_code == "DEADLINE"
        late_commit = await execute_draft_resolution(
            conn,
            DraftResolutionRequest(
                athlete_id=athlete_id,
                draft_id=draft_id,
                resolution_id=res_id,
                payload_sha256=sha,
                payload_bytes=raw,
                commit_deadline=datetime.now(UTC) + timedelta(minutes=2),
                goal_id_hint=goal_id,
                target_day=TODAY,
            ),
        )
    assert late_commit.status == "not_applied" and late_commit.created is False
    assert cast(str, calendar_row(db_conn, athlete_id, event_id)["status"]) == "planned"
