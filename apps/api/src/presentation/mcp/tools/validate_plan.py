"""MCP tool ``validate_plan_proposal``: deterministic R1 materialization & safety validation."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from mcp.server.fastmcp import FastMCP
from mcp.server.fastmcp.exceptions import ToolError

from application.plan.draft_errors import DraftMissingError
from application.plan.proposal_materializer import materialize_and_validate_proposal
from infrastructure.db.pool import get_pool, open_pool
from presentation.mcp.support import ToolContext, envelope, require_principal, to_tool_error


def register(server: FastMCP) -> None:
    @server.tool(
        description=(
            "Materialize structured plan-change intents deterministically and validate all rules; "
            "never writes to the calendar"
        )
    )
    async def validate_plan_proposal(
        goal_id: UUID,
        changes: list[dict[str, object]],
        user_requested_event_ids: list[str] | None = None,
        target_day: date | None = None,
        ctx: ToolContext | None = None,
    ) -> dict[str, object]:
        principal = require_principal(ctx)
        requested = frozenset(str(item) for item in (user_requested_event_ids or []) if item)
        try:
            await open_pool()
            async with get_pool().connection() as conn:
                result = await materialize_and_validate_proposal(
                    conn,
                    principal.athlete.id,
                    goal_id,
                    changes,
                    target_day=target_day,
                    user_requested_event_ids=requested,
                )
                await conn.rollback()
                return result
        except DraftMissingError as error:
            raise ToolError(envelope("MISSING", str(error))) from error
        except ValueError as error:
            raise ToolError(envelope("CONFLICT", str(error))) from error
        except Exception as error:
            raise to_tool_error(error) from error
