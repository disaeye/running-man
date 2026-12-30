"""Real-time official-website race date fetcher and future-edition projector."""

from __future__ import annotations

import logging
import re
from collections.abc import Mapping
from datetime import date

import httpx

from infrastructure.repositories.marathons import MarathonCatalogRepo

logger = logging.getLogger(__name__)

_LIVE_TIMEOUT_S = 8.0
_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; RunningManCatalogBot/1.0; +https://github.com/disaeye/running-man)"
    )
}

_MONTH_MAP = {
    "january": 1, "jan": 1,
    "february": 2, "feb": 2,
    "march": 3, "mar": 3,
    "april": 4, "apr": 4,
    "may": 5,
    "june": 6, "jun": 6,
    "july": 7, "jul": 7,
    "august": 8, "aug": 8,
    "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10,
    "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}

_RE_ISO = re.compile(r"\b(202[5-9]|2030)[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b")
_RE_ZH = re.compile(
    r"(202[5-9]|2030)\s*年\s*(0?[1-9]|1[0-2])\s*月\s*(0?[1-9]|[12]\d|3[01])\s*[日号]"
)
_RE_EN_MDY = re.compile(
    r"\b(January|February|March|April|May|June|July|August|September|October|November|December"
    r"|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(202[5-9]|2030)\b",
    re.IGNORECASE,
)
_RE_EN_DMY = re.compile(
    r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December"
    r"|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(202[5-9]|2030)\b",
    re.IGNORECASE,
)


def extract_candidate_dates(  # noqa: C901
    html_text: str,
    *,
    typical_month: int | None = None,
    min_year: int | None = None,
    max_year: int | None = None,
) -> dict[int, date]:
    """Extract plausible upcoming race dates keyed by year from raw official page HTML/text."""
    today = date.today()
    lo_year = min_year if min_year is not None else today.year
    hi_year = max_year if max_year is not None else today.year + 2
    stripped = re.sub(r"<[^>]+>", " ", html_text)
    found: list[date] = []

    def _try_add(y: int, m: int, d: int) -> None:
        if not (lo_year <= y <= hi_year):
            return
        try:
            candidate = date(y, m, d)
        except ValueError:
            return
        if typical_month is not None:
            diff = min(abs(m - typical_month), 12 - abs(m - typical_month))
            if diff > 1:
                return
        found.append(candidate)

    for m in _RE_ISO.finditer(stripped):
        _try_add(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    for m in _RE_ZH.finditer(stripped):
        _try_add(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    for m in _RE_EN_MDY.finditer(stripped):
        mon = _MONTH_MAP.get(m.group(1).lower())
        if mon:
            _try_add(int(m.group(3)), mon, int(m.group(2)))
    for m in _RE_EN_DMY.finditer(stripped):
        mon = _MONTH_MAP.get(m.group(2).lower())
        if mon:
            _try_add(int(m.group(3)), mon, int(m.group(1)))

    by_year: dict[int, date] = {}
    for dt in sorted(set(found)):
        # Prefer the first valid date matching typical_month (or earliest in window) per year.
        better_month = bool(
            typical_month and dt.month == typical_month and by_year[dt.year].month != typical_month
        )
        if dt.year not in by_year or better_month:
            by_year[dt.year] = dt
    return by_year


def ensure_projected_editions(
    event: Mapping[str, object],
    editions: list[dict[str, object]],
    *,
    today: date | None = None,
) -> list[dict[str, object]]:
    """Ensure current and next year always appear as selectable tentative editions."""
    ref = today or date.today()
    existing_years = {int(str(ed["year"])) for ed in editions if ed.get("year") is not None}
    event_key = str(event["event_key"])
    distances = event.get("distances") if isinstance(event.get("distances"), list) else ["marathon"]
    synced_at = event.get("synced_at")
    projected = list(editions)

    for target_year in (ref.year, ref.year + 1):
        if target_year in existing_years:
            continue
        projected.append(
            {
                "edition_id": f"projected-{event_key}-{target_year}",
                "event_key": event_key,
                "year": target_year,
                "race_date": None,
                "date_status": "tentative",
                "distances": distances,
                "registration_url": event.get("official_url"),
                "source": "projected",
                "synced_at": synced_at,
            }
        )
    projected.sort(key=lambda e: int(str(e.get("year") or 0)), reverse=True)
    return projected


async def refresh_event_live(
    event_key: str,
    repo: MarathonCatalogRepo,
) -> dict[str, object]:
    """Fetch the event's official website live to discover newly announced race dates."""
    ev = await repo.get_event(event_key)
    if ev is None:
        return {"status": "not_found", "editions_updated": 0, "message": "未找到该赛事"}

    official_url = ev.get("official_url")
    if not isinstance(official_url, str) or not official_url.strip():
        return {
            "status": "no_url",
            "editions_updated": 0,
            "message": "该赛事暂无官方网址，暂无法联网查询",
        }

    typical_month = int(str(ev["typical_month"])) if ev.get("typical_month") is not None else None
    try:
        async with httpx.AsyncClient(
            timeout=_LIVE_TIMEOUT_S, follow_redirects=True, headers=_HEADERS, trust_env=True
        ) as client:
            resp = await client.get(official_url.strip())
            _ = resp.raise_for_status()
            dates_by_year = extract_candidate_dates(resp.text, typical_month=typical_month)
    except Exception as exc:
        logger.info("Live marathon refresh failed for %s: %s", event_key, exc)
        return {
            "status": "unreachable",
            "editions_updated": 0,
            "message": "官网暂时无法直连或启用了防爬，已保留当前档期并支持手动填写日期",
        }

    if not dates_by_year:
        return {
            "status": "no_new_date",
            "editions_updated": 0,
            "message": "已实时查询官网，暂未发现新官宣的 2026–2028 年比赛日期（仍为待定状态）",
        }

    editions_payload = [
        {
            "year": yr,
            "race_date": dt.isoformat(),
            "date_status": "confirmed",
            "distances": ev.get("distances") or ["marathon"],
            "registration_url": official_url.strip(),
        }
        for yr, dt in sorted(dates_by_year.items())
    ]
    _, ed_count = await repo.upsert_editions(
        event_key, editions_payload, source="live_official_web"
    )
    summary = "、".join(f"{yr}年({dt.isoformat()})" for yr, dt in sorted(dates_by_year.items()))
    return {
        "status": "updated",
        "editions_updated": ed_count,
        "message": f"已从官网实时抓取到最新档期：{summary}",
    }
