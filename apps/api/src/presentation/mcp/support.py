"""Tool-side helpers with no dependency on server assembly (avoids a server<->tools cycle)."""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta

from fastapi import HTTPException
from mcp.server.fastmcp import Context
from mcp.server.fastmcp.exceptions import ToolError
from mcp.server.session import ServerSession
from starlette.requests import Request

from presentation.mcp.context import Principal

HTTP_404 = 404
MAX_WINDOW = timedelta(days=90)
ToolContext = Context[ServerSession, None, Request]


def envelope(code: str, message: str) -> str:
    """The five-category error envelope carried in ``ToolError`` text."""
    return json.dumps({"error": {"code": code, "message": message}}, ensure_ascii=False)


def require_principal(ctx: ToolContext | None) -> Principal:
    if ctx is None:
        raise ToolError(envelope("FORBIDDEN", "no request context"))
    request: Request | None = ctx.request_context.request
    if request is None:
        raise ToolError(envelope("FORBIDDEN", "no authenticated athlete"))
    principal: Principal = request.state.mcp_principal
    return principal


def require_window(start: object, end: object) -> None:
    if not (hasattr(start, "toordinal") and hasattr(end, "toordinal")) or start > end:  # type: ignore[operator]
        raise ToolError(envelope("CONFLICT", "invalid date range"))
    if end - start > MAX_WINDOW:  # type: ignore[operator]
        raise ToolError(envelope("CONFLICT", "date range must not exceed 90 days"))


def to_tool_error(error: Exception) -> ToolError:
    """Map a storage/HTTP failure to a category without leaking its detail."""
    if isinstance(error, ToolError):
        return error
    if isinstance(error, HTTPException):
        code = "MISSING" if error.status_code == HTTP_404 else "FORBIDDEN"
        return ToolError(envelope(code, str(error.detail)))
    return ToolError(envelope("TRANSIENT", "data temporarily unavailable"))


def json_scalar(value: object) -> object:
    """Normalize dates and datetimes inside ad-hoc repo dicts into JSON-safe values."""
    if isinstance(value, datetime | date):
        return value.isoformat()
    return value
