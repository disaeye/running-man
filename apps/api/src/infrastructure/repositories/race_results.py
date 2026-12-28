from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from typing import cast
from uuid import UUID

from infrastructure.db.pool import ConnectionContext, get_pool


def _connect() -> ConnectionContext:
    return get_pool().connection()


def _row(row: object) -> dict[str, object]:
    return dict(cast(Mapping[str, object], row))


_SELECT_FIELDS = """
id, athlete_id, event_name, distance_category, time_s, race_date,
a1_certified, activity_id, marathon_event_key, marathon_edition_id,
bib_number, gun_time_s, notes, created_at
"""


@dataclass(frozen=True)
class RaceResultPassportMeta:
    marathon_event_key: str | None = None
    marathon_edition_id: UUID | None = None
    bib_number: str | None = None
    gun_time_s: int | None = None
    notes: str | None = None


class RaceResultRepo:
    async def list_for_athlete(self, athlete_id: UUID) -> list[dict[str, object]]:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                f"""
                SELECT {_SELECT_FIELDS}
                FROM race_results
                WHERE athlete_id = %s
                ORDER BY race_date DESC, created_at DESC
                """,
                (athlete_id,),
            )
            return [_row(row) for row in await cur.fetchall()]

    async def latest_for_athlete(self, athlete_id: UUID) -> dict[str, object] | None:
        """最近一场比赛；没有成绩时返回 None，由调用方显示「未录入」。"""
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                f"""
                SELECT {_SELECT_FIELDS}
                FROM race_results
                WHERE athlete_id = %s
                ORDER BY race_date DESC, created_at DESC
                LIMIT 1
                """,
                (athlete_id,),
            )
            row = await cur.fetchone()
            return _row(row) if row else None

    async def create(
        self,
        athlete_id: UUID,
        event_name: str,
        distance_category: str,
        time_s: int,
        race_date: date,
        a1_certified: bool,
        activity_id: str | None,
        passport: RaceResultPassportMeta | None = None,
    ) -> dict[str, object]:
        meta = passport or RaceResultPassportMeta()
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                f"""
                INSERT INTO race_results
                (athlete_id, event_name, distance_category, time_s, race_date, a1_certified,
                 activity_id, marathon_event_key, marathon_edition_id,
                 bib_number, gun_time_s, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING {_SELECT_FIELDS}
                """,
                (
                    athlete_id,
                    event_name,
                    distance_category,
                    time_s,
                    race_date,
                    a1_certified,
                    activity_id,
                    meta.marathon_event_key,
                    meta.marathon_edition_id,
                    meta.bib_number,
                    meta.gun_time_s,
                    meta.notes,
                ),
            )
            row = await cur.fetchone()
        assert row is not None
        return _row(row)

    async def delete(self, athlete_id: UUID, result_id: UUID) -> bool:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "DELETE FROM race_results WHERE id = %s AND athlete_id = %s",
                (result_id, athlete_id),
            )
            return cur.rowcount > 0
