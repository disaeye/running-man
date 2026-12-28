"""Route allow-list and credential helpers for the FastAPI -> agent proxy."""

from __future__ import annotations

import re
from typing import Final

from fastapi import Request

from application.auth.service_tokens import (
    SCOPE_AGENT_ADMIN_READ,
    SCOPE_AGENT_ADMIN_WRITE,
    SCOPE_AGENT_CHAT,
    SCOPE_AGENT_DRAFT_CONFIRM,
)

ADMIN_PREFIX: Final = "admin/"
SERVICE_HEADER: Final = "X-Agent-Service"
USER_TOKEN_HEADER: Final = "X-Agent-User-Token"
MCP_TOKEN_HEADER: Final = "X-Agent-Mcp-Token"
COMMIT_TOKEN_HEADER: Final = "X-Agent-Commit-Token"
MAX_BODY_BYTES: Final = 1024 * 1024

ROUTE_SCOPES: Final[dict[tuple[str, str], str]] = {
    ("POST", "chat"): SCOPE_AGENT_CHAT,
    ("POST", "chat/steer"): SCOPE_AGENT_CHAT,
    ("GET", "sessions"): SCOPE_AGENT_CHAT,
    ("GET", "preferences"): SCOPE_AGENT_CHAT,
    ("PATCH", "preferences"): SCOPE_AGENT_CHAT,
    ("GET", "memories"): SCOPE_AGENT_CHAT,
    ("POST", "memories"): SCOPE_AGENT_CHAT,
    ("GET", "admin/config"): SCOPE_AGENT_ADMIN_READ,
    ("GET", "admin/models"): SCOPE_AGENT_ADMIN_READ,
    ("GET", "admin/runs"): SCOPE_AGENT_ADMIN_READ,
    ("GET", "admin/jobs"): SCOPE_AGENT_ADMIN_READ,
    ("GET", "admin/knowledge/sources"): SCOPE_AGENT_ADMIN_READ,
    ("POST", "admin/models"): SCOPE_AGENT_ADMIN_WRITE,
    ("PUT", "admin/models/bindings"): SCOPE_AGENT_ADMIN_WRITE,
    ("PATCH", "admin/config"): SCOPE_AGENT_ADMIN_WRITE,
    ("POST", "admin/knowledge/sources"): SCOPE_AGENT_ADMIN_WRITE,
    ("POST", "admin/knowledge/parse"): SCOPE_AGENT_ADMIN_WRITE,
    ("POST", "admin/knowledge/reindex"): SCOPE_AGENT_ADMIN_WRITE,
    ("POST", "admin/knowledge/debug"): SCOPE_AGENT_ADMIN_WRITE,
    ("GET", "proactive"): SCOPE_AGENT_CHAT,
    ("POST", "admin/jobs/trigger"): SCOPE_AGENT_ADMIN_WRITE,
    ("GET", "admin/evals"): SCOPE_AGENT_ADMIN_READ,
}

PROXY_ROUTES: Final[tuple[tuple[str, tuple[str, ...]], ...]] = (
    ("/chat", ("POST",)),
    ("/chat/steer", ("POST",)),
    ("/sessions", ("GET",)),
    ("/sessions/{session_id}", ("GET",)),
    ("/preferences", ("GET", "PATCH")),
    ("/memories", ("GET", "POST")),
    ("/memories/{memory_id}", ("PATCH", "DELETE")),
    ("/drafts/{draft_id}", ("GET",)),
    ("/drafts/{draft_id}/confirm", ("POST",)),
    ("/drafts/{draft_id}/reject", ("POST",)),
    ("/admin/config", ("GET", "PATCH")),
    ("/admin/models", ("GET", "POST")),
    ("/admin/models/bindings", ("PUT",)),
    ("/admin/models/bindings/{purpose}", ("DELETE",)),
    ("/admin/models/{provider_id}", ("PUT", "DELETE")),
    ("/admin/models/{provider_id}/test", ("POST",)),
    ("/admin/models/{provider_id}/catalog", ("GET",)),
    ("/admin/runs", ("GET",)),
    ("/admin/jobs", ("GET",)),
    ("/admin/knowledge/sources", ("GET", "POST")),
    ("/admin/knowledge/parse", ("POST",)),
    ("/admin/knowledge/sources/{source_id}/chunks", ("GET",)),
    ("/admin/knowledge/sources/{source_id}/withdraw", ("POST",)),
    ("/admin/knowledge/reindex", ("POST",)),
    ("/admin/knowledge/debug", ("POST",)),
    ("/proactive", ("GET",)),
    ("/admin/jobs/{job_id}/retry", ("POST",)),
    ("/admin/jobs/trigger", ("POST",)),
    ("/admin/events/{event_id}/replay", ("POST",)),
    ("/admin/evals", ("GET",)),
    ("/admin/evals/{eval_id}", ("PATCH",)),
)

_UUID_RE = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
_PATTERN_ROUTES: Final[tuple[tuple[re.Pattern[str], frozenset[str], str], ...]] = (
    (re.compile(rf"sessions/{_UUID_RE}\Z"), frozenset({"GET"}), SCOPE_AGENT_CHAT),
    (re.compile(rf"memories/{_UUID_RE}\Z"), frozenset({"PATCH", "DELETE"}), SCOPE_AGENT_CHAT),
    (re.compile(rf"drafts/{_UUID_RE}\Z"), frozenset({"GET"}), SCOPE_AGENT_CHAT),
    (
        re.compile(rf"drafts/{_UUID_RE}/confirm\Z"),
        frozenset({"POST"}),
        SCOPE_AGENT_DRAFT_CONFIRM,
    ),
    (re.compile(rf"drafts/{_UUID_RE}/reject\Z"), frozenset({"POST"}), SCOPE_AGENT_CHAT),
    (
        re.compile(r"admin/models/bindings/(?:chat_primary|chat_fast|decision|embedding)\Z"),
        frozenset({"DELETE"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
    (
        re.compile(rf"admin/models/{_UUID_RE}\Z"),
        frozenset({"PUT", "DELETE"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
    (
        re.compile(rf"admin/models/{_UUID_RE}/test\Z"),
        frozenset({"POST"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
    (
        re.compile(rf"admin/models/{_UUID_RE}/catalog\Z"),
        frozenset({"GET"}),
        SCOPE_AGENT_ADMIN_READ,
    ),
    (
        # Inbound event IDs are opaque strings (or UUIDs); mirror store/events.ts.
        re.compile(r"admin/events/[A-Za-z0-9_.:-]{1,200}/replay\Z"),
        frozenset({"POST"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
    (
        re.compile(rf"admin/knowledge/sources/{_UUID_RE}/chunks\Z"),
        frozenset({"GET"}),
        SCOPE_AGENT_ADMIN_READ,
    ),
    (
        re.compile(rf"admin/knowledge/sources/{_UUID_RE}/withdraw\Z"),
        frozenset({"POST"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
    (
        re.compile(rf"admin/jobs/{_UUID_RE}/retry\Z"),
        frozenset({"POST"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
    (
        re.compile(rf"admin/evals/{_UUID_RE}\Z"),
        frozenset({"PATCH"}),
        SCOPE_AGENT_ADMIN_WRITE,
    ),
)


def is_agent_admin(email: str, allowed: str | None) -> bool:
    """Fail-closed admin check: no configured allow-list means no admins."""
    if not allowed or not email:
        return False
    wanted = email.strip().lower()
    return any(entry.strip().lower() == wanted for entry in allowed.split(",") if entry.strip())


def resolve_route(path: str, method: str) -> tuple[str, str] | None:
    """Return ``(upstream_path, scope)`` only for an explicit route/method pair."""
    clean = re.sub(r"/+", "/", path.strip("/"))
    if not clean or ".." in clean.split("/"):
        return None
    upper = method.upper()
    scope = ROUTE_SCOPES.get((upper, clean))
    if scope:
        return clean, scope
    for pattern, allowed_methods, target_scope in _PATTERN_ROUTES:
        if upper in allowed_methods and pattern.fullmatch(clean):
            return clean, target_scope
    return None


def extract_access_token(request: Request) -> str | None:
    """Extract the verified user's raw access token from cookie or Bearer header."""
    cookie = request.cookies.get("access_token")
    if cookie:
        return cookie.strip()
    auth = request.headers.get("authorization", "")
    scheme, _, token = auth.partition(" ")
    if scheme.lower() == "bearer" and token.strip():
        return token.strip()
    return None
