"""MCP tools exposed to the Agent runtime (read-only + validation + RPE recording)."""

from __future__ import annotations

from mcp.server.fastmcp import FastMCP

from presentation.mcp.tools.plan import register as register_plan
from presentation.mcp.tools.record_rpe import register as register_record_rpe
from presentation.mcp.tools.recovery import register as register_recovery
from presentation.mcp.tools.snapshot import register as register_snapshot
from presentation.mcp.tools.validate_plan import register as register_validate_plan
from presentation.mcp.tools.workouts import register as register_workouts


def register(server: FastMCP) -> None:
    register_snapshot(server)
    register_workouts(server)
    register_recovery(server)
    register_plan(server)
    register_validate_plan(server)
    register_record_rpe(server)


__all__ = ["register"]
