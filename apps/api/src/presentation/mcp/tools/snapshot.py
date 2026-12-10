"""MCP tool ``get_athlete_snapshot``: readiness, load, constraints, algorithm versions."""

from __future__ import annotations

import asyncio
from datetime import date

from mcp.server.fastmcp import FastMCP

from domain.generated.algorithms import ALGORITHM_DEFINITIONS
from infrastructure.repositories.athlete_profiles import AthleteProfileRepo
from presentation.api.coach_context import (
    get_calendar_repo,
    get_coach_context,
    get_coach_pmc_repo,
    get_data_health_pool,
)
from presentation.api.plan_state import get_active_plan as _active_plan
from presentation.mcp.context import default_day
from presentation.mcp.support import ToolContext, require_principal, to_tool_error


def _algorithm_versions() -> dict[str, str]:
    return {str(entry["key"]): str(entry["version"]) for entry in ALGORITHM_DEFINITIONS}


def register(server: FastMCP) -> None:
    @server.tool(
        description=(
            "Readiness, load, recommendation, freshness, scheduling constraints "
            "and algorithm versions for one day"
        )
    )
    async def get_athlete_snapshot(
        target_day: date | None = None, ctx: ToolContext | None = None,
    ) -> dict[str, object]:
        principal = require_principal(ctx)
        day = target_day or default_day(principal.athlete)
        try:
            context, profile, active_plan = await asyncio.gather(
                get_coach_context(
                    day,
                    principal.athlete,
                    get_coach_pmc_repo(),
                    get_calendar_repo(),
                    get_data_health_pool(),
                ),
                AthleteProfileRepo().get(principal.athlete.id),
                _active_plan(principal.athlete, None),
            )
        except Exception as error:
            raise to_tool_error(error) from error
        constraints: dict[str, object] = {
            "timezone": principal.athlete.timezone,
            "weekly_training_days": profile.get("weekly_training_days") if profile else None,
            "max_session_duration_min": (
                profile.get("max_session_duration_min") if profile else None
            ),
            "long_run_day": active_plan.long_run_day,
        }
        return {
            **context.model_dump(mode="json"),
            "scheduling_constraints": constraints,
            "algorithm_versions": _algorithm_versions(),
        }
