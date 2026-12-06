"""The athlete named by ``Authorization: Bearer <access_token>``.

For callers that cannot carry a cookie: the MCP server and internal
endpoints. Identity comes from the verified token and is looked up afresh —
never from a header that merely asserts a user id.
"""

from __future__ import annotations

from fastapi import HTTPException, Request, status

from infrastructure.auth.models import Athlete
from presentation.auth.deps import athlete_from_access_token

BEARER = "bearer"


async def get_current_athlete_from_headers(request: Request) -> Athlete:
    header = request.headers.get("authorization") or ""
    scheme, _, token = header.partition(" ")
    if scheme.lower() != BEARER or not token.strip():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="missing access token")
    return await athlete_from_access_token(token.strip())
