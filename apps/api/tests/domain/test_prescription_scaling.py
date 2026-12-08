"""单课处方按比例缩减的纯域单测。"""

from __future__ import annotations

import pytest

from domain.workout.prescription_scaling import scaled_prescription


def _prescription() -> dict[str, object]:
    return {
        "type": "long",
        "duration_min": 90,
        "pace_min_s_km": 340,
        "pace_max_s_km": 390,
        "segments": [
            {
                "type": "long",
                "role": "work",
                "duration_min": 90.0,
                "duration_s": 5400.0,
                "distance_m": 15000.0,
                "pace_min_s_km": 340,
                "pace_max_s_km": 390,
                "quality_target": {"work_distance_m": 15000.0, "work_duration_s": 5400.0},
            },
        ],
        "quality_target": {"work_distance_m": 15000.0, "work_duration_s": 5400.0},
    }


def test_scaled_prescription_shrinks_float_segments_and_recomputes() -> None:
    scaled = scaled_prescription(_prescription(), 20.0)

    assert scaled is not None
    assert scaled["duration_min"] == pytest.approx(72.0)
    raw_segments = scaled["segments"]
    assert isinstance(raw_segments, list) and isinstance(raw_segments[0], dict)
    segment = raw_segments[0]
    # 分段的 duration_min 是 float（round(x, 2) 的产物），必须同样被缩减。
    assert segment["duration_min"] == pytest.approx(72.0)
    assert segment["duration_s"] == pytest.approx(4320.0)
    assert segment["distance_m"] == pytest.approx(12000.0)
    assert scaled["predicted_distance_m"] == pytest.approx(12000.0)
    quality = scaled["quality_target"]
    assert isinstance(quality, dict)
    assert quality["work_distance_m"] == pytest.approx(12000.0)
    assert quality["work_duration_s"] == pytest.approx(4320.0)


def test_scaled_prescription_keeps_pace_targets() -> None:
    scaled = scaled_prescription(_prescription(), 30.0)

    assert scaled is not None
    assert scaled["pace_min_s_km"] == 340
    assert scaled["pace_max_s_km"] == 390
