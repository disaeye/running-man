"""MCP tool ``record_session_rpe``: idempotent, athlete-locked session RPE recording."""

from __future__ import annotations

from uuid import UUID

from mcp.server.fastmcp import FastMCP
from mcp.server.fastmcp.exceptions import ToolError

from application.computation.invalidation import record_invalidation
from application.plan.plan_lock import bump_plan_version, lock_athlete_plan
from domain.derived_scopes import REPORTED_CHANGE_SCOPES
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.activity_mutations import ActivityMutationRepo
from infrastructure.repositories.draft_resolutions import DraftResolutionRepo
from presentation.mcp.support import ToolContext, envelope, require_principal, to_tool_error

MAX_RPE = 10
MIN_RPE = 1


def _validate_rpe_inputs(rpe: int | None, source: str) -> str:
    if rpe is not None and (isinstance(rpe, bool) or not (MIN_RPE <= rpe <= MAX_RPE)):
        raise ToolError(envelope("CONFLICT", "rpe 必须是 1 至 10 的整数，或 null（清除）"))
    clean_source = source.strip()
    if not clean_source:
        raise ToolError(envelope("CONFLICT", "source 不能为空"))
    return clean_source


def register(server: FastMCP) -> None:
    @server.tool(
        description=(
            "Record or clear subjective RPE (1-10 or null) for an explicitly identified activity, "
            "idempotently keyed by operation_id"
        )
    )
    async def record_session_rpe(
        activity_id: str,
        rpe: int | None,
        source: str,
        operation_id: UUID,
        ctx: ToolContext | None = None,
    ) -> dict[str, object]:
        principal = require_principal(ctx)
        clean_source = _validate_rpe_inputs(rpe, source)
        try:
            await open_pool()
            async with get_pool().connection() as conn:
                await lock_athlete_plan(conn, principal.athlete.id)
                repo = DraftResolutionRepo()
                prior = await repo.find_rpe_operation(conn, principal.athlete.id, operation_id)
                if prior is not None:
                    if prior["activity_id"] != activity_id or prior["rpe"] != rpe:
                        raise ToolError(envelope("CONFLICT", "operation_id 已绑定其他活动或 RPE"))
                    return {
                        "ok": True,
                        "created": False,
                        "operation_id": str(operation_id),
                        "activity_id": activity_id,
                        "rpe": rpe,
                        "source": str(prior["source"]),
                    }
                updated = await ActivityMutationRepo().set_rpe(
                    principal.athlete.id, activity_id, rpe, conn
                )
                if not updated:
                    raise ToolError(envelope("MISSING", f"未找到训练活动 {activity_id}"))
                gen = await record_invalidation(
                    conn, principal.athlete.id, REPORTED_CHANGE_SCOPES, "activity:rpe"
                )
                plan_ver = await bump_plan_version(conn, principal.athlete.id)
                await repo.insert_rpe_operation(
                    conn, principal.athlete.id, operation_id, activity_id, rpe, clean_source
                )
                await conn.commit()
                return {
                    "ok": True,
                    "created": True,
                    "operation_id": str(operation_id),
                    "activity_id": activity_id,
                    "rpe": rpe,
                    "source": clean_source,
                    "recompute_generation": gen,
                    "plan_version": plan_ver,
                }
        except ToolError:
            raise
        except Exception as error:
            raise to_tool_error(error) from error
