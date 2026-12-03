"""End-to-end API tests for strength catalog, sessions, and kinetic chains."""

from __future__ import annotations

from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import psycopg
import pytest
from httpx import ASGITransport, AsyncClient, codes

from infrastructure.auth.models import Athlete
from main import app
from presentation.auth.deps import get_current_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


def _seed_athlete(conn: psycopg.Connection, athlete: Athlete) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) VALUES (%s, %s, %s, %s)",
            (athlete.id, athlete.email, athlete.password_hash, athlete.timezone),
        )
    conn.commit()


def _cleanup_athlete(conn: psycopg.Connection, athlete_id: UUID) -> None:
    with conn.cursor() as cur:
        cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))
    conn.commit()


async def test_catalog_templates_and_atomic_strength_session(
    db_conn: psycopg.Connection,
) -> None:
    athlete_id = uuid4()
    athlete = Athlete(athlete_id, f"str-{athlete_id}@example.com", "hash", timezone="Asia/Shanghai")
    _seed_athlete(db_conn, athlete)
    watch_act_id = f"icu-str-{athlete_id.hex[:8]}"
    with db_conn.cursor() as cur:
        cur.execute(
            "INSERT INTO activity_summary "
            "(activity_id, athlete_id, start_time, sport, source, name, duration_s, avg_hr) "
            "VALUES (%s, %s, %s, 'weight_training', 'intervals_icu', '手表力量课', 2700, 128)",
            (watch_act_id, athlete_id, datetime(2026, 11, 20, 10, 0, tzinfo=UTC)),
        )
    db_conn.commit()

    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            cat_res = await client.get("/api/v1/strength/catalog?scope=runner&limit=40")
            assert cat_res.status_code == codes.OK
            cat_json = cat_res.json()
            assert cat_json["runner_count"] >= 20
            assert cat_json["all_count"] >= 32
            assert all("instructions" not in item for item in cat_json["items"])

            q_res = await client.get("/api/v1/strength/catalog?scope=all&q=提踵")
            assert q_res.status_code == codes.OK
            calf_item = next(
                (it for it in q_res.json()["items"] if it["name_en"] == "Single-Leg Calf Raise"),
                None,
            )
            assert calf_item is not None
            assert calf_item["runner_chain"] == "calf_ankle"
            assert calf_item["is_unilateral"] is True

            tpl_res = await client.get("/api/v1/strength/templates")
            assert tpl_res.status_code == codes.OK
            templates = tpl_res.json()["templates"]
            assert len(templates) == 4
            side_plank_id = next(
                ex["exercise_id"]
                for tpl in templates
                for ex in tpl["exercises"]
                if ex["name_en"] == "Side Plank"
            )

            create_res = await client.post(
                "/api/v1/strength/sessions",
                json={
                    "date": date.today().isoformat(),
                    "name": "跑后小腿与核心",
                    "duration_s": 1800,
                    "rpe": 7,
                    "notes": "动作控制稳定",
                    "exercises": [
                        {
                            "exercise_id": calf_item["id"],
                            "order_index": 0,
                            "sets": [
                                {
                                    "weight_kg": 10.0,
                                    "reps": 12,
                                    "is_per_side": True,
                                    "rpe": 8.0,
                                    "completed": True,
                                }
                            ],
                        },
                        {
                            "exercise_id": side_plank_id,
                            "order_index": 1,
                            "sets": [
                                {
                                    "weight_kg": 0.0,
                                    "reps": 1,
                                    "duration_s": 40,
                                    "is_per_side": True,
                                    "rpe": 7.5,
                                    "completed": True,
                                }
                            ],
                        },
                    ],
                },
            )
            assert create_res.status_code == codes.CREATED
            saved = create_res.json()
            assert saved["exercise_count"] == 2
            assert saved["total_sets"] == 2
            assert saved["total_volume_kg"] == 240.0

            detail_res = await client.get(
                f"/api/v1/strength/workouts/{saved['activity_id']}/session"
            )
            assert detail_res.status_code == codes.OK
            detail_json = detail_res.json()
            assert detail_json["notes"] == "动作控制稳定"
            assert detail_json["exercises"][1]["sets"][0]["duration_s"] == 40
            assert detail_json["exercises"][1]["sets"][0]["is_per_side"] is True

            attach_res = await client.put(
                f"/api/v1/strength/workouts/{watch_act_id}/session",
                json={
                    "date": "2026-11-20",
                    "name": "手表力量课（已补充动作）",
                    "duration_s": 1200,
                    "rpe": 8,
                    "exercises": [
                        {
                            "exercise_id": calf_item["id"],
                            "order_index": 0,
                            "sets": [
                                {"weight_kg": 12.0, "reps": 10, "is_per_side": True, "rpe": 8.0}
                            ],
                        }
                    ],
                },
            )
            assert attach_res.status_code == codes.OK
            attached = await client.get(f"/api/v1/strength/workouts/{watch_act_id}/session")
            assert attached.status_code == codes.OK
            assert attached.json()["duration_s"] == 2700
            assert attached.json()["avg_hr"] == 128

            kin_res = await client.get("/api/v1/strength/analytics/kinetic-chains?days=28")
            assert kin_res.status_code == codes.OK
            chains = {c["key"]: c["hard_sets"] for c in kin_res.json()["chains"]}
            assert chains["calf_ankle"] >= 1
            assert chains["core_anti_rot"] >= 1

            # UTC afternoon is already the following local day in Shanghai.
            with db_conn.transaction():
                db_conn.execute(
                    "UPDATE activity_summary SET start_time = %s WHERE athlete_id = %s AND activity_id = %s",
                    (datetime(2026, 11, 20, 17, 0, tzinfo=UTC), athlete_id, watch_act_id),
                )
            url = "/api/v1/strength/analytics/kinetic-chains"
            selected = await client.get(
                url, params={"from_date": "2026-11-21", "to_date": "2026-11-21"}
            )
            previous = await client.get(
                url, params={"from_date": "2026-11-20", "to_date": "2026-11-20"}
            )
            assert selected.status_code == previous.status_code == codes.OK
            payload = selected.json()
            assert payload["window_days"] == 1
            assert payload["total_hard_sets"] == 1
            assert [p["date"] for e in payload["exercises"] for p in e["points"]] == ["2026-11-21"]
            assert previous.json()["total_hard_sets"] == 0
            assert previous.json()["exercises"] == []
            inverted = await client.get(
                url, params={"from_date": "2026-11-21", "to_date": "2026-11-20"}
            )
            assert inverted.status_code == codes.UNPROCESSABLE_ENTITY
    finally:
        app.dependency_overrides.clear()
        _cleanup_athlete(db_conn, athlete_id)
