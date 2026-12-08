"""Read-only query-plan probe against a rolled-back isolated athlete."""

import json
from datetime import UTC, datetime
from statistics import median
from time import perf_counter
from uuid import uuid4

import pytest

from application.data_health import compute_data_health
from application.data_health_sql import _ACTIVITY_HEALTH_QUERY, _GAPS_QUERY
from infrastructure.db.pool import get_pool

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_health_sql_plan_and_equivalent_report() -> None:
    athlete = uuid4()
    async with get_pool().connection() as conn, conn.transaction(force_rollback=True):
        await conn.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) VALUES (%s, %s, 'hash', 'UTC')",
            (athlete, f"health-bench-{athlete}@example.test"),
        )
        await conn.execute(
            """
            INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport,
                duration_s, distance_m, avg_hr)
            SELECT %s, %s || i::text, %s::timestamptz + i * interval '1 day',
                'run', 3600, 10000, CASE WHEN i %% 3 = 0 THEN NULL ELSE 150 END
            FROM generate_series(0, 199) i
            """,
            (athlete, f"health-bench-{athlete}-", datetime(2026, 1, 1, tzinfo=UTC)),
        )
        for name, query, params in (
            ("activity_health", _ACTIVITY_HEALTH_QUERY, (athlete,)),
            ("gaps_90d", _GAPS_QUERY, ("UTC", athlete, athlete)),
        ):
            cur = await conn.execute("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + query, params)
            plan = (await cur.fetchone())["QUERY PLAN"][0]
            print(json.dumps({"name": name, "plan": plan}, default=str))
        candidate = _GAPS_QUERY.replace(
            "WHERE a.athlete_id = %s\n      AND (a.start_time AT TIME ZONE",
            "WHERE a.athlete_id = %s\n"
            "      AND a.start_time >= (((SELECT today FROM local_today) - 90)::timestamp "
            "AT TIME ZONE 'UTC')\n"
            "      AND a.start_time < (((SELECT today FROM local_today) + 2)::timestamp "
            "AT TIME ZONE 'UTC')\n"
            "      AND (a.start_time AT TIME ZONE",
        )
        assert candidate != _GAPS_QUERY
        await conn.execute(
            "INSERT INTO activity_summary (athlete_id, activity_id, start_time, sport) "
            "SELECT %s, %s || i::text, now() - i * interval '1 day', 'run' "
            "FROM generate_series(0, 100) i",
            (athlete, f"health-recent-{athlete}-"),
        )
        timings: dict[str, list[float]] = {"current": [], "utc_bound": []}
        for zone in ("UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"):
            await conn.execute("UPDATE athletes SET timezone = %s WHERE id = %s", (zone, athlete))
            result = []
            for label, query in (("current", _GAPS_QUERY), ("utc_bound", candidate)):
                cur = await conn.execute(
                    "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + query, (zone, athlete, athlete)
                )
                plan = (await cur.fetchone())["QUERY PLAN"][0]
                print(json.dumps({"name": f"{label}_{zone}", "plan": plan}, default=str))
                elapsed = []
                rows: list[dict[str, object]] = []
                for _ in range(5):
                    started = perf_counter()
                    cur = await conn.execute(query, (zone, athlete, athlete))
                    rows = await cur.fetchall()
                    elapsed.append((perf_counter() - started) * 1000)
                timings[label].extend(elapsed)
                result.append(rows)
            assert result[0] == result[1]
        print(json.dumps({"gap_candidate_ms": timings, "zone_cases": 3, "equivalent": True}))
        samples = []
        reports = []
        for _ in range(11):
            started = perf_counter()
            reports.append(await compute_data_health(athlete, conn))
            samples.append((perf_counter() - started) * 1000)
        assert all(report == reports[0] for report in reports)
        print(
            json.dumps(
                {
                    "health_full_ms": samples,
                    "warm_median_ms": median(samples[1:]),
                    "activities": 301,
                    "samples": 11,
                }
            )
        )
