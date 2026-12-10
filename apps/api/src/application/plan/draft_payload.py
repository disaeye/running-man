"""Validate the complete prescription the athlete will actually approve.

Validation happens in the domain-facing application path, not only in MCP or
HTTP schemas: the plan rules must never judge missing or malformed numbers as
zero and then write a different result.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from datetime import datetime
from typing import Final

TRAINING_TYPES: Final = frozenset({"easy", "recovery", "long", "tempo", "intervals", "race"})
NONNEGATIVE_FIELDS: Final = frozenset(
    {
        "predicted_distance_m", "predicted_tss", "distance_m", "duration_min",
        "duration_s", "pace_min_s_km", "pace_max_s_km",
    }
)


def validate_prescription(payload: Mapping[str, object], expected_type: str | None = None) -> None:
    training_type = payload.get("type")
    if not isinstance(training_type, str) or training_type not in TRAINING_TYPES:
        raise ValueError("type 必须是已知训练类型")
    if expected_type is not None and expected_type != training_type:
        raise ValueError("training_type 必须与处方 type 一致")
    duration = payload.get("duration_min")
    if isinstance(duration, bool) or not isinstance(duration, int) or duration <= 0:
        raise ValueError("duration_min 必须是正整数")
    segments = payload.get("segments", [])
    if not isinstance(segments, list) or any(not isinstance(item, dict) for item in segments):
        raise ValueError("segments 必须是分段对象列表")
    distance = payload.get("predicted_distance_m")
    if not isinstance(distance, int | float) or isinstance(distance, bool):
        raise ValueError("predicted_distance_m 必须是有限正数")
    if not math.isfinite(distance) or distance <= 0:
        raise ValueError("predicted_distance_m 必须是有限正数")
    _validate_json(payload, "prescription")


def validate_start_time(value: datetime) -> None:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("start_time 必须带时区")


def _finite_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def _validate_json(value: object, path: str) -> None:
    numeric_field = path.rsplit(".", 1)[-1] in NONNEGATIVE_FIELDS
    if numeric_field and value is not None and not _finite_number(value):
        raise ValueError(f"{path} 必须是有限非负数")
    if value is None or isinstance(value, str | bool):
        return
    if isinstance(value, int | float):
        if not math.isfinite(value) or (numeric_field and value < 0):
            raise ValueError(f"{path} 必须是有限非负数")
        return
    if isinstance(value, list):
        for index, item in enumerate(value):
            _validate_json(item, f"{path}[{index}]")
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                raise ValueError(f"{path} 的字段名必须是字符串")
            _validate_json(item, f"{path}.{key}")
        return
    raise ValueError(f"{path} 不是有效 JSON 值")
