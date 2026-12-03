"""Kinetic-chain Hard Sets analytics and multi-exercise strength trend repository."""

from __future__ import annotations

from datetime import date
from uuid import UUID

from infrastructure.repositories.strength_repository_helpers import connect, row_dict

RUNNER_CHAINS: tuple[tuple[str, str, int], ...] = (
    ("hip_glute", "臀髋稳定", 6),
    ("posterior", "后链腘绳", 6),
    ("quad_knee", "股四头抗冲", 6),
    ("calf_ankle", "小腿跟腱", 6),
    ("core_anti_rot", "核心抗旋", 6),
)


def _fallback_chain(category: str | None) -> str | None:
    if category == "腿":
        return "quad_knee"
    if category == "核心":
        return "core_anti_rot"
    return None


class StrengthKineticAnalyticsRepo:
    """Aggregates 5 runner kinetic chains and per-exercise progression history."""

    async def get_kinetic_summary(
        self, athlete_id: UUID, *, days: int = 28, date_range: tuple[date, date] | None = None,
    ) -> dict[str, object]:
        local_day = "DATE(a.start_time AT TIME ZONE COALESCE(ath.timezone, 'Asia/Shanghai'))"
        params: tuple[UUID, int] | tuple[UUID, date, date]
        if date_range is None:
            time_filter = "AND a.start_time >= now() - make_interval(days => %s) "
            params = (athlete_id, days)
        else:
            time_filter = f"AND {local_day} BETWEEN %s AND %s "
            params = (athlete_id, *date_range)
            days = (date_range[1] - date_range[0]).days + 1
        chain_sql = (
            "SELECT el.runner_chain, el.category, "
            "COUNT(ws.id) FILTER (WHERE COALESCE(ws.rpe, 7.5) >= 6.0) AS hard_sets, "
            "COALESCE(SUM(COALESCE(ws.weight_kg, 0) * ws.reps * "
            "    CASE WHEN ws.is_per_side THEN 2 ELSE 1 END), 0) AS volume_kg "
            "FROM workout_sets ws "
            "JOIN workout_exercises we ON we.id = ws.workout_exercise_id "
            "JOIN exercise_library el ON el.id = we.exercise_id "
            "JOIN activity_summary a "
            "    ON a.activity_id = we.activity_id AND a.athlete_id = we.athlete_id "
            "JOIN athletes ath ON ath.id = we.athlete_id "
            "WHERE ws.athlete_id = %s AND ws.completed = true AND a.deleted_at IS NULL "
            f"{time_filter}"
            "GROUP BY el.runner_chain, el.category"
        )
        trend_sql = (
            "SELECT we.exercise_id, el.name_cn, el.metric_mode, el.runner_chain, "
            f"{local_day} AS day, "
            "MAX(ws.estimated_1rm_kg) AS best_1rm_kg, "
            "MAX(ws.weight_kg) AS max_weight_kg, "
            "MAX(ws.duration_s) AS max_duration_s, "
            "COUNT(ws.id) AS total_sets "
            "FROM workout_sets ws "
            "JOIN workout_exercises we ON we.id = ws.workout_exercise_id "
            "JOIN exercise_library el ON el.id = we.exercise_id "
            "JOIN activity_summary a "
            "    ON a.activity_id = we.activity_id AND a.athlete_id = we.athlete_id "
            "JOIN athletes ath ON ath.id = we.athlete_id "
            "WHERE ws.athlete_id = %s AND ws.completed = true AND a.deleted_at IS NULL "
            f"{time_filter}"
            "GROUP BY we.exercise_id, el.name_cn, el.metric_mode, el.runner_chain, day "
            "ORDER BY day ASC"
        )
        async with connect() as conn:
            chain_rows = [
                row_dict(r)
                for r in await (await conn.execute(chain_sql, params)).fetchall()
            ]
            trend_rows = [
                row_dict(r)
                for r in await (await conn.execute(trend_sql, params)).fetchall()
            ]

        acc_sets: dict[str, int] = {k: 0 for k, _, _ in RUNNER_CHAINS}
        acc_vol: dict[str, float] = {k: 0.0 for k, _, _ in RUNNER_CHAINS}
        for row in chain_rows:
            fallback = _fallback_chain(str(row.get("category") or ""))
            chain_key = str(row.get("runner_chain") or fallback or "")
            if chain_key in acc_sets:
                acc_sets[chain_key] += int(str(row.get("hard_sets") or 0))
                acc_vol[chain_key] += float(str(row.get("volume_kg") or 0))

        target_scale = max(1, round(days / 7))
        chains = [
            {
                "key": key,
                "label": label,
                "hard_sets": acc_sets[key],
                "target_sets": base_target * min(4, target_scale),
                "volume_kg": round(acc_vol[key], 1),
            }
            for key, label, base_target in RUNNER_CHAINS
        ]

        grouped: dict[int, dict[str, object]] = {}
        for tr in trend_rows:
            ex_id = int(str(tr["exercise_id"]))
            entry = grouped.setdefault(
                ex_id,
                {
                    "exercise_id": ex_id,
                    "name_cn": str(tr["name_cn"]),
                    "metric_mode": str(tr.get("metric_mode") or "weight_reps"),
                    "runner_chain": tr.get("runner_chain"),
                    "points": [],
                },
            )
            pts = entry["points"]
            if isinstance(pts, list):
                day_raw = tr["day"]
                day_str = str(day_raw) if isinstance(day_raw, date) else str(day_raw)[:10]
                b1rm = tr.get("best_1rm_kg")
                mw = tr.get("max_weight_kg")
                md = tr.get("max_duration_s")
                pts.append(
                    {
                        "date": day_str,
                        "best_1rm_kg": float(str(b1rm)) if b1rm is not None else None,
                        "max_weight_kg": float(str(mw)) if mw is not None else None,
                        "max_duration_s": int(str(md)) if md is not None else None,
                        "sets": int(str(tr.get("total_sets") or 0)),
                    }
                )

        exercises = sorted(
            grouped.values(),
            key=lambda e: len(e["points"]) if isinstance(e["points"], list) else 0,
            reverse=True,
        )[:8]

        total_sets = sum(acc_sets.values())
        total_vol = round(sum(float(str(r.get("volume_kg") or 0)) for r in chain_rows), 1)
        return {
            "window_days": days,
            "total_hard_sets": total_sets,
            "total_volume_kg": total_vol,
            "chains": chains,
            "exercises": exercises,
        }
