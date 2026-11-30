"""Fast paginated exercise catalog and preset template queries (hot/cold split)."""

from __future__ import annotations

from domain.strength import RUNNER_PRESET_TEMPLATES
from infrastructure.repositories.strength_repository_helpers import connect, row_dict

_ESCAPE_LIKE = str.maketrans({"\\": "\\\\", "%": "\\%", "_": "\\_"})
_DEDUP_CTE = (
    "WITH deduped AS ("
    "SELECT DISTINCT ON (regexp_replace(lower(name_en), '[^a-z0-9]+', '', 'g')) "
    "id, name_cn, name_en, category, primary_muscles, equipment, "
    "target_muscle, runner_tier, runner_chain, metric_mode, is_unilateral, "
    "gif_path, thumb_path, external_id "
    "FROM exercise_library "
    "ORDER BY regexp_replace(lower(name_en), '[^a-z0-9]+', '', 'g'), "
    "(gif_path IS NOT NULL OR thumb_path IS NOT NULL) DESC, "
    "(external_id IS NULL) DESC, id ASC"
    ")"
)


class ExerciseCatalogRepo:
    """Queries exercise_library with hot card columns vs full detail."""

    async def search_catalog(
        self,
        *,
        q: str | None = None,
        scope: str = "runner",
        category: str | None = None,
        equipment: str | None = None,
        chain: str | None = None,
        limit: int = 40,
        offset: int = 0,
    ) -> tuple[list[dict[str, object]], int, int, int]:
        where_parts: list[str] = []
        params: list[object] = []

        if scope == "runner":
            where_parts.append("runner_tier IN ('runner_core', 'runner_support')")
        if category:
            where_parts.append("category = %s")
            params.append(category)
        if equipment:
            where_parts.append("equipment = %s")
            params.append(equipment)
        if chain:
            where_parts.append("runner_chain = %s")
            params.append(chain)

        cleaned_q = (q or "").strip()
        if cleaned_q:
            like = f"%{cleaned_q.translate(_ESCAPE_LIKE)}%"
            where_parts.append(
                "(name_cn ILIKE %s ESCAPE '\\' OR name_en ILIKE %s ESCAPE '\\' "
                "OR COALESCE(target_muscle, '') ILIKE %s ESCAPE '\\')"
            )
            params.extend([like, like, like])

        where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""
        order_sql = (
            "ORDER BY CASE runner_tier WHEN 'runner_core' THEN 0 "
            "WHEN 'runner_support' THEN 1 ELSE 2 END, "
            "id ASC"
        )
        items_sql = (
            f"{_DEDUP_CTE} "
            "SELECT id, name_cn, name_en, category, primary_muscles, equipment, "
            "target_muscle, runner_tier, runner_chain, metric_mode, is_unilateral, "
            "(gif_path IS NOT NULL OR thumb_path IS NOT NULL) AS has_media "
            f"FROM deduped {where_sql} {order_sql} LIMIT %s OFFSET %s"
        )
        counts_sql = (
            f"{_DEDUP_CTE} "
            "SELECT "
            "COUNT(*) FILTER (WHERE runner_tier IN ('runner_core', 'runner_support')) "
            "AS runner_count, "
            "COUNT(*) AS all_count "
            "FROM deduped"
        )
        matching_sql = f"{_DEDUP_CTE} SELECT COUNT(*) AS total_matching FROM deduped {where_sql}"

        async with connect() as conn:
            cur = await conn.execute(items_sql, (*params, limit, offset))
            rows = [row_dict(r) for r in await cur.fetchall()]
            match_cur = await conn.execute(matching_sql, tuple(params))
            match_row = await match_cur.fetchone()
            total_matching = (
                int(str(row_dict(match_row).get("total_matching") or 0)) if match_row else 0
            )
            cnt_cur = await conn.execute(counts_sql)
            cnt_raw = await cnt_cur.fetchone()
            cnt_row = row_dict(cnt_raw) if cnt_raw is not None else {}
            runner_count = int(str(cnt_row.get("runner_count") or 0))
            all_count = int(str(cnt_row.get("all_count") or 0))
        return rows, total_matching, runner_count, all_count

    async def get_exercise_detail(self, exercise_id: int) -> dict[str, object] | None:
        sql = (
            "SELECT id, external_id, name_cn, name_en, category, body_part, target_muscle, "
            "primary_muscles, secondary_muscles, equipment, movement_pattern, "
            "instructions, instruction_steps, common_mistakes, difficulty, "
            "runner_tier, runner_chain, metric_mode, is_unilateral, "
            "thumb_path, gif_path, media_attribution "
            "FROM exercise_library WHERE id = %s"
        )
        async with connect() as conn:
            cur = await conn.execute(sql, (exercise_id,))
            row = await cur.fetchone()
            return row_dict(row) if row is not None else None

    async def list_resolved_templates(self) -> list[dict[str, object]]:
        names = sorted({ex.name_en for tpl in RUNNER_PRESET_TEMPLATES for ex in tpl.exercises})
        sql = (
            "SELECT id, name_en, name_cn, category, equipment, runner_tier, "
            "runner_chain, metric_mode, is_unilateral "
            "FROM exercise_library WHERE name_en = ANY(%s)"
        )
        async with connect() as conn:
            cur = await conn.execute(sql, (names,))
            by_name = {str(d["name_en"]): d for d in (row_dict(r) for r in await cur.fetchall())}

        templates: list[dict[str, object]] = []
        for tpl in RUNNER_PRESET_TEMPLATES:
            exercises: list[dict[str, object]] = []
            for spec in tpl.exercises:
                matched = by_name.get(spec.name_en)
                if matched is None:
                    continue
                exercises.append(
                    {
                        "exercise_id": int(str(matched["id"])),
                        "name_cn": str(matched["name_cn"]),
                        "name_en": str(matched["name_en"]),
                        "equipment": matched.get("equipment"),
                        "runner_chain": matched.get("runner_chain"),
                        "metric_mode": str(matched.get("metric_mode") or "weight_reps"),
                        "is_unilateral": bool(matched.get("is_unilateral", False)),
                        "default_sets": spec.default_sets,
                        "default_reps": spec.default_reps,
                        "default_duration_s": spec.default_duration_s,
                        "default_weight_kg": spec.default_weight_kg,
                        "default_rpe": spec.default_rpe,
                        "is_per_side": spec.is_per_side,
                    }
                )
            templates.append(
                {
                    "template_key": tpl.template_key,
                    "title": tpl.title,
                    "subtitle": tpl.subtitle,
                    "focus_chains": list(tpl.focus_chains),
                    "estimated_minutes": tpl.estimated_minutes,
                    "exercises": exercises,
                }
            )
        return templates
