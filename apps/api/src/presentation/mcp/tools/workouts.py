"""MCP tool ``query_workouts``: completed activities, classifications, laps, source_refs."""

from __future__ import annotations

import asyncio
from datetime import date
from uuid import UUID

from mcp.server.fastmcp import FastMCP
from mcp.server.fastmcp.exceptions import ToolError

from infrastructure.repositories.activity import ActivityRepo
from presentation.api.session_domain_queries import classifications_for_range
from presentation.mcp.support import (
    ToolContext,
    envelope,
    json_scalar,
    require_principal,
    require_window,
    to_tool_error,
)

MAX_ACTIVITIES = 50
MAX_LAPS = 50
MAX_LAP_ACTIVITIES = 3


def _summary(
    row: dict[str, object],
    classification: dict[str, object] | None,
    laps: list[dict[str, object]] | None,
) -> dict[str, object]:
    keys = (
        "activity_id", "start_time", "sport", "name", "distance_m", "duration_s",
        "avg_hr", "max_hr", "tss", "avg_speed", "elevation_gain_m", "rpe", "source",
    )
    out: dict[str, object] = {key: json_scalar(row.get(key)) for key in keys}
    out["classification"] = (
        {k: json_scalar(v) for k, v in classification.items()} if classification else None
    )
    out["source_refs"] = [
        {
            "kind": "activity",
            "activity_id": str(row.get("activity_id") or ""),
            "source": row.get("source"),
        }
    ]
    if laps is not None:
        out["laps"] = [
            {k: json_scalar(v) for k, v in lap.items()} for lap in laps[:MAX_LAPS]
        ]
    return out


async def _load_laps(
    repo: ActivityRepo, athlete_id: UUID, items: list[dict[str, object]], include_laps: bool,
) -> dict[str, list[dict[str, object]]]:
    if not include_laps or not items:
        return {}
    targets = [str(row["activity_id"]) for row in items if row.get("activity_id") is not None]
    results = await asyncio.gather(*(repo.get_laps(athlete_id, aid) for aid in targets))
    return dict(zip(targets, results, strict=True))


def register(server: FastMCP) -> None:
    @server.tool(
        description=(
            "Activities in a date range (at most 90 days, 50 newest first) "
            "or a single activity by id with laps and classification"
        )
    )
    async def query_workouts(
        start: date, end: date, activity_id: str | None = None, ctx: ToolContext | None = None,
    ) -> dict[str, object]:
        principal = require_principal(ctx)
        require_window(start, end)
        repo = ActivityRepo()
        try:
            if activity_id:
                one = await repo.get_by_id(principal.athlete.id, activity_id)
                if one is None:
                    raise ToolError(envelope("MISSING", "activity not found"))
                rows = [one]
            else:
                rows = await repo.list_by_range(principal.athlete.id, start, end)
            classes = await classifications_for_range(principal.athlete.id, start, end)
            limited = rows[:MAX_ACTIVITIES]
            include_laps = bool(activity_id) or len(limited) <= MAX_LAP_ACTIVITIES
            laps_by_id = await _load_laps(repo, principal.athlete.id, limited, include_laps)
        except Exception as error:
            raise to_tool_error(error) from error
        class_map = {str(c["activity_id"]): c for c in classes if c.get("activity_id")}
        activities = [
            _summary(
                row,
                class_map.get(str(row.get("activity_id"))),
                laps_by_id.get(str(row.get("activity_id"))),
            )
            for row in limited
        ]
        return {"activities": activities, "truncated": len(rows) > MAX_ACTIVITIES}
