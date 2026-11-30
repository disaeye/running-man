"""Repository operations for exercises-dataset batch upsert, status, and media clear."""

from __future__ import annotations

from application.strength.dataset_importer import NormalizedExerciseRow
from application.strength.dataset_media import media_cache_stats
from infrastructure.repositories.strength_repository_helpers import connect, row_dict


class StrengthDatasetRepo:
    """Persists imported exercises-dataset items without breaking workout_exercises FKs."""

    async def upsert_exercises(self, rows: list[NormalizedExerciseRow]) -> int:
        if not rows:
            return 0
        deduped: list[NormalizedExerciseRow] = []
        seen_names: set[str] = set()
        for row in rows:
            key = row.name_en.lower()
            if key in seen_names:
                continue
            seen_names.add(key)
            deduped.append(row)

        sql = (
            "INSERT INTO exercise_library ("
            "external_id, name_cn, name_en, category, body_part, target_muscle, "
            "primary_muscles, secondary_muscles, equipment, movement_pattern, "
            "instructions, instruction_steps, runner_tier, runner_chain, "
            "metric_mode, is_unilateral, thumb_path, gif_path, media_attribution, dataset_source"
            ") VALUES ("
            "%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s"
            ") ON CONFLICT (name_en) DO UPDATE SET "
            "external_id = COALESCE(exercise_library.external_id, EXCLUDED.external_id), "
            "name_cn = CASE WHEN exercise_library.dataset_source IN ('builtin', 'builtin_runner') "
            "    THEN exercise_library.name_cn ELSE EXCLUDED.name_cn END, "
            "body_part = COALESCE(EXCLUDED.body_part, exercise_library.body_part), "
            "target_muscle = COALESCE(EXCLUDED.target_muscle, exercise_library.target_muscle), "
            "instruction_steps = "
            "COALESCE(EXCLUDED.instruction_steps, exercise_library.instruction_steps), "
            "instructions = CASE "
            "WHEN exercise_library.dataset_source IN ('builtin', 'builtin_runner') "
            "    THEN COALESCE(exercise_library.instructions, EXCLUDED.instructions) "
            "    ELSE COALESCE(EXCLUDED.instructions, exercise_library.instructions) END, "
            "runner_tier = CASE "
            "WHEN exercise_library.dataset_source IN ('builtin', 'builtin_runner') "
            "    THEN exercise_library.runner_tier ELSE EXCLUDED.runner_tier END, "
            "runner_chain = COALESCE(exercise_library.runner_chain, EXCLUDED.runner_chain), "
            "metric_mode = CASE "
            "WHEN exercise_library.dataset_source IN ('builtin', 'builtin_runner') "
            "    THEN exercise_library.metric_mode ELSE EXCLUDED.metric_mode END, "
            "is_unilateral = CASE "
            "WHEN exercise_library.dataset_source IN ('builtin', 'builtin_runner') "
            "    THEN exercise_library.is_unilateral ELSE EXCLUDED.is_unilateral END, "
            "thumb_path = COALESCE(EXCLUDED.thumb_path, exercise_library.thumb_path), "
            "gif_path = COALESCE(EXCLUDED.gif_path, exercise_library.gif_path), "
            "media_attribution = "
            "COALESCE(EXCLUDED.media_attribution, exercise_library.media_attribution)"
        )
        params = [
            (
                r.external_id,
                r.name_cn,
                r.name_en,
                r.category,
                r.body_part,
                r.target_muscle,
                r.primary_muscles,
                r.secondary_muscles,
                r.equipment,
                r.movement_pattern,
                r.instructions,
                r.instruction_steps,
                r.runner_tier,
                r.runner_chain,
                r.metric_mode,
                r.is_unilateral,
                r.thumb_path,
                r.gif_path,
                r.media_attribution,
                r.dataset_source,
            )
            for r in deduped
        ]
        async with connect() as conn:
            async with conn.transaction():
                async with conn.cursor() as cur:
                    await cur.executemany(sql, params)
        return len(deduped)

    async def get_status(self) -> dict[str, int]:
        sql = (
            "SELECT "
            "COUNT(*) AS total_exercises, "
            "COUNT(*) FILTER (WHERE runner_tier IN ('runner_core', 'runner_support')) "
            "AS runner_exercises, "
            "COUNT(*) FILTER (WHERE dataset_source = 'exercises_dataset') AS dataset_exercises, "
            "COUNT(*) FILTER (WHERE gif_path IS NOT NULL OR thumb_path IS NOT NULL) "
            "AS with_media_count "
            "FROM exercise_library"
        )
        async with connect() as conn:
            raw = await (await conn.execute(sql)).fetchone()
            row = row_dict(raw) if raw is not None else {}
        cache = media_cache_stats()
        return {
            "total_exercises": int(str(row.get("total_exercises") or 0)),
            "runner_exercises": int(str(row.get("runner_exercises") or 0)),
            "dataset_exercises": int(str(row.get("dataset_exercises") or 0)),
            "with_media_count": int(str(row.get("with_media_count") or 0)),
            "cached_media_files": cache.files_count,
            "cached_media_bytes": cache.total_bytes,
        }

    async def clear_media_paths(self) -> int:
        sql = (
            "UPDATE exercise_library SET thumb_path = NULL, gif_path = NULL "
            "WHERE thumb_path IS NOT NULL OR gif_path IS NOT NULL"
        )
        async with connect() as conn:
            async with conn.transaction():
                cur = await conn.execute(sql)
                return cur.rowcount or 0
