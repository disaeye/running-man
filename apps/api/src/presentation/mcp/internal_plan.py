"""Controlled internal HITL commit, receipt lookup & deadline settlement routes.

These routes are NEVER exposed as model-callable MCP tools. Every endpoint enforces
its own cryptographic service grant (plus athlete JWT & request-body binding on commit).
"""

from __future__ import annotations

import base64
import json
from datetime import datetime
from functools import partial
from typing import cast
from uuid import UUID

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from application.auth.agent_tokens import AgentGrant, AgentRequestBinding, AgentTokenVerifier
from application.auth.service_tokens import (
    SCOPE_PLAN_COMMIT,
    SCOPE_PLAN_SETTLE,
    SCOPE_READ,
    InvalidServiceTokenError,
)
from application.plan.draft_errors import DraftStaleError
from application.plan.draft_resolution import (
    execute_draft_resolution,
    lookup_draft_receipt,
    settle_draft_deadline,
)
from application.plan.draft_resolution_payload import DraftResolutionRequest
from infrastructure.auth.repo import AthleteRepo
from infrastructure.db.pool import get_pool, open_pool
from presentation.auth.deps import athlete_from_access_token

COMMIT_HEADER = "x-agent-commit-token"
SERVICE_HEADER = "x-agent-service"


def _err(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def _bearer_token(authorization: str) -> str:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise ValueError("missing access token")
    return token.strip()


def _parse_json_dict(raw: bytes) -> dict[str, object]:
    loaded = json.loads(raw.decode("utf-8"))
    if not isinstance(loaded, dict):
        raise ValueError("payload must be a JSON object")
    return {str(k): v for k, v in loaded.items()}


def _verify_service(
    verifier: AgentTokenVerifier,
    token: str,
    scope: str,
    *,
    subject: UUID | None = None,
    binding: AgentRequestBinding | None = None,
) -> AgentGrant:
    return verifier.verify(token, scope, subject=subject, binding=binding)


def _build_commit_request(
    body: dict[str, object], athlete_id: UUID
) -> tuple[DraftResolutionRequest, bytes]:
    draft_id = UUID(str(body["draft_id"]))
    resolution_id = UUID(str(body["resolution_id"]))
    payload_sha256 = str(body["payload_sha256"])
    payload_bytes = body["payload_bytes"]
    if not isinstance(payload_bytes, str):
        raise ValueError("payload_bytes must be a UTF-8 string")
    commit_deadline = datetime.fromisoformat(str(body["commit_deadline"]))
    confirm_raw = base64.b64decode(str(body["confirm_body_base64"]), validate=True)
    confirm_obj = _parse_json_dict(confirm_raw)
    if confirm_obj.get("resolution_id") != str(resolution_id):
        raise PermissionError("confirm resolution_id mismatch")
    if confirm_obj.get("payload_sha256") != payload_sha256:
        raise PermissionError("confirm payload_sha256 mismatch")
    req = DraftResolutionRequest(
        athlete_id=athlete_id,
        draft_id=draft_id,
        resolution_id=resolution_id,
        payload_sha256=payload_sha256,
        payload_bytes=payload_bytes,
        commit_deadline=commit_deadline,
    )
    return req, confirm_raw


async def _handle_commit(verifier: AgentTokenVerifier, request: Request) -> JSONResponse:
    try:
        user = await athlete_from_access_token(
            _bearer_token(request.headers.get("authorization", ""))
        )
        if not await AthleteRepo().get_by_id(user.id):
            return _err(401, "FORBIDDEN", "athlete not found")
    except Exception:
        return _err(401, "FORBIDDEN", "missing or invalid access token")
    try:
        body = _parse_json_dict(await request.body())
        req, confirm_raw = _build_commit_request(body, user.id)
    except PermissionError as err:
        return _err(403, "FORBIDDEN", str(err))
    except Exception as err:
        return _err(400, "CONFLICT", str(err))
    binding = AgentRequestBinding.from_request(
        "POST", f"drafts/{req.draft_id}/confirm", confirm_raw, req.resolution_id
    )
    try:
        _verify_service(
            verifier,
            request.headers.get(COMMIT_HEADER, ""),
            SCOPE_PLAN_COMMIT,
            subject=user.id,
            binding=binding,
        )
    except InvalidServiceTokenError as err:
        return _err(403, "FORBIDDEN", str(err))
    try:
        await open_pool()
        async with get_pool().connection() as conn:
            receipt = await execute_draft_resolution(conn, req)
        return JSONResponse(receipt.to_payload())
    except DraftStaleError as err:
        return _err(409, "CONFLICT", str(err))


async def _handle_receipt(verifier: AgentTokenVerifier, request: Request) -> JSONResponse:
    try:
        grant = _verify_service(verifier, request.headers.get(SERVICE_HEADER, ""), SCOPE_READ)
    except InvalidServiceTokenError as err:
        return _err(403, "FORBIDDEN", str(err))
    try:
        draft_id = UUID(cast(str, request.path_params.get("draft_id")))
    except (ValueError, TypeError):
        return _err(400, "CONFLICT", "invalid draft_id")
    await open_pool()
    async with get_pool().connection() as conn:
        return JSONResponse(await lookup_draft_receipt(conn, grant.subject, draft_id))


async def _handle_settle(verifier: AgentTokenVerifier, request: Request) -> JSONResponse:
    try:
        grant = _verify_service(
            verifier, request.headers.get(SERVICE_HEADER, ""), SCOPE_PLAN_SETTLE
        )
    except InvalidServiceTokenError as err:
        return _err(403, "FORBIDDEN", str(err))
    try:
        body = _parse_json_dict(await request.body())
        draft_id = UUID(str(body["draft_id"]))
        resolution_id = UUID(str(body["resolution_id"]))
        deadline = datetime.fromisoformat(str(body["commit_deadline"]))
        raw_goal = body.get("goal_id")
        goal_id = UUID(str(raw_goal)) if raw_goal else None
        sha = str(body.get("payload_sha256") or "")
    except Exception as err:
        return _err(400, "CONFLICT", str(err))
    await open_pool()
    async with get_pool().connection() as conn:
        receipt = await settle_draft_deadline(
            conn,
            grant.subject,
            draft_id,
            resolution_id,
            deadline,
            goal_id=goal_id,
            payload_sha256=sha,
        )
    if receipt is None:
        return JSONResponse({"settled": False, "status": "pending", "draft_id": str(draft_id)})
    return JSONResponse({"settled": True, **receipt.to_payload()})


def routes(verifier: AgentTokenVerifier) -> list[Route]:
    return [
        Route("/internal/plan/commit", partial(_handle_commit, verifier), methods=["POST"]),
        Route(
            "/internal/plan/receipt/{draft_id}",
            partial(_handle_receipt, verifier),
            methods=["GET"],
        ),
        Route(
            "/internal/plan/settle-deadline",
            partial(_handle_settle, verifier),
            methods=["POST"],
        ),
    ]
