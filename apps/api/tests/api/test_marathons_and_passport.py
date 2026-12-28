"""Integration tests for marathon catalog search, periodic sync, passport, and goal stamping."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from main import app


@asynccontextmanager
async def _register_client() -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as client:
        email = f"passport-{uuid4().hex[:10]}@runningman.local"
        resp = await client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": "TestPassword123!", "name": "Passport Tester"},
        )
        assert resp.status_code == 201, resp.text
        login = await client.post("/api/v1/auth/login", json={"email": email, "password": "TestPassword123!"})
        assert login.status_code == 200, login.text
        yield client


@pytest.mark.asyncio
async def test_marathon_catalog_search_and_sync() -> None:
    async with _register_client() as client:
        sync_resp = await client.post("/api/v1/marathons/sync")
        assert sync_resp.status_code == 200
        sync_data = sync_resp.json()
        assert sync_data["status"] == "ok"
        assert sync_data["events_upserted"] >= 60

        status_resp = await client.get("/api/v1/marathons/sync-status")
        assert status_resp.status_code == 200
        status_data = status_resp.json()
        assert status_data["total_events"] >= 60
        assert status_data["last_run"]["status"] == "succeeded"

        wmm_resp = await client.get("/api/v1/marathons", params={"series": "WMM"})
        assert wmm_resp.status_code == 200
        wmm_keys = {ev["event_key"] for ev in wmm_resp.json()}
        assert "tokyo-marathon" in wmm_keys
        assert "berlin-marathon" in wmm_keys

        sh_resp = await client.get("/api/v1/marathons", params={"q": "上海"})
        assert sh_resp.status_code == 200
        assert any(ev["event_key"] == "shanghai-marathon" for ev in sh_resp.json())


@pytest.mark.asyncio
async def test_goal_with_marathon_stamps_passport_on_completion() -> None:
    async with _register_client() as client:
        events = (await client.get("/api/v1/marathons", params={"q": "北京马拉松"})).json()
        beijing = next(ev for ev in events if ev["event_key"] == "beijing-marathon")
        edition = beijing["editions"][0]

        goal_resp = await client.post(
            "/api/v1/goals",
            json={
                "type": "event",
                "title": f"{edition['year']} {beijing['name_zh']}",
                "target_date": edition["race_date"],
                "race_distance_m": 42195,
                "race_target_time_s": 11_700,
                "marathon_event_key": beijing["event_key"],
                "marathon_edition_id": edition["edition_id"],
                "is_primary": True,
            },
        )
        assert goal_resp.status_code == 201
        goal = goal_resp.json()
        assert goal["marathon_event_key"] == "beijing-marathon"
        assert goal["marathon_edition_id"] == edition["edition_id"]

        done_resp = await client.post(
            f"/api/v1/goals/{goal['goal_id']}/result",
            json={"finish_time_s": 11_520, "stamp_passport": True},
        )
        assert done_resp.status_code == 200

        manual_resp = await client.post(
            "/api/v1/race-results",
            json={
                "event_name": "周末 5K 路跑",
                "distance_category": "5k",
                "time_s": 1_230,
                "race_date": "2026-06-01",
                "bib_number": "A0888",
            },
        )
        assert manual_resp.status_code == 201

        passport_resp = await client.get("/api/v1/passport")
        assert passport_resp.status_code == 200
        passport = passport_resp.json()
        assert passport["total_finishes"] >= 2
        assert passport["a1_certified_count"] >= 1
        assert passport["cities_count"] >= 1
        cmm = next(s for s in passport["series_progress"] if s["series_key"] == "CMM")
        assert "beijing-marathon" in cmm["completed_event_keys"]
        assert any(st["marathon_event_key"] == "beijing-marathon" for st in passport["stamps"])
        assert any(
            st["distance_category"] == "5k" and st["bib_number"] == "A0888"
            for st in passport["stamps"]
        )
