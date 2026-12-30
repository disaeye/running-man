"""PostgreSQL repository for marathon catalog, periodic sync audit, and passport reads."""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from datetime import date, datetime
from typing import cast
from uuid import UUID

from infrastructure.db.pool import ConnectionContext, get_pool


def _connect() -> ConnectionContext:
    return cast(ConnectionContext, get_pool().connection())


def _row(row: object) -> dict[str, object]:
    return dict(cast(Mapping[str, object], row))


class MarathonCatalogRepo:
    async def has_missing_course_metadata(self) -> bool:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT EXISTS("
                "SELECT 1 FROM marathon_events WHERE course_profile IS NULL LIMIT 1"
                ") AS missing"
            )
            row = await cur.fetchone()
            return bool(_row(row)["missing"]) if row else False

    async def upsert_editions(
        self,
        event_key: str,
        editions: Sequence[Mapping[str, object]],
        source: str,
    ) -> tuple[int, int]:
        editions_count = 0
        async with _connect() as conn, conn.cursor() as cur:
            for ed in editions:
                _ = await cur.execute(
                    """
                    INSERT INTO marathon_editions (
                        event_key, year, race_date, date_status, distances,
                        registration_url, source, synced_at, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, now(), now())
                    ON CONFLICT (event_key, year) DO UPDATE SET
                        race_date = COALESCE(EXCLUDED.race_date, marathon_editions.race_date),
                        date_status = EXCLUDED.date_status,
                        distances = EXCLUDED.distances,
                        registration_url = COALESCE(
                            EXCLUDED.registration_url, marathon_editions.registration_url
                        ),
                        source = EXCLUDED.source,
                        synced_at = now(),
                        updated_at = now()
                    """,
                    (
                        event_key,
                        ed["year"],
                        ed.get("race_date"),
                        ed.get("date_status", "tentative"),
                        json.dumps(ed.get("distances", ["marathon"]), ensure_ascii=False),
                        ed.get("registration_url"),
                        source,
                    ),
                )
                editions_count += 1
        return 1, editions_count

    async def count_events(self) -> int:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute("SELECT COUNT(*) AS cnt FROM marathon_events")
            row = await cur.fetchone()
            return int(str(_row(row)["cnt"])) if row else 0

    async def upsert_catalog(
        self,
        events: Sequence[Mapping[str, object]],
        source: str,
    ) -> tuple[int, int]:
        """Idempotently upsert marathon events & editions and record a sync run."""
        events_count = 0
        editions_count = 0
        async with _connect() as conn, conn.cursor() as cur:
            for ev in events:
                _ = await cur.execute(
                    """
                    INSERT INTO marathon_events (
                        event_key, name_zh, name_en, country_code, country_zh,
                        province_zh, city_zh, lat, lng, certifications, series,
                        distances, typical_month, official_url,
                        elevation_m, elevation_gain_m, course_profile, course_summary, cutoff_hours,
                        source, synced_at, updated_at
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s,
                        %s::jsonb, %s::jsonb, %s::jsonb, %s, %s, %s, %s, %s, %s,
                        %s, %s, now(), now()
                    )
                    ON CONFLICT (event_key) DO UPDATE SET
                        name_zh = EXCLUDED.name_zh,
                        name_en = EXCLUDED.name_en,
                        country_code = EXCLUDED.country_code,
                        country_zh = EXCLUDED.country_zh,
                        province_zh = EXCLUDED.province_zh,
                        city_zh = EXCLUDED.city_zh,
                        lat = EXCLUDED.lat,
                        lng = EXCLUDED.lng,
                        certifications = EXCLUDED.certifications,
                        series = EXCLUDED.series,
                        distances = EXCLUDED.distances,
                        typical_month = EXCLUDED.typical_month,
                        official_url = EXCLUDED.official_url,
                        elevation_m = COALESCE(EXCLUDED.elevation_m, marathon_events.elevation_m),
                        elevation_gain_m = COALESCE(
                            EXCLUDED.elevation_gain_m, marathon_events.elevation_gain_m
                        ),
                        course_profile = COALESCE(
                            EXCLUDED.course_profile, marathon_events.course_profile
                        ),
                        course_summary = COALESCE(
                            EXCLUDED.course_summary, marathon_events.course_summary
                        ),
                        cutoff_hours = COALESCE(
                            EXCLUDED.cutoff_hours, marathon_events.cutoff_hours
                        ),
                        source = EXCLUDED.source,
                        synced_at = now(),
                        updated_at = now()
                    """,
                    (
                        ev["event_key"],
                        ev["name_zh"],
                        ev.get("name_en"),
                        ev["country_code"],
                        ev["country_zh"],
                        ev.get("province_zh"),
                        ev["city_zh"],
                        ev.get("lat"),
                        ev.get("lng"),
                        json.dumps(ev.get("certifications", []), ensure_ascii=False),
                        json.dumps(ev.get("series", []), ensure_ascii=False),
                        json.dumps(ev.get("distances", ["marathon"]), ensure_ascii=False),
                        ev.get("typical_month"),
                        ev.get("official_url"),
                        ev.get("elevation_m"),
                        ev.get("elevation_gain_m"),
                        ev.get("course_profile"),
                        ev.get("course_summary"),
                        ev.get("cutoff_hours"),
                        source,
                    ),
                )
                events_count += 1
                editions_raw = ev.get("editions")
                if isinstance(editions_raw, list):
                    for ed in editions_raw:
                        if not isinstance(ed, Mapping):
                            continue
                        _ = await cur.execute(
                            """
                            INSERT INTO marathon_editions (
                                event_key, year, race_date, date_status, distances,
                                registration_url, source, synced_at, updated_at
                            )
                            VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, now(), now())
                            ON CONFLICT (event_key, year) DO UPDATE SET
                                race_date = EXCLUDED.race_date,
                                date_status = EXCLUDED.date_status,
                                distances = EXCLUDED.distances,
                                registration_url = EXCLUDED.registration_url,
                                source = EXCLUDED.source,
                                synced_at = now(),
                                updated_at = now()
                            """,
                            (
                                ev["event_key"],
                                ed["year"],
                                ed.get("race_date"),
                                ed.get("date_status", "tentative"),
                                json.dumps(
                                    ed.get("distances", ev.get("distances", ["marathon"])),
                                    ensure_ascii=False,
                                ),
                                ed.get("registration_url"),
                                source,
                            ),
                        )
                        editions_count += 1
            _ = await cur.execute(
                """
                INSERT INTO marathon_catalog_sync_runs
                    (source, status, events_upserted, editions_upserted, finished_at)
                VALUES (%s, 'succeeded', %s, %s, now())
                """,
                (source, events_count, editions_count),
            )
        return events_count, editions_count

    async def record_sync_failure(self, source: str, error_message: str) -> None:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                """
                INSERT INTO marathon_catalog_sync_runs
                    (source, status, events_upserted, editions_upserted, error_message, finished_at)
                VALUES (%s, 'failed', 0, 0, %s, now())
                """,
                (source, error_message[:500]),
            )

    async def list_events(
        self,
        *,
        q: str | None = None,
        country_code: str | None = None,
        series: str | None = None,
        certification: str | None = None,
        distance: str | None = None,
        upcoming_only: bool = False,
        today: date | None = None,
    ) -> list[dict[str, object]]:
        clauses: list[str] = []
        params: list[object] = []
        if q and q.strip():
            like = f"%{q.strip()}%"
            clauses.append(
                "(e.name_zh ILIKE %s OR COALESCE(e.name_en, '') ILIKE %s "
                "OR e.city_zh ILIKE %s OR COALESCE(e.province_zh, '') ILIKE %s "
                "OR e.country_zh ILIKE %s)"
            )
            params.extend([like, like, like, like, like])
        if country_code:
            clauses.append("e.country_code = %s")
            params.append(country_code.upper())
        if series:
            clauses.append("e.series @> %s::jsonb")
            params.append(json.dumps([series]))
        if certification:
            clauses.append("e.certifications @> %s::jsonb")
            params.append(json.dumps([certification]))
        if distance:
            clauses.append("e.distances @> %s::jsonb")
            params.append(json.dumps([distance]))

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                f"""
                SELECT e.event_key, e.name_zh, e.name_en, e.country_code, e.country_zh,
                       e.province_zh, e.city_zh, e.lat, e.lng, e.certifications, e.series,
                       e.distances, e.typical_month, e.official_url,
                       e.elevation_m, e.elevation_gain_m, e.course_profile,
                       e.course_summary, e.cutoff_hours,
                       e.source, e.synced_at
                FROM marathon_events AS e
                {where_sql}
                ORDER BY
                    (CASE WHEN e.series @> '["WMM"]'::jsonb THEN 0
                          WHEN e.series @> '["CMM"]'::jsonb THEN 1
                          WHEN e.certifications @> '["WA_PLATINUM"]'::jsonb THEN 2
                          WHEN e.certifications @> '["WA_GOLD"]'::jsonb THEN 3
                          ELSE 4 END),
                    e.typical_month NULLS LAST,
                    e.name_zh ASC
                """,
                tuple(params),
            )
            event_rows = [_row(r) for r in await cur.fetchall()]
            if not event_rows:
                return []

            keys = [str(r["event_key"]) for r in event_rows]
            _ = await cur.execute(
                """
                SELECT edition_id::text AS edition_id, event_key, year, race_date,
                       date_status, distances, registration_url, source, synced_at
                FROM marathon_editions
                WHERE event_key = ANY(%s)
                ORDER BY year DESC, race_date DESC NULLS LAST
                """,
                (keys,),
            )
            editions_by_key: dict[str, list[dict[str, object]]] = {k: [] for k in keys}
            for ed in await cur.fetchall():
                d = _row(ed)
                editions_by_key[str(d["event_key"])].append(d)

        cutoff = today or date.today()
        result: list[dict[str, object]] = []
        for ev in event_rows:
            eds = editions_by_key.get(str(ev["event_key"]), [])
            upcoming = [
                ed for ed in eds
                if isinstance(ed.get("race_date"), date)
                and cast(date, ed["race_date"]) >= cutoff
                and ed.get("date_status") != "cancelled"
            ]
            upcoming.sort(key=lambda ed: cast(date, ed["race_date"]))
            if upcoming_only and not upcoming:
                continue
            ev["editions"] = eds
            ev["next_edition"] = upcoming[0] if upcoming else (eds[0] if eds else None)
            result.append(ev)
        return result

    async def get_event(self, event_key: str) -> dict[str, object] | None:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT event_key, name_zh, name_en, country_code, country_zh,
                       province_zh, city_zh, lat, lng, certifications, series,
                       distances, typical_month, official_url, source, synced_at
                FROM marathon_events
                WHERE event_key = %s
                """,
                (event_key,),
            )
            row = await cur.fetchone()
            return _row(row) if row else None

    async def get_sync_status(self) -> dict[str, object]:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute("SELECT COUNT(*) AS cnt FROM marathon_events")
            ev_row = await cur.fetchone()
            _ = await cur.execute("SELECT COUNT(*) AS cnt FROM marathon_editions")
            ed_row = await cur.fetchone()
            _ = await cur.execute(
                """
                SELECT run_id::text AS run_id, source, status, events_upserted,
                       editions_upserted, error_message, started_at, finished_at
                FROM marathon_catalog_sync_runs
                ORDER BY started_at DESC
                LIMIT 1
                """
            )
            last_run = await cur.fetchone()
        return {
            "total_events": int(str(_row(ev_row)["cnt"])) if ev_row else 0,
            "total_editions": int(str(_row(ed_row)["cnt"])) if ed_row else 0,
            "last_run": _row(last_run) if last_run else None,
        }

    async def last_succeeded_at(self) -> datetime | None:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT finished_at FROM marathon_catalog_sync_runs
                WHERE status = 'succeeded'
                ORDER BY finished_at DESC NULLS LAST
                LIMIT 1
                """
            )
            row = await cur.fetchone()
            if not row:
                return None
            val = _row(row).get("finished_at")
            return val if isinstance(val, datetime) else None

    async def list_passport_rows(self, athlete_id: UUID) -> list[dict[str, object]]:
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                """
                SELECT r.id::text AS id, r.athlete_id::text AS athlete_id,
                       r.event_name, r.distance_category, r.time_s, r.race_date,
                       r.a1_certified, r.activity_id, r.marathon_event_key,
                       r.marathon_edition_id::text AS marathon_edition_id,
                       r.bib_number, r.gun_time_s, r.notes, r.created_at,
                       e.country_code, e.country_zh, e.province_zh, e.city_zh,
                       e.lat, e.lng, e.certifications, e.series
                FROM race_results AS r
                LEFT JOIN marathon_events AS e
                       ON e.event_key = r.marathon_event_key
                WHERE r.athlete_id = %s
                ORDER BY r.race_date DESC, r.created_at DESC
                """,
                (athlete_id,),
            )
            return [_row(row) for row in await cur.fetchall()]
