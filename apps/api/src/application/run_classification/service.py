from __future__ import annotations

from statistics import StatisticsError
from typing import cast
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from application.run_classification.load import load_evidence
from application.run_classification.persistence import (
    persist_classifications,
    revoke_missing_classifications,
)
from domain.run_classification.analysis import stream_features
from domain.run_classification.classifier import classify_session
from domain.run_classification.runner_naming import build_run_profile
from domain.run_classification.models import ActivityEvidence
from domain.run_classification.segments import build_segments


def classify_evidence(evidence: ActivityEvidence) -> dict[str, object]:
    build = build_segments(evidence)
    features = stream_features(evidence)
    return classify_session(
        evidence,
        build.segments,
        build.work_groups,
        features,
        exact_source=build.exact_source,
        limitations=build.limitations,
        measurement_sources=build.measurement_sources,
    )


async def classify_activities(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    activity_id: str | None = None,
    *,
    interval_overrides: dict[str, list[dict[str, object]]] | None = None,
) -> list[dict[str, object]]:
    evidence_rows = await load_evidence(
        conn, athlete_id, activity_id, interval_overrides=interval_overrides
    )
    results: list[dict[str, object]] = []
    errors: list[dict[str, str]] = []
    for evidence in evidence_rows:
        try:
            results.append(classify_evidence(evidence))
        except (ValueError, ZeroDivisionError, StatisticsError) as error:
            errors.append({"activity_id": evidence.activity_id, "error": str(error)})
    if errors:
        raise ClassificationBatchError(errors)
    return results


async def recompute_session_classifications(
    conn: AsyncConnection[DictRow], athlete_id: UUID
) -> int:
    """Replace the athlete's classification set after every eligible run succeeds."""
    await conn.execute(
        "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
        (f"{athlete_id}|session_classification",),
    )
    results = await classify_activities(conn, athlete_id)
    activity_ids = [
        str(cast(dict[str, object], item["session_classification"])["activity_id"])
        for item in results
    ]
    await revoke_missing_classifications(conn, athlete_id, activity_ids)
    persisted = await persist_classifications(conn, athlete_id, results)
    await _sync_activity_names_from_classifications(conn, athlete_id, results)
    return persisted


async def _sync_activity_names_from_classifications(
    conn: AsyncConnection[DictRow],
    athlete_id: UUID,
    results: list[dict[str, object]],
) -> None:
    if not results:
        return
    by_id = {
        str(cast(dict[str, object], item["session_classification"])["activity_id"]): item
        for item in results
    }
    async with conn.cursor() as cur:
        await cur.execute(
            """
            SELECT a.activity_id, a.start_time, a.sport, a.name, a.distance_m,
                   a.duration_s, a.avg_speed, a.avg_hr, a.elevation_gain_m,
                   a.is_race, a.raw_data,
                   ath_t.threshold_pace, ath_t.lthr, ath_t.hr_max
            FROM activity_summary AS a
            LEFT JOIN LATERAL (
                SELECT threshold_pace, lthr, hr_max
                FROM athlete_thresholds
                WHERE athlete_id = a.athlete_id
                ORDER BY effective_from DESC
                LIMIT 1
            ) AS ath_t ON TRUE
            WHERE a.athlete_id = %s AND a.activity_id = ANY(%s)
            """,
            (athlete_id, list(by_id.keys())),
        )
        rows = await cur.fetchall()
        for row in rows:
            aid = str(row["activity_id"])
            tp = row.get("threshold_pace")
            lthr = row.get("lthr")
            hr_max = row.get("hr_max")
            profile = build_run_profile(
                dict(row),
                classification_raw=by_id.get(aid),
                threshold_pace=float(tp) if isinstance(tp, int | float) else None,
                lthr=float(lthr) if isinstance(lthr, int | float) else None,
                hr_max=float(hr_max) if isinstance(hr_max, int | float) else None,
            )
            title = str(profile["display_title"])
            if title and title != row.get("name"):
                await cur.execute(
                    "UPDATE activity_summary SET name = %s WHERE athlete_id = %s AND activity_id = %s",
                    (title, athlete_id, aid),
                )


class ClassificationBatchError(RuntimeError):
    def __init__(self, errors: list[dict[str, str]]) -> None:
        self.errors = errors
        super().__init__(f"{len(errors)} activities failed classification")
