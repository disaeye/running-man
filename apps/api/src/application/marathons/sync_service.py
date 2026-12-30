"""Periodic and on-demand synchronization for the marathon event catalog."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field

from infrastructure.db.pool import close_pool, open_pool
from infrastructure.repositories.marathons import MarathonCatalogRepo

logger = logging.getLogger(__name__)

_SEED_PATH = (
    Path(__file__).resolve().parents[2] / "infrastructure" / "marathons" / "seed_catalog.json"
)
_FEED_TIMEOUT_SECONDS = 20.0
_DEFAULT_MAX_AGE_DAYS = 7
_BOOT_STATE = {"seeded": False}


class CatalogEditionPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    year: int = Field(ge=1970, le=2100)
    race_date: str | None = None
    date_status: Literal["confirmed", "tentative", "completed", "cancelled"] = "tentative"
    distances: list[str] = Field(default_factory=lambda: ["marathon"])
    registration_url: str | None = None


class CatalogEventPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    event_key: str = Field(min_length=2, max_length=120)
    name_zh: str = Field(min_length=1)
    name_en: str | None = None
    country_code: str = Field(min_length=2, max_length=4)
    country_zh: str = Field(min_length=1)
    province_zh: str | None = None
    city_zh: str = Field(min_length=1)
    lat: float | None = None
    lng: float | None = None
    certifications: list[str] = Field(default_factory=list)
    series: list[str] = Field(default_factory=list)
    distances: list[str] = Field(default_factory=lambda: ["marathon"])
    typical_month: int | None = Field(default=None, ge=1, le=12)
    official_url: str | None = None
    elevation_m: int | None = None
    elevation_gain_m: int | None = None
    course_profile: str | None = None
    course_summary: str | None = None
    cutoff_hours: float | None = None
    editions: list[CatalogEditionPayload] = Field(default_factory=list)


class CatalogFeedPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    schema_version: int = 1
    source: str = "remote_feed"
    events: list[CatalogEventPayload] = Field(default_factory=list)


def load_builtin_seed() -> list[dict[str, object]]:
    raw = json.loads(_SEED_PATH.read_text(encoding="utf-8"))
    parsed = CatalogFeedPayload.model_validate(raw)
    return [ev.model_dump() for ev in parsed.events]


async def _fetch_remote_feed(feed_url: str) -> tuple[str, list[dict[str, object]]]:
    async with httpx.AsyncClient(timeout=_FEED_TIMEOUT_SECONDS, trust_env=True) as client:
        response = await client.get(feed_url)
        _ = response.raise_for_status()
        parsed = CatalogFeedPayload.model_validate(response.json())
        source = parsed.source or "remote_feed"
        return source, [ev.model_dump() for ev in parsed.events]


async def ensure_catalog_seeded(repo: MarathonCatalogRepo | None = None) -> None:
    """Auto-sync built-in seed (and backfill new course metadata) on first read after deploy."""
    catalog_repo = repo or MarathonCatalogRepo()
    if _BOOT_STATE["seeded"]:
        return
    events = load_builtin_seed()
    existing_count = await catalog_repo.count_events()
    needs_seed = existing_count < len(events) or await catalog_repo.has_missing_course_metadata()
    if needs_seed:
        _ = await catalog_repo.upsert_catalog(events, source="builtin_seed")
    _BOOT_STATE["seeded"] = True


async def sync_marathon_catalog(
    *,
    feed_url: str | None = None,
    repo: MarathonCatalogRepo | None = None,
) -> dict[str, object]:
    """Upsert built-in seed catalog and, when configured, sync from remote JSON feed."""
    catalog_repo = repo or MarathonCatalogRepo()
    seed_events = load_builtin_seed()
    events_upserted, editions_upserted = await catalog_repo.upsert_catalog(
        seed_events, source="builtin_seed"
    )
    remote_url = (
        feed_url
        if feed_url is not None
        else os.environ.get("MARATHON_CATALOG_FEED_URL", "").strip()
    )
    remote_status = "skipped"
    remote_error: str | None = None

    if remote_url:
        try:
            source_name, remote_events = await _fetch_remote_feed(remote_url)
            if remote_events:
                r_ev, r_ed = await catalog_repo.upsert_catalog(remote_events, source=source_name)
                events_upserted += r_ev
                editions_upserted += r_ed
            remote_status = "succeeded"
        except Exception as exc:
            remote_status = "failed"
            remote_error = f"{type(exc).__name__}: {exc}"
            logger.warning("marathon remote catalog sync failed: %s", remote_error)
            await catalog_repo.record_sync_failure("remote_feed", remote_error)

    return {
        "status": "ok" if remote_status != "failed" else "partial",
        "events_upserted": events_upserted,
        "editions_upserted": editions_upserted,
        "remote_feed_status": remote_status,
        "remote_error": remote_error,
    }


async def sync_if_stale(
    *,
    max_age_days: int = _DEFAULT_MAX_AGE_DAYS,
    repo: MarathonCatalogRepo | None = None,
) -> dict[str, object]:
    """Run periodic sync only when the catalog has never synced or is older than max_age_days."""
    catalog_repo = repo or MarathonCatalogRepo()
    last_ok = await catalog_repo.last_succeeded_at()
    if last_ok is not None and datetime.now(UTC) - last_ok < timedelta(days=max_age_days):
        return {"status": "fresh", "last_synced_at": last_ok.isoformat()}
    return await sync_marathon_catalog(repo=catalog_repo)


async def _cli_main() -> int:
    await open_pool()
    try:
        report = await sync_marathon_catalog()
        print(json.dumps(report, ensure_ascii=False))
        return 0
    finally:
        await close_pool()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_cli_main()))
