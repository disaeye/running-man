"""Pure domain aggregation for the runner's Marathon Passport."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date

DISTANCE_CATEGORIES: tuple[str, ...] = ("marathon", "half", "10k", "5k")

WMM_EVENT_KEYS: tuple[str, ...] = (
    "tokyo-marathon",
    "boston-marathon",
    "london-marathon",
    "sydney-marathon",
    "berlin-marathon",
    "chicago-marathon",
    "new-york-city-marathon",
)

CMM_EVENT_KEYS: tuple[str, ...] = (
    "beijing-marathon",
    "guangzhou-marathon",
    "chongqing-marathon",
    "wuhan-marathon",
    "xiamen-marathon",
)


@dataclass(frozen=True)
class PassportStampInput:
    """Normalized race result enriched with optional catalog metadata."""

    result_id: str
    event_name: str
    distance_category: str
    time_s: int
    race_date: date
    a1_certified: bool
    activity_id: str | None = None
    marathon_event_key: str | None = None
    marathon_edition_id: str | None = None
    bib_number: str | None = None
    gun_time_s: int | None = None
    notes: str | None = None
    country_code: str | None = None
    country_zh: str | None = None
    province_zh: str | None = None
    city_zh: str | None = None
    lat: float | None = None
    lng: float | None = None
    certifications: tuple[str, ...] = ()
    series: tuple[str, ...] = ()


def distance_category_for_meters(distance_m: float | None) -> str | None:
    """Map standard race distances in meters to one of the four passport categories."""
    if distance_m is None:
        return None
    if 41_500 <= distance_m <= 43_000:
        return "marathon"
    if 20_500 <= distance_m <= 21_700:
        return "half"
    if 9_700 <= distance_m <= 10_300:
        return "10k"
    if 4_800 <= distance_m <= 5_200:
        return "5k"
    return None


def _series_progress(
    stamps: Iterable[PassportStampInput],
    series_key: str,
    title: str,
    target_keys: tuple[str, ...],
) -> dict[str, object]:
    completed = sorted(
        {
            s.marathon_event_key
            for s in stamps
            if s.marathon_event_key in target_keys
        }
    )
    return {
        "series_key": series_key,
        "title": title,
        "completed_count": len(completed),
        "total_count": len(target_keys),
        "completed_event_keys": completed,
        "target_event_keys": list(target_keys),
    }


def build_passport_summary(stamps: list[PassportStampInput]) -> dict[str, object]:
    """Compute aggregate passport counters, PBs, geography, and series progress."""
    by_distance: dict[str, int] = {cat: 0 for cat in DISTANCE_CATEGORIES}
    best_by_distance: dict[str, PassportStampInput] = {}
    countries: set[str] = set()
    provinces: set[str] = set()
    cities: dict[str, dict[str, object]] = {}
    a1_count = 0

    for stamp in stamps:
        cat = stamp.distance_category
        if cat in by_distance:
            by_distance[cat] += 1
            prev = best_by_distance.get(cat)
            if prev is None or stamp.time_s < prev.time_s:
                best_by_distance[cat] = stamp
        if stamp.a1_certified or "CAA_A1" in stamp.certifications:
            a1_count += 1
        if stamp.country_zh:
            countries.add(stamp.country_zh)
        if stamp.province_zh:
            provinces.add(stamp.province_zh)
        if stamp.city_zh:
            city_key = f"{stamp.country_code or ''}:{stamp.city_zh}"
            existing = cities.get(city_key)
            if existing is None:
                cities[city_key] = {
                    "city_zh": stamp.city_zh,
                    "province_zh": stamp.province_zh,
                    "country_zh": stamp.country_zh,
                    "country_code": stamp.country_code,
                    "lat": stamp.lat,
                    "lng": stamp.lng,
                    "count": 1,
                }
            else:
                existing["count"] = int(str(existing["count"])) + 1

    personal_bests = [
        {
            "distance_category": cat,
            "time_s": best_by_distance[cat].time_s if cat in best_by_distance else None,
            "event_name": best_by_distance[cat].event_name if cat in best_by_distance else None,
            "race_date": best_by_distance[cat].race_date if cat in best_by_distance else None,
            "result_id": best_by_distance[cat].result_id if cat in best_by_distance else None,
        }
        for cat in DISTANCE_CATEGORIES
    ]

    series_progress = [
        _series_progress(stamps, "WMM", "世界马拉松大满贯", WMM_EVENT_KEYS),
        _series_progress(stamps, "CMM", "中国马拉松大满贯", CMM_EVENT_KEYS),
    ]

    return {
        "total_finishes": len(stamps),
        "counts_by_distance": [
            {"distance_category": cat, "count": by_distance[cat]}
            for cat in DISTANCE_CATEGORIES
        ],
        "a1_certified_count": a1_count,
        "countries_count": len(countries),
        "provinces_count": len(provinces),
        "cities_count": len(cities),
        "lit_cities": sorted(
            cities.values(),
            key=lambda item: (-int(str(item["count"])), str(item["city_zh"])),
        ),
        "personal_bests": personal_bests,
        "series_progress": series_progress,
    }


def stamp_from_row(row: Mapping[str, object]) -> PassportStampInput:
    """Convert a joined SQL row into a typed PassportStampInput."""
    certs_raw = row.get("certifications")
    series_raw = row.get("series")
    certs = tuple(str(x) for x in certs_raw) if isinstance(certs_raw, list) else ()
    series = tuple(str(x) for x in series_raw) if isinstance(series_raw, list) else ()
    race_dt = row["race_date"]
    assert isinstance(race_dt, date)
    lat_raw = row.get("lat")
    lng_raw = row.get("lng")
    gun_raw = row.get("gun_time_s")
    return PassportStampInput(
        result_id=str(row["id"]),
        event_name=str(row["event_name"]),
        distance_category=str(row["distance_category"]),
        time_s=int(str(row["time_s"])),
        race_date=race_dt,
        a1_certified=bool(row.get("a1_certified", False)),
        activity_id=str(row["activity_id"]) if row.get("activity_id") else None,
        marathon_event_key=(
            str(row["marathon_event_key"]) if row.get("marathon_event_key") else None
        ),
        marathon_edition_id=(
            str(row["marathon_edition_id"]) if row.get("marathon_edition_id") else None
        ),
        bib_number=str(row["bib_number"]) if row.get("bib_number") else None,
        gun_time_s=int(str(gun_raw)) if isinstance(gun_raw, int) else None,
        notes=str(row["notes"]) if row.get("notes") else None,
        country_code=str(row["country_code"]) if row.get("country_code") else None,
        country_zh=str(row["country_zh"]) if row.get("country_zh") else None,
        province_zh=str(row["province_zh"]) if row.get("province_zh") else None,
        city_zh=str(row["city_zh"]) if row.get("city_zh") else None,
        lat=float(lat_raw) if isinstance(lat_raw, int | float) else None,
        lng=float(lng_raw) if isinstance(lng_raw, int | float) else None,
        certifications=certs,
        series=series,
    )
