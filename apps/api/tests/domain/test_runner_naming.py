from __future__ import annotations

from datetime import datetime, timezone

from domain.run_classification.runner_naming import build_run_profile


def test_physiological_naming_ignores_generic_platform_titles() -> None:
    tp, lthr, hr_max = 262.0, 172.0, 190.0

    recovery = build_run_profile(
        {
            "sport": "Run",
            "name": "Morning Run",
            "start_time": datetime(2026, 12, 21, 7, 0, tzinfo=timezone.utc),
            "distance_m": 6500,
            "duration_s": 2120,
            "avg_speed": 1000 / 335.0,
            "avg_hr": 137,
        },
        threshold_pace=tp,
        lthr=lthr,
        hr_max=hr_max,
    )
    assert recovery["display_title"] == "轻松恢复跑"
    assert recovery["intensity_tier"] == "recovery"

    tempo = build_run_profile(
        {
            "sport": "Run",
            "name": "Afternoon Run",
            "start_time": datetime(2026, 12, 29, 10, 40, tzinfo=timezone.utc),
            "distance_m": 10200,
            "duration_s": 2892,
            "avg_speed": 1000 / 283.0,
            "avg_hr": 159,
        },
        threshold_pace=tp,
        lthr=lthr,
        hr_max=hr_max,
    )
    assert tempo["display_title"] == "节奏跑"
    assert tempo["dominant_zone"] == 3
    assert tempo["intensity_tier"] == "moderate"

    weekend_long = build_run_profile(
        {
            "sport": "Run",
            "name": "Morning Run",
            "start_time": datetime(2026, 12, 27, 7, 35, tzinfo=timezone.utc),
            "distance_m": 15500,
            "duration_s": 4900,
            "avg_speed": 1000 / 316.0,
            "avg_hr": 148,
            "tss": 95,
        },
        threshold_pace=tp,
        lthr=lthr,
        hr_max=hr_max,
    )
    assert weekend_long["display_title"] == "周末长距离慢跑"
    assert weekend_long["dominant_zone"] == 2
    assert weekend_long["intensity_tier"] == "easy"

    intervals = build_run_profile(
        {
            "sport": "Run",
            "name": "Evening Run",
            "start_time": datetime(2026, 12, 23, 19, 5, tzinfo=timezone.utc),
            "distance_m": 8600,
            "duration_s": 2390,
            "avg_speed": 1000 / 265.0,
            "avg_hr": 168,
        },
        classification_raw={
            "session_classification": {
                "structure": "interval",
                "session_type": "interval",
                "primary_stimulus": "lactate_threshold",
            },
            "execution": {"work_groups": [{"repetitions": 4, "distance_range_m": [1000.0, 1000.0]}]},
        },
        threshold_pace=tp,
        lthr=lthr,
        hr_max=hr_max,
    )
    assert intervals["display_title"] == "阈值间歇 4×1000m"
    assert intervals["intensity_tier"] == "hard"
