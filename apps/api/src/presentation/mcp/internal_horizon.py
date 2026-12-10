"""Internal worker routes exposing CIM Signal #4 horizon inputs/signals & plan validation."""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import date
from functools import partial
from typing import Final
from uuid import UUID

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from application.auth.agent_tokens import AgentGrant, AgentTokenVerifier
from application.auth.service_tokens import SCOPE_READ, InvalidServiceTokenError
from application.events.horizon_service import (
    evaluate_athlete_horizon,
    list_horizon_athlete_ids,
)
from application.plan.draft_errors import DraftMissingError
from application.plan.proposal_materializer import materialize_and_validate_proposal
from infrastructure.db.pool import get_pool, open_pool

SERVICE_HEADER: Final = "x-agent-service"
WORKER_ACTOR: Final = "agent-worker"
DEFAULT_LIMIT: Final = 200
HTTP_BAD_REQUEST: Final = 400
HTTP_FORBIDDEN: Final = 403
HTTP_NOT_FOUND: Final = 404
HTTP_CONFLICT: Final = 409


def _err(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def _verify_read(verifier: AgentTokenVerifier, request: Request) -> AgentGrant:
    token = request.headers.get(SERVICE_HEADER, "")
    return verifier.verify(token, SCOPE_READ)


def _verify_worker(verifier: AgentTokenVerifier, request: Request) -> AgentGrant:
    grant = _verify_read(verifier, request)
    if grant.actor != WORKER_ACTOR:
        raise InvalidServiceTokenError("worker service actor required")
    return grant


def _parse_validate_body(
    raw: bytes,
) -> tuple[UUID, list[Mapping[str, object]], frozenset[str], date | None]:
    loaded = json.loads(raw.decode("utf-8"))
    if not isinstance(loaded, dict):
        raise ValueError("payload must be a JSON object")
    goal_id = UUID(str(loaded["goal_id"]))
    raw_changes = loaded.get("changes")
    if not isinstance(raw_changes, list) or not all(isinstance(c, dict) for c in raw_changes):
        raise ValueError("changes must be a list of objects")
    changes: list[Mapping[str, object]] = [
        {str(k): v for k, v in item.items()} for item in raw_changes
    ]
    raw_req = loaded.get("user_requested_event_ids")
    requested = (
        frozenset(str(x) for x in raw_req if x) if isinstance(raw_req, list) else frozenset()
    )
    raw_day = loaded.get("target_day")
    cleaned_day = raw_day.strip() if isinstance(raw_day, str) else ""
    target_day = date.fromisoformat(cleaned_day) if cleaned_day else None
    return goal_id, changes, requested, target_day


async def _handle_list_athletes(verifier: AgentTokenVerifier, request: Request) -> JSONResponse:
    try:
        _verify_worker(verifier, request)
    except InvalidServiceTokenError as err:
        return _err(HTTP_FORBIDDEN, "FORBIDDEN", str(err))
    raw_limit = request.query_params.get("limit")
    try:
        limit = int(raw_limit) if raw_limit is not None else DEFAULT_LIMIT
    except ValueError:
        limit = DEFAULT_LIMIT
    await open_pool()
    async with get_pool().connection() as conn:
        athlete_ids = await list_horizon_athlete_ids(conn, limit=limit)
    return JSONResponse({"athlete_ids": athlete_ids})


async def _handle_signals(verifier: AgentTokenVerifier, request: Request) -> JSONResponse:
    try:
        grant = _verify_read(verifier, request)
    except InvalidServiceTokenError as err:
        return _err(HTTP_FORBIDDEN, "FORBIDDEN", str(err))
    await open_pool()
    async with get_pool().connection() as conn:
        payload = await evaluate_athlete_horizon(conn, grant.subject)
    if payload is None:
        return _err(HTTP_NOT_FOUND, "MISSING", "athlete not found")
    return JSONResponse(payload)


async def _handle_validate_proposal(
    verifier: AgentTokenVerifier, request: Request
) -> JSONResponse:
    try:
        grant = _verify_worker(verifier, request)
    except InvalidServiceTokenError as err:
        return _err(HTTP_FORBIDDEN, "FORBIDDEN", str(err))
    try:
        goal_id, changes, requested, target_day = _parse_validate_body(await request.body())
    except Exception as err:
        return _err(HTTP_BAD_REQUEST, "CONFLICT", str(err))
    try:
        await open_pool()
        async with get_pool().connection() as conn:
            result = await materialize_and_validate_proposal(
                conn,
                grant.subject,
                goal_id,
                changes,
                target_day=target_day,
                user_requested_event_ids=requested,
            )
            await conn.rollback()
            return JSONResponse(result)
    except DraftMissingError as err:
        return _err(HTTP_NOT_FOUND, "MISSING", str(err))
    except ValueError as err:
        return _err(HTTP_CONFLICT, "CONFLICT", str(err))


def routes(verifier: AgentTokenVerifier) -> list[Route]:
    return [
        Route(
            "/internal/horizon/athletes",
            partial(_handle_list_athletes, verifier),
            methods=["GET"],
        ),
        Route(
            "/internal/horizon/signals",
            partial(_handle_signals, verifier),
            methods=["GET"],
        ),
        Route(
            "/internal/horizon/validate-proposal",
            partial(_handle_validate_proposal, verifier),
            methods=["POST"],
        ),
    ]
