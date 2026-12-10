"""MCP tool ``query_sleep_recovery``: wellness readings, 7-day baseline, and deltas."""

from __future__ import annotations

from datetime import date, timedelta

from mcp.server.fastmcp import FastMCP

from infrastructure.repositories.wellness import WellnessRepo
from presentation.mcp.support import (
    ToolContext,
    json_scalar,
    require_principal,
    require_window,
    to_tool_error,
)

BASELINE_METRICS = ("hrv", "resting_hr", "sleep_secs", "sleep_score", "soreness", "readiness")


def _normalized_row(row: dict[str, object]) -> dict[str, object]:
    keys = (
        "day", "sleep_secs", "sleep_score", "resting_hr",
        "hrv", "weight", "soreness",
    )
    out = {key: json_scalar(row.get(key)) for key in keys}
    readiness = row.get("readiness") if "readiness" in row else row.get("source_readiness")
    out["readiness"] = json_scalar(readiness)
    return out


def _trailing_mean(
    all_rows: list[tuple[date, dict[str, object]]], target_day: date, metric: str,
) -> float | None:
    window_start = target_day - timedelta(days=6)
    vals: list[float] = []
    for r_day, norm in all_rows:
        if not (window_start <= r_day <= target_day):
            continue
        raw = norm.get(metric)
        if isinstance(raw, int | float) and not isinstance(raw, bool):
            vals.append(float(raw))
    if not vals:
        return None
    return round(sum(vals) / len(vals), 2)


def _baseline_for_day(
    all_rows: list[tuple[date, dict[str, object]]], target_day: date,
) -> dict[str, float | None]:
    return {metric: _trailing_mean(all_rows, target_day, metric) for metric in BASELINE_METRICS}


def _deltas_for_row(
    normalized: dict[str, object], baseline: dict[str, float | None],
) -> dict[str, float | None]:
    deltas: dict[str, float | None] = {}
    for metric in ("hrv", "resting_hr", "sleep_secs", "readiness"):
        val = normalized.get(metric)
        base = baseline.get(metric)
        if isinstance(val, int | float) and not isinstance(val, bool) and base is not None:
            deltas[metric] = round(float(val) - base, 2)
        else:
            deltas[metric] = None
    return deltas


def register(server: FastMCP) -> None:
    @server.tool(
        description=(
            "Sleep, HRV, resting heart rate, soreness and 7-day rolling baseline "
            "per day; missing values stay null"
        )
    )
    async def query_sleep_recovery(
        start: date, end: date, ctx: ToolContext | None = None,
    ) -> dict[str, object]:
        principal = require_principal(ctx)
        require_window(start, end)
        lookback_start = start - timedelta(days=6)
        try:
            all_rows = await WellnessRepo().list_range(principal.athlete.id, lookback_start, end)
        except Exception as error:
            raise to_tool_error(error) from error
        prepared: list[tuple[date, dict[str, object]]] = []
        for row in all_rows:
            raw_day = row.get("day")
            if isinstance(raw_day, date):
                prepared.append((raw_day, _normalized_row(row)))

        baseline_end = _baseline_for_day(prepared, end)
        days: list[dict[str, object]] = []
        for r_day, norm in prepared:
            if not (start <= r_day <= end):
                continue
            day_base = _baseline_for_day(prepared, r_day)
            days.append({**norm, "delta_vs_7d": _deltas_for_row(norm, day_base)})
        return {
            "days": days,
            "baseline_7d": baseline_end,
            "missing_when_null": ["hrv", "resting_hr", "sleep_secs"],
        }
