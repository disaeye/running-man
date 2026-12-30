"""Dual-window HRV trend and External-Load x Internal-Physiology cross-diagnosis."""

from __future__ import annotations

from datetime import date, timedelta
from statistics import mean, pstdev
from typing import Final

LONG_BASELINE_DAYS: Final = 60
SHORT_TREND_DAYS: Final = 7
MIN_LONG_SAMPLES: Final = 10
MIN_SHORT_SAMPLES: Final = 3
SWC_SD_MULTIPLIER: Final = 0.75
MIN_SWC_MS: Final = 2.5


def compute_hrv_trend(
    target_day: date,
    hrv_by_day: dict[date, float],
    latest_hrv: float | None,
) -> dict[str, object] | None:
    """Compare 7-day rolling HRV mean against the athlete's 60-day normal corridor."""
    if latest_hrv is None or latest_hrv <= 0:
        return None
    short_start = target_day - timedelta(days=SHORT_TREND_DAYS - 1)
    short_vals = [v for d, v in hrv_by_day.items() if short_start <= d <= target_day and v > 0]
    avg_7d = mean(short_vals) if short_vals else latest_hrv

    long_start = target_day - timedelta(days=LONG_BASELINE_DAYS)
    long_vals = [v for d, v in hrv_by_day.items() if long_start <= d < target_day and v > 0]
    if len(long_vals) < MIN_LONG_SAMPLES:
        return {
            "avg_7d": round(avg_7d, 1),
            "baseline_60d": None,
            "band_low": None,
            "band_high": None,
            "status": "building",
            "score": None,
        }

    baseline_60d = mean(long_vals)
    spread = max(MIN_SWC_MS, pstdev(long_vals) * SWC_SD_MULTIPLIER)
    band_low = max(1.0, baseline_60d - spread)
    band_high = baseline_60d + spread

    if len(short_vals) >= MIN_SHORT_SAMPLES:
        trend_score = _corridor_score(avg_7d, baseline_60d, spread)
        acute_score = _corridor_score(latest_hrv, baseline_60d, spread)
        blended = round(0.70 * trend_score + 0.30 * acute_score)
    else:
        blended = round(_corridor_score(latest_hrv, baseline_60d, spread))

    status = (
        "below"
        if avg_7d < band_low
        else "above"
        if avg_7d > band_high
        else "balanced"
    )
    return {
        "avg_7d": round(avg_7d, 1),
        "baseline_60d": round(baseline_60d, 1),
        "band_low": round(band_low, 1),
        "band_high": round(band_high, 1),
        "status": status,
        "score": max(0, min(100, blended)),
    }


def _corridor_score(value: float, baseline: float, spread: float) -> float:
    """Map z-like offset from 60d corridor to 0-100 readiness score."""
    z = (value - baseline) / max(spread, 1.0)
    if z >= 0.5:
        return 100.0
    if z >= -0.2:
        return 85.0 + (z + 0.2) / 0.7 * 15.0
    if z >= -1.0:
        return 58.0 + (z + 1.0) / 0.8 * 27.0
    if z >= -2.0:
        return 25.0 + (z + 2.0) * 33.0
    return max(5.0, 25.0 + (z + 2.0) * 15.0)


def compute_cross_diagnosis(
    factor_scores: dict[str, int],
    active_weights: dict[str, float],
    hrv_trend: dict[str, object] | None,
) -> dict[str, str]:
    """Synthesize External Load (TSB + ATL ramp) x Internal Physiology (HRV/RHR/Sleep)."""
    load_keys = [k for k in ("tsb", "atl_velocity") if active_weights.get(k, 0.0) > 0]
    physio_keys = [k for k in ("hrv", "resting_hr", "sleep") if active_weights.get(k, 0.0) > 0]

    load_avg = (
        sum(factor_scores[k] * active_weights[k] for k in load_keys)
        / sum(active_weights[k] for k in load_keys)
        if load_keys
        else None
    )
    physio_avg = (
        sum(factor_scores[k] * active_weights[k] for k in physio_keys)
        / sum(active_weights[k] for k in physio_keys)
        if physio_keys
        else None
    )

    hrv_suppressed = hrv_trend is not None and hrv_trend.get("status") == "below"
    load_state = (
        "unknown"
        if load_avg is None
        else "high"
        if load_avg < 55
        else "low"
        if load_avg >= 78
        else "balanced"
    )
    physio_state = (
        "unknown"
        if physio_avg is None
        else "suppressed"
        if (physio_avg < 60 or (hrv_suppressed and physio_avg < 72))
        else "optimal"
        if physio_avg >= 78
        else "normal"
    )

    if load_state == "high" and physio_state == "suppressed":
        return {
            "code": "functional_overreaching",
            "label": "真实过劳积累",
            "summary": "近期训练负荷偏高，且 HRV/恢复指标同步承压，建议主动减量或降强度。",
            "load_state": load_state,
            "physio_state": physio_state,
        }
    if load_state == "high" and physio_state in ("optimal", "normal"):
        return {
            "code": "productive_overload",
            "label": "良性超量负荷",
            "summary": "训练负荷较高但 HRV 与生理恢复稳在基线内，身体适应良好，可按计划推进。",
            "load_state": load_state,
            "physio_state": physio_state,
        }
    if load_state in ("low", "balanced") and physio_state == "suppressed":
        return {
            "code": "non_training_stress",
            "label": "隐性压力疲劳",
            "summary": "近期跑量负荷并不高，但 HRV/静息心率或睡眠明显承压，优先恢复而非硬补课表。",
            "load_state": load_state,
            "physio_state": physio_state,
        }
    if load_state in ("low", "balanced") and physio_state == "optimal":
        return {
            "code": "peak_ready",
            "label": "状态饱满",
            "summary": "训练负荷可控且自主神经恢复充沛，适合安排高质量强度课或比赛。",
            "load_state": load_state,
            "physio_state": physio_state,
        }
    return {
        "code": "steady_build",
        "label": "状态平稳",
        "summary": "训练负荷与生理恢复节奏基本匹配，按既定计划稳步推进即可。",
        "load_state": load_state,
        "physio_state": physio_state,
    }
