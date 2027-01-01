"""Physiological pace & heart-rate run classification and natural Chinese naming.

Determines a run's dominant intensity zone (1-5), intensity tier, natural Chinese
title, and concise runner-facing review note strictly from measured pace, heart rate,
HR/pace zone distributions, distance/duration/elevation, and persisted session
classification structure — never by string-matching raw platform activity titles.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

_STRENGTH_TOKENS = (
    "weight",
    "strength",
    "workout",
    "crossfit",
    "core",
    "yoga",
    "pilates",
    "hiit",
    "gym",
    "力量",
)
_RUN_TOKENS = ("run", "trail", "treadmill", "marathon", "track", "跑")
_GENERIC_STRENGTH_NAMES = frozenset(
    {
        "weighttraining",
        "weight training",
        "strength",
        "strength training",
        "workout",
        "hiit",
        "core",
        "gym",
        "crossfit",
        "training",
    }
)
_ZONE_LABELS = {
    1: "1区恢复段",
    2: "2区有氧段",
    3: "3区节奏段",
    4: "4区阈值段",
    5: "5区高强段",
}


def _num(val: object) -> float | None:
    if isinstance(val, bool) or not isinstance(val, int | float):
        return None
    f = float(val)
    return f if f == f else None


def _is_strength(sport: str | None) -> bool:
    if not sport:
        return False
    low = sport.lower()
    return any(tok in low for tok in _STRENGTH_TOKENS)


def _is_running(sport: str | None) -> bool:
    if not sport:
        return True
    low = sport.lower()
    return any(tok in low for tok in _RUN_TOKENS)


def _parse_json(raw: object) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def _zone_from_times(values: object) -> tuple[int | None, list[float] | None]:
    if not isinstance(values, list) or len(values) < 5:
        return None, None
    nums = [_num(v) or 0.0 for v in values[:5]]
    total = sum(nums)
    if total <= 0:
        return None, None
    shares = [n / total for n in nums]
    dom = max(range(5), key=lambda idx: shares[idx]) + 1
    return dom, shares


def _hr_zone(
    avg_hr: float | None,
    lthr: float | None,
    hr_max: float | None,
    raw_data: dict[str, Any],
) -> tuple[int | None, list[float] | None]:
    dom, shares = _zone_from_times(raw_data.get("icu_hr_zone_times"))
    if dom is not None:
        return dom, shares
    if avg_hr is None or avg_hr < 60:
        return None, None
    edges = raw_data.get("icu_hr_zones")
    if isinstance(edges, list) and len(edges) >= 5:
        edge_nums = [_num(e) for e in edges[:5]]
        if all(e is not None and e > 60 for e in edge_nums):
            for idx, edge in enumerate(edge_nums):
                if avg_hr <= edge:  # type: ignore[operator]
                    return idx + 1, None
            return 5, None
    if lthr is not None and lthr >= 110:
        ratio = avg_hr / lthr
        if ratio < 0.81:
            return 1, None
        if ratio < 0.89:
            return 2, None
        if ratio < 0.94:
            return 3, None
        if ratio < 1.00:
            return 4, None
        return 5, None
    if hr_max is not None and hr_max >= 130:
        pct = avg_hr / hr_max
        if pct < 0.68:
            return 1, None
        if pct < 0.78:
            return 2, None
        if pct < 0.86:
            return 3, None
        if pct < 0.92:
            return 4, None
        return 5, None
    # Universal physiological adult runner HR bands when thresholds are absent
    if avg_hr < 135:
        return 1, None
    if avg_hr < 152:
        return 2, None
    if avg_hr < 165:
        return 3, None
    if avg_hr < 176:
        return 4, None
    return 5, None


def _threshold_speed_mps(threshold_pace: float | None, raw_data: dict[str, Any]) -> float | None:
    tp = threshold_pace or _num(raw_data.get("threshold_pace"))
    if tp is None or tp <= 0:
        return None
    # Stored either as m/s (typically 2.0-6.5) or sec/km (typically 150-500)
    return tp if tp < 15.0 else 1000.0 / tp


def _pace_zone(
    avg_speed: float | None,
    threshold_pace: float | None,
    intensity_factor: float | None,
    raw_data: dict[str, Any],
) -> int | None:
    pace_key = "gap_zone_times" if raw_data.get("use_gap_zone_times") else "pace_zone_times"
    dom, _ = _zone_from_times(raw_data.get(pace_key))
    if dom is not None:
        return dom
    t_speed = _threshold_speed_mps(threshold_pace, raw_data)
    if avg_speed is not None and avg_speed > 0.5 and t_speed is not None and t_speed > 0.5:
        ratio = avg_speed / t_speed
        if ratio < 0.74:
            return 1
        if ratio < 0.85:
            return 2
        if ratio < 0.94:
            return 3
        if ratio < 1.03:
            return 4
        return 5
    if intensity_factor is not None and intensity_factor > 0.2:
        if intensity_factor < 0.72:
            return 1
        if intensity_factor < 0.83:
            return 2
        if intensity_factor < 0.92:
            return 3
        if intensity_factor < 1.01:
            return 4
        return 5
    return None


def _format_pace(speed_mps: float | None) -> str | None:
    if speed_mps is None or speed_mps <= 0.4:
        return None
    sec_per_km = round(1000.0 / speed_mps)
    mins = sec_per_km // 60
    secs = sec_per_km % 60
    return f"{mins}'{secs:02d}\""


def _extract_interval_spec(classification: dict[str, Any]) -> str:
    execution = classification.get("execution")
    if not isinstance(execution, dict):
        return ""
    groups = execution.get("work_groups")
    if not isinstance(groups, list) or not groups:
        return ""
    first = groups[0]
    if not isinstance(first, dict):
        return ""
    reps = _num(first.get("repetitions"))
    dist_range = first.get("distance_range_m")
    if reps is None or reps < 2:
        return ""
    reps_i = int(round(reps))
    if isinstance(dist_range, list) and dist_range:
        dist_m = _num(dist_range[0])
        if dist_m and dist_m >= 100:
            rounded_m = int(round(dist_m / 50.0) * 50)
            if rounded_m >= 1000 and rounded_m % 1000 == 0:
                return f" {reps_i}×{rounded_m}m"
            return f" {reps_i}×{rounded_m}m"
    return f" {reps_i}组"


def _is_weekend(start_time: object) -> bool:
    if isinstance(start_time, datetime):
        return start_time.weekday() >= 5
    if isinstance(start_time, str) and len(start_time) >= 10:
        try:
            dt = datetime.fromisoformat(start_time[:10])
            return dt.weekday() >= 5
        except ValueError:
            return False
    return False


def _has_chinese_race_name(raw_name: str | None) -> bool:
    if not raw_name:
        return False
    s = raw_name.strip()
    return any(tok in s for tok in ("马拉松", "半马", "全马", "越野赛", "锦标赛", "公开赛", "挑战赛"))


def build_run_profile(
    row: dict[str, object],
    *,
    classification_raw: object = None,
    threshold_pace: float | None = None,
    lthr: float | None = None,
    hr_max: float | None = None,
) -> dict[str, object]:
    """Compute physiological classification & natural Chinese title for an activity."""
    sport = str(row.get("sport") or "")
    raw_name = str(row.get("name") or "").strip() or None
    distance_m = _num(row.get("distance_m")) or 0.0
    duration_s = _num(row.get("duration_s")) or 0.0
    avg_speed = _num(row.get("avg_speed"))
    avg_hr = _num(row.get("avg_hr"))
    elevation_m = _num(row.get("elevation_gain_m")) or 0.0
    intensity_factor = _num(row.get("intensity_factor"))
    is_race = bool(row.get("is_race"))
    raw_data = _parse_json(row.get("raw_data"))
    cls_doc = _parse_json(classification_raw)
    cls_summary = cls_doc.get("session_classification")
    if not isinstance(cls_summary, dict):
        cls_summary = {}

    def _has_cjk(text: str | None) -> bool:
        return bool(text and any("\u4e00" <= ch <= "\u9fff" for ch in text))

    def _is_generic_cn_or_platform_name(text: str | None) -> bool:
        if not text:
            return True
        s = text.strip()
        if not _has_cjk(s):
            return True
        return any(tok in s for tok in ("Morning", "Afternoon", "Evening", "Lunch", "Night", "Run", "Ride", "Walk", "Workout", "Training"))

    sport_low = sport.lower()
    if _is_strength(sport):
        if _has_cjk(raw_name) and not _is_generic_cn_or_platform_name(raw_name):
            clean_title = raw_name  # type: ignore[assignment]
        elif "yoga" in sport_low:
            clean_title = "瑜伽拉伸"
        elif "pilates" in sport_low:
            clean_title = "普拉提核心"
        elif "hiit" in sport_low or "crossfit" in sport_low:
            clean_title = "高强度间歇训练"
        elif "core" in sport_low:
            clean_title = "核心力量训练"
        else:
            clean_title = "力量训练"
        dur_min = int(round(duration_s / 60.0)) if duration_s > 0 else 0
        hr_part = f"，均心率 {round(avg_hr)} 次/分" if avg_hr else ""
        note = f"完成 {dur_min} 分钟{clean_title}{hr_part}。" if dur_min > 0 else None
        return {
            "display_title": clean_title,
            "session_type": "strength",
            "primary_stimulus": "strength",
            "intensity_tier": "easy",
            "dominant_zone": 1,
            "summary_note": note,
        }

    if not _is_running(sport):
        if _has_cjk(raw_name) and not _is_generic_cn_or_platform_name(raw_name):
            other_title = raw_name  # type: ignore[assignment]
        elif "virtual" in sport_low and ("ride" in sport_low or "cycl" in sport_low or "bike" in sport_low):
            other_title = "室内骑行交叉训练"
        elif "ride" in sport_low or "cycl" in sport_low or "bike" in sport_low:
            other_title = "骑行交叉训练"
        elif "swim" in sport_low:
            other_title = "游泳交叉训练"
        elif "hike" in sport_low:
            other_title = "户外徒步"
        elif "walk" in sport_low:
            other_title = "轻松步行"
        elif "row" in sport_low:
            other_title = "划船机交叉训练"
        elif "elliptical" in sport_low:
            other_title = "椭圆机交叉训练"
        elif "stretch" in sport_low or "mobility" in sport_low:
            other_title = "恢复拉伸"
        else:
            other_title = "交叉训练"
        return {
            "display_title": other_title,
            "session_type": "other",
            "primary_stimulus": "other",
            "intensity_tier": "easy",
            "dominant_zone": 2,
            "summary_note": None,
        }

    # --- Running: strictly physiological Pace + HR + Structure classification ---
    structure = str(cls_summary.get("structure") or "")
    session_type = str(cls_summary.get("session_type") or "")
    stimulus = str(cls_summary.get("primary_stimulus") or "")
    modifiers_raw = cls_summary.get("modifiers")
    modifiers = set(modifiers_raw) if isinstance(modifiers_raw, list) else set()

    hr_z, hr_shares = _hr_zone(avg_hr, lthr, hr_max, raw_data)
    pace_z = _pace_zone(avg_speed, threshold_pace, intensity_factor, raw_data)

    is_intermittent = structure in {"interval", "fartlek", "complex"} or session_type in {
        "interval",
        "repetition",
    }
    if pace_z is not None and hr_z is not None:
        if is_intermittent or duration_s < 1800:
            dom_zone = max(1, min(5, round(pace_z * 0.65 + hr_z * 0.35)))
        else:
            dom_zone = max(1, min(5, round(pace_z * 0.5 + hr_z * 0.5)))
    elif pace_z is not None:
        dom_zone = pace_z
    elif hr_z is not None:
        dom_zone = hr_z
    else:
        dom_zone = 2

    # If HR zone distribution shows >= 35% in Z4+Z5, reflect high cardiovascular strain
    if hr_shares is not None and (hr_shares[3] + hr_shares[4]) >= 0.35 and dom_zone < 4:
        dom_zone = 4
    elif hr_shares is not None and hr_shares[2] >= 0.40 and dom_zone < 3:
        dom_zone = 3

    is_long = "long" in modifiers or distance_m >= 14_000 or duration_s >= 4_800
    is_trail = (
        "trail" in sport.lower()
        or "hill" in modifiers
        or (distance_m >= 3000 and elevation_m >= 180 and (elevation_m / distance_m) >= 0.015)
    )
    is_treadmill = sport.lower() in {"virtual_run", "treadmill_run", "indoor_run"} or "treadmill" in modifiers

    # Derive natural Chinese runner title & intensity tier from physiology
    if is_race:
        intensity_tier = "race"
        if _has_chinese_race_name(raw_name):
            title = raw_name  # type: ignore[assignment]
        elif distance_m >= 40_000:
            title = "全程马拉松比赛"
        elif distance_m >= 20_000:
            title = "半程马拉松比赛"
        elif distance_m >= 9_500:
            title = "10公里比赛"
        elif distance_m >= 4_800:
            title = "5公里比赛"
        else:
            title = "正式比赛"
    elif structure == "interval" or session_type in {"interval", "repetition"}:
        intensity_tier = "hard"
        spec = _extract_interval_spec(cls_doc)
        if dom_zone >= 5 or stimulus == "vo2max":
            title = f"最大摄氧间歇{spec}"
        elif dom_zone == 4 or stimulus == "lactate_threshold":
            title = f"阈值间歇{spec}"
        elif stimulus in {"speed_economy", "neuromuscular"}:
            title = f"速度重复跑{spec}"
        else:
            title = f"间歇跑{spec}"
    elif structure == "fartlek":
        intensity_tier = "hard" if dom_zone >= 4 else "moderate"
        title = "变速跑"
    elif structure == "progression" or "progression" in modifiers or "fast_finish" in modifiers:
        intensity_tier = "hard" if dom_zone >= 4 else "moderate"
        title = "长距离渐加速跑" if is_long else "渐加速跑"
    elif is_trail:
        intensity_tier = "hard" if dom_zone >= 4 else "moderate"
        title = "长距离越野跑" if is_long else "爬坡耐力跑"
    elif is_long:
        if dom_zone <= 2:
            intensity_tier = "easy"
            title = "周末长距离慢跑" if _is_weekend(row.get("start_time")) else "长距离慢跑"
        elif dom_zone == 3:
            intensity_tier = "moderate"
            title = "长距离马拉松配速跑"
        else:
            intensity_tier = "hard"
            title = "高强度长距离跑"
    else:
        # Steady continuous run: classified strictly by fused Pace + HR Dominant Zone
        if dom_zone == 1 or (
            dom_zone == 2
            and duration_s > 0
            and duration_s <= 2_400
            and (
                (lthr and avg_hr and avg_hr / lthr < 0.83)
                or (not lthr and avg_hr and avg_hr < 144)
            )
        ):
            intensity_tier = "recovery"
            title = "轻松恢复跑"
        elif dom_zone == 2:
            intensity_tier = "easy"
            title = "有氧轻松跑" if (0 < duration_s <= 2_700) else "基础有氧跑"
        elif dom_zone == 3:
            intensity_tier = "moderate"
            title = "节奏跑"
        elif dom_zone == 4:
            intensity_tier = "hard"
            title = "乳酸阈值跑"
        else:
            intensity_tier = "hard"
            title = "高强度跑"

    if is_treadmill and not is_race and "室内" not in title:
        title = f"室内{title}"

    # Build a concise, human-readable Chinese runner review note
    pace_str = _format_pace(avg_speed)
    km_str = f"{distance_m / 1000.0:.1f} 公里" if distance_m >= 500 else ""
    zone_desc = _ZONE_LABELS.get(dom_zone, "2区有氧段")
    parts: list[str] = []
    if km_str:
        parts.append(km_str)
    if pace_str:
        parts.append(f"均速 {pace_str}")
    if avg_hr:
        parts.append(f"均心率 {round(avg_hr)} 次/分")
    metric_prefix = "、".join(parts)

    quality = cls_doc.get("quality") if isinstance(cls_doc.get("quality"), dict) else {}
    decoupling = _num(quality.get("aerobic_decoupling_pct"))
    if decoupling is not None and abs(decoupling) < 25:
        drift_clause = (
            f"心率漂移仅 {abs(decoupling):.1f}%，有氧控制很稳"
            if abs(decoupling) < 5.0
            else f"后程心率漂移 {abs(decoupling):.1f}%，注意补水与恢复"
        )
    elif dom_zone <= 2 and is_long:
        drift_clause = f"全程以{zone_desc}为主，耐力基础很扎实"
    elif dom_zone <= 2:
        drift_clause = f"主要落在{zone_desc}，适合巩固有氧与恢复"
    elif dom_zone == 3:
        drift_clause = f"主要落在{zone_desc}，节奏推进扎实"
    else:
        drift_clause = f"主要落在{zone_desc}，高强度刺激充分"

    summary_note = f"{metric_prefix}，{drift_clause}。" if metric_prefix else f"{drift_clause}。"

    resolved_session_type = session_type if session_type and session_type != "unclear" else (
        "race" if is_race else intensity_tier
    )
    resolved_stimulus = stimulus if stimulus and stimulus != "unclear" else intensity_tier

    return {
        "display_title": title,
        "session_type": resolved_session_type,
        "primary_stimulus": resolved_stimulus,
        "intensity_tier": intensity_tier,
        "dominant_zone": dom_zone,
        "summary_note": summary_note,
    }
