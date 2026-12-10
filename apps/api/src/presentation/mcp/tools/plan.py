"""MCP tool ``get_active_plan``: active plan state plus revision_id and pending adjustments."""

from __future__ import annotations

from mcp.server.fastmcp import FastMCP

from application.plan.plan_lock import read_plan_version
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.plan_adjustments import PlanAdjustmentRepo
from infrastructure.repositories.plan_revisions import PlanRevisionRepo
from presentation.api.plan_state import get_active_plan as _active_plan
from presentation.mcp.support import ToolContext, json_scalar, require_principal, to_tool_error


def register(server: FastMCP) -> None:
    @server.tool(
        description=(
            "The plan in force, its phases, current week's sessions, "
            "latest revision_id, and pending adjustments"
        )
    )
    async def get_active_plan(ctx: ToolContext | None = None) -> dict[str, object]:
        principal = require_principal(ctx)
        try:
            plan = await _active_plan(principal.athlete, None)
            revisions = (
                await PlanRevisionRepo().list_for_goal(principal.athlete.id, plan.goal_id)
                if plan.goal_id is not None
                else []
            )
            pending = await PlanAdjustmentRepo().list_for_athlete(
                principal.athlete.id, status="pending"
            )
            await open_pool()
            async with get_pool().connection() as conn:
                plan_version = await read_plan_version(conn, principal.athlete.id)
        except Exception as error:
            raise to_tool_error(error) from error
        revision_id = str(revisions[0]["revision_id"]) if revisions else None
        trimmed_pending = [
            {
                "adjustment_id": str(item.get("adjustment_id") or ""),
                "event_id": str(item.get("event_id") or ""),
                "trigger_type": item.get("trigger_type"),
                "trigger_summary": item.get("trigger_summary"),
                "load_delta_pct": item.get("load_delta_pct"),
                "created_at": json_scalar(item.get("created_at")),
            }
            for item in pending
        ]
        return {
            **plan.model_dump(mode="json"),
            "revision_id": revision_id,
            "plan_version": plan_version,
            "pending_adjustments": trimmed_pending,
        }
