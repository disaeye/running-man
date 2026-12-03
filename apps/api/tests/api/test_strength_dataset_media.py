"""Exercise-dataset import, media delivery, and cache clearing through the API."""

import json
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest
from httpx import ASGITransport, AsyncClient, codes

from infrastructure.auth.models import Athlete
from main import app
from presentation.auth.deps import get_current_athlete

pytestmark = [pytest.mark.asyncio(loop_scope="session"), pytest.mark.no_db]


async def test_dataset_import_with_optional_media_and_clear(
    db_conn: psycopg.Connection, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    athlete_id = uuid4()
    athlete = Athlete(athlete_id, f"ds-{athlete_id}@example.com", "hash")
    with db_conn.transaction():
        db_conn.execute(
            "INSERT INTO athletes (id, email, password_hash, timezone) VALUES (%s, %s, %s, %s)",
            (athlete.id, athlete.email, athlete.password_hash, athlete.timezone),
        )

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
    # Use real repositories even when a preceding API test left an override.
    monkeypatch.setattr(app, "dependency_overrides", {get_current_athlete: lambda: athlete})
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
        with db_conn.transaction():
            db_conn.execute("DELETE FROM exercise_library WHERE external_id = 'exdb:test9999'")
            db_conn.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))
