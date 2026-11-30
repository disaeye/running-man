"""End-to-end API tests for strength v2 catalog, sessions, kinetic chains, and dataset import."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from pathlib import Path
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
            assert chains["calf_ankle"] >= 2
            assert chains["core_anti_rot"] >= 1
    finally:
        app.dependency_overrides.clear()
        _cleanup_athlete(db_conn, athlete_id)


async def test_dataset_import_with_optional_media_and_clear(
    db_conn: psycopg.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete_id = uuid4()
    athlete = Athlete(athlete_id, f"ds-{athlete_id}@example.com", "hash")
    _seed_athlete(db_conn, athlete)

    dataset_dir = tmp_path / "ds"
    (dataset_dir / "data").mkdir(parents=True)
    (dataset_dir / "images").mkdir(parents=True)
    (dataset_dir / "videos").mkdir(parents=True)
    (dataset_dir / "images" / "9999-test.jpg").write_bytes(b"img9999")
    (dataset_dir / "videos" / "9999-test.gif").write_bytes(b"GIF89a9999")
    sample = [
        {
            "id": "test9999",
            "name": "single-leg eccentric tibialis test movement",
            "body_part": "lower legs",
            "target": "calves",
            "secondary_muscles": ["ankles"],
            "equipment": "resistance band",
            "instructions": {"zh": "弹力带控制胫骨前肌离心收缩。"},
            "instruction_steps": {"zh": ["坐姿伸直膝关节", "缓慢背屈控制"]},
            "image": "images/9999-test.jpg",
            "gif_url": "videos/9999-test.gif",
        }
    ]
    (dataset_dir / "data" / "exercises.json").write_text(json.dumps(sample), encoding="utf-8")
    monkeypatch.setenv("EXERCISE_MEDIA_DIR", str(tmp_path / "media-cache"))

    app.dependency_overrides.clear()
    app.dependency_overrides[get_current_athlete] = lambda: athlete
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            imp = await client.post(
                "/api/v1/strength/dataset/import",
                json={"source": "local", "local_path": str(dataset_dir), "include_media": True},
            )
            assert imp.status_code == codes.OK
            imp_json = imp.json()
            assert imp_json["state"] == "completed"
            assert imp_json["imported_count"] == 1
            assert imp_json["media_synced_count"] == 2

            found = await client.get("/api/v1/strength/catalog?scope=all&q=eccentric tibialis")
            assert found.status_code == codes.OK
            ex_id = found.json()["items"][0]["id"]

            detail = await client.get(f"/api/v1/strength/exercises/{ex_id}")
            assert detail.status_code == codes.OK
            assert detail.json()["gif_url"] == "/api/v1/strength/media/videos/9999-test.gif"
            assert detail.json()["instruction_steps"] == ["坐姿伸直膝关节", "缓慢背屈控制"]

            gif = await client.get("/api/v1/strength/media/videos/9999-test.gif")
            assert gif.status_code == codes.OK
            assert gif.content == b"GIF89a9999"

            cleared = await client.delete("/api/v1/strength/dataset/media")
            assert cleared.status_code == codes.OK
            assert cleared.json()["cached_media_files"] == 0
            assert cleared.json()["with_media_count"] == 0
    finally:
        app.dependency_overrides.clear()
        with db_conn.cursor() as cur:
            cur.execute("DELETE FROM exercise_library WHERE external_id = 'exdb:test9999'")
        db_conn.commit()
        _cleanup_athlete(db_conn, athlete_id)
