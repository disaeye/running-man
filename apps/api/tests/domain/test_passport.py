"""Unit tests for pure Marathon Passport domain aggregation."""

from datetime import date

import pytest

from domain.race.passport import (
    PassportStampInput,
    build_passport_summary,
    distance_category_for_meters,
)

pytestmark = pytest.mark.no_db


def test_distance_category_for_meters() -> None:
    assert distance_category_for_meters(42195) == "marathon"
    assert distance_category_for_meters(21097.5) == "half"
    assert distance_category_for_meters(10000) == "10k"
    assert distance_category_for_meters(5000) == "5k"
    assert distance_category_for_meters(15000) is None
    assert distance_category_for_meters(None) is None


def test_build_passport_summary_covers_all_four_distances_and_series() -> None:
    stamps = [
        PassportStampInput(
            result_id="1",
            event_name="上海马拉松",
            distance_category="marathon",
            time_s=11_400,
            race_date=date(2025, 11, 30),
            a1_certified=True,
            marathon_event_key="shanghai-marathon",
            country_code="CN",
            country_zh="中国",
            province_zh="上海市",
            city_zh="上海",
            lat=31.23,
            lng=121.47,
            certifications=("WA_PLATINUM", "CAA_A1"),
        ),
        PassportStampInput(
            result_id="2",
            event_name="东京马拉松",
            distance_category="marathon",
            time_s=11_100,
            race_date=date(2026, 3, 1),
            a1_certified=False,
            marathon_event_key="tokyo-marathon",
            country_code="JP",
            country_zh="日本",
            province_zh="东京都",
            city_zh="东京",
            lat=35.67,
            lng=139.65,
            certifications=("WA_PLATINUM",),
            series=("WMM",),
        ),
        PassportStampInput(
            result_id="3",
            event_name="扬州鉴真半程马拉松",
            distance_category="half",
            time_s=5_100,
            race_date=date(2026, 3, 29),
            a1_certified=True,
            marathon_event_key="yangzhou-half-marathon",
            country_code="CN",
            country_zh="中国",
            province_zh="江苏省",
            city_zh="扬州",
            certifications=("WA_GOLD", "CAA_A1"),
        ),
        PassportStampInput(
            result_id="4",
            event_name="上海静安 10K",
            distance_category="10k",
            time_s=2_400,
            race_date=date(2026, 10, 11),
            a1_certified=True,
            marathon_event_key="shanghai-10k-elite",
            country_code="CN",
            country_zh="中国",
            province_zh="上海市",
            city_zh="上海",
        ),
        PassportStampInput(
            result_id="5",
            event_name="城市公园 5K",
            distance_category="5k",
            time_s=1_150,
            race_date=date(2026, 5, 1),
            a1_certified=False,
        ),
    ]

    summary = build_passport_summary(stamps)
    assert summary["total_finishes"] == 5
    assert summary["a1_certified_count"] == 3
    assert summary["countries_count"] == 2
    assert summary["provinces_count"] == 3
    assert summary["cities_count"] == 3

    counts = {item["distance_category"]: item["count"] for item in summary["counts_by_distance"]}  # type: ignore[union-attr]
    assert counts == {"marathon": 2, "half": 1, "10k": 1, "5k": 1}

    pbs = {item["distance_category"]: item["time_s"] for item in summary["personal_bests"]}  # type: ignore[union-attr]
    assert pbs == {"marathon": 11_100, "half": 5_100, "10k": 2_400, "5k": 1_150}

    series = {item["series_key"]: item for item in summary["series_progress"]}  # type: ignore[union-attr]
    assert series["WMM"]["completed_count"] == 1
    assert series["WMM"]["total_count"] == 7
    assert series["CMM"]["completed_count"] == 0
