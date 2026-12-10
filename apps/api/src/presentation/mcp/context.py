"""Who is calling an MCP tool. Identity comes from verified tokens, never from arguments."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from uuid import UUID

from application.auth.agent_tokens import AgentRequestBinding, AgentTokenVerifier
from application.auth.service_tokens import InvalidServiceTokenError
from domain.time import today_in_zone
from infrastructure.auth.models import Athlete
from infrastructure.auth.repo import AthleteRepo
from presentation.auth.deps import athlete_from_access_token

SCOPE_READ = "mcp:read"


@dataclass(frozen=True)
class Principal:
    athlete: Athlete
    operation_id: UUID | None


class McpRejectedError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


async def principal_from_headers(
    authorization: str, service_token: str, verifier: AgentTokenVerifier
) -> Principal:
    """Both credentials must verify and name the same athlete (ADR-0010)."""
    try:
        user = await athlete_from_access_token(_bearer(authorization))
    except Exception as error:
        raise McpRejectedError(401, "FORBIDDEN", "missing or invalid access token") from error
    try:
        grant = verifier.verify(service_token, SCOPE_READ, subject=user.id)
    except InvalidServiceTokenError as error:
        raise McpRejectedError(403, "FORBIDDEN", str(error)) from error
    if not await AthleteRepo().get_by_id(user.id):
        raise McpRejectedError(401, "FORBIDDEN", "athlete not found")
    return Principal(user, grant.operation_id)


def default_day(athlete: Athlete) -> date:
    return today_in_zone(athlete.timezone)


def _bearer(authorization: str) -> str:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise ValueError("missing access token")
    return token.strip()


__all__ = [
    "SCOPE_READ",
    "AgentRequestBinding",
    "McpRejectedError",
    "Principal",
    "default_day",
    "principal_from_headers",
]
