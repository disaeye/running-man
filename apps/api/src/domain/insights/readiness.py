from datetime import date, datetime, timedelta
from decimal import Decimal
from statistics import mean
from typing import Final

from domain.insights.readiness_diagnosis import compute_cross_diagnosis, compute_hrv_trend
from domain.insights.wellness_window import baseline_days, latest_day_for, observation_day
from domain.load.constants import (
    READINESS_WEIGHT_ATL_VELOCITY,
    READINESS_WEIGHT_HRV,
    READINESS_WEIGHT_RHR,
    READINESS_WEIGHT_SLEEP,
    READINESS_WEIGHT_TSB,
)

# Wellness fields readiness reads; a row counts as an observation when any is set.
_WELLNESS_KEYS: Final = ("sleep_secs", "resting_hr", "hrv")

# How stale a daily load row may be and still describe the target day. The PMC
# series is written by a recompute job, so it can trail the target date.
LOAD_WINDOW_DAYS: Final = 3

Factor = dict[str, str | int]
Row = dict[str, object]
Readiness = dict[str, object]
Recommendation = dict[str, object]


def compute_readiness(target_day: date, wellness: list[Row], loads: list[Row]) -> Readiness:
    """Readiness for ``target_day``.

    A factor with no measurement contributes nothing — neither a score nor a
    weight. Filling missing factors with 50 and keeping their weight compressed
    every outcome towards the middle.

    HRV uses a dual-window 7-day rolling mean vs 60-day personal corridor when
    sufficient history exists, falling back gracefully to 7-day baseline on
    short histories.
    """
    by_day = {_as_date(row["day"]): row for row in wellness}
    load_by_day = {_as_date(row["day"]): row for row in loads}
    observed_days = tuple(
        day
        for day, row in by_day.items()
        if any(_num(row, key) is not None for key in _WELLNESS_KEYS)
    )
    day = observation_day(target_day, observed_days)
    hrv_factor, hrv_weight, hrv_trend = _hrv_factor(target_day, by_day)
    scored = [
        _sleep_factor(target_day, by_day),
        _rhr_factor(target_day, by_day),
        _tsb_factor(target_day, load_by_day),
        _atl_velocity_factor(target_day, load_by_day),
        (hrv_factor, hrv_weight),
    ]
    factors = [factor for factor, _weight in scored]
    weights = [weight for _factor, weight in scored]
    score = _weighted_score(factors, weights)
    level, max_intensity, recommendation = _readiness_band(score)
    factor_scores = {str(f["name"]): int(f["score"]) for f in factors}
    active_weights = {
        str(f["name"]): w for f, w in zip(factors, weights, strict=True)
    }
    diagnosis = compute_cross_diagnosis(factor_scores, active_weights, hrv_trend)
    public_hrv_trend = (
        {k: v for k, v in hrv_trend.items() if k != "score"}
        if hrv_trend is not None
        else None
    )
    return {
        "score": score,
        "level": level,
        "factors": [_public_factor(factor) for factor in factors[:5]],
        "recommendation": recommendation,
        "max_intensity": max_intensity,
        "data_sufficient": any(weight > 0.0 for weight in weights),
        "observed_on": day,
        "readings": _readings(target_day, day, by_day),
        "diagnosis": diagnosis,
        "hrv_trend": public_hrv_trend,
    }


def _readings(target_day: date, day: date | None, by_day: dict[date, Row]) -> dict[str, object]:
    """The wellness readings of the day, with their seven-day baseline."""
    _ = day
    readings: dict[str, object] = {}
    for key, unit in (("hrv", "ms"), ("resting_hr", "bpm"), ("sleep_secs", "s")):
        measured_days = tuple(
            day_key for day_key, row in by_day.items() if _num(row, key) is not None
        )
        observed = latest_day_for(target_day, measured_days)
        if observed is None:
            continue
        value = _num(by_day.get(observed), key)
        if value is None:
            continue
        baseline = _baseline(target_day, by_day, key)
        entry: dict[str, object] = {
            "value": value,
            "unit": unit,
            "observed_on": observed,
        }
        if baseline is not None:
            entry["baseline"] = round(baseline, 1)
            entry["delta"] = round(value - baseline, 1)
        readings[key] = entry
    return readings


def _baseline(target_day: date, by_day: dict[date, Row], key: str) -> float | None:
    """The seven-day mean of one wellness reading."""
    history = [_num(by_day.get(day), key) for day in baseline_days(target_day, tuple(by_day))]
    return _avg([value for value in history if value is not None])


def _metric_value(target_day: date, by_day: dict[date, Row], key: str) -> float | None:
    """The most recent measurement of one metric within the allowed age window."""
    measured_days = tuple(
        day_key for day_key, row in by_day.items() if _num(row, key) is not None
    )
    observed = latest_day_for(target_day, measured_days)
    return _num(by_day.get(observed), key) if observed is not None else None


def _sleep_factor(target_day: date, by_day: dict[date, Row]) -> tuple[Factor, float]:
    sleep_secs = _metric_value(target_day, by_day, "sleep_secs")
    baseline = _baseline(target_day, by_day, "sleep_secs")
    if sleep_secs is None or baseline is None:
        return _factor("sleep", 50, "neutral", "睡眠数据不足"), 0.0
    hours = sleep_secs / 3600.0
    ratio = sleep_secs / max(baseline, 1)
    rel_score = _clamp(round(50 + (ratio - 0.85) * 160))
    # Absolute physiological sleep ceiling: chronically short sleep (e.g. 4.9h vs 4.8h 7d avg)
    # must never be scored as positive recovery merely because it matches a fatigued baseline.
    if hours < 5.0:
        cap = round(20 + max(hours - 3.0, 0.0) / 2.0 * 24)
        score = min(rel_score, cap)
    elif hours < 6.0:
        cap = round(45 + (hours - 5.0) * 17)
        score = min(rel_score, cap)
    elif hours < 6.8:
        cap = round(62 + (hours - 6.0) / 0.8 * 16)
        score = min(rel_score, cap)
    else:
        score = rel_score
    return (
        _factor(
            "sleep",
            score,
            _impact(score),
            f"睡眠 {hours:.1f}h，7日均值 {baseline / 3600:.1f}h",
        ),
        READINESS_WEIGHT_SLEEP,
    )


def _rhr_factor(target_day: date, by_day: dict[date, Row]) -> tuple[Factor, float]:
    rhr = _metric_value(target_day, by_day, "resting_hr")
    baseline = _baseline(target_day, by_day, "resting_hr")
    if rhr is None or baseline is None:
        return _factor("resting_hr", 50, "neutral", "静息心率数据不足"), 0.0
    delta = rhr - baseline
    score = _clamp(round(85 - max(delta, -5) * 7))
    return (
        _factor(
            "resting_hr",
            score,
            _impact(score),
            f"静息心率 {rhr:.0f}，较7日均值 {delta:+.0f}",
        ),
        READINESS_WEIGHT_RHR,
    )


def _tsb_factor(target_day: date, load_by_day: dict[date, Row]) -> tuple[Factor, float]:
    """TSB at the start of ``target_day``: the previous day's closing value."""
    entry_day = observation_day(
        target_day - timedelta(days=1),
        tuple(load_by_day),
        max_age_days=LOAD_WINDOW_DAYS,
    )
    tsb = _num(load_by_day.get(entry_day), "tsb") if entry_day is not None else None
    if tsb is None:
        return _factor("tsb", 50, "neutral", "TSB 数据不足"), 0.0
    score = _clamp(round(80 + tsb * 2 if tsb >= 0 else 80 + tsb * 3))
    return _factor("tsb", score, _impact(score), f"TSB {tsb:+.1f}"), READINESS_WEIGHT_TSB


def _atl_velocity_factor(target_day: date, loads: dict[date, Row]) -> tuple[Factor, float]:
    """Seven-day change in ATL, measured to the start of the target day."""
    latest = observation_day(
        target_day - timedelta(days=1), tuple(loads), max_age_days=LOAD_WINDOW_DAYS
    )
    today = _num(loads.get(latest), "atl") if latest is not None else None
    week_ago = _num(loads.get(latest - timedelta(days=7)), "atl") if latest is not None else None
    if today is None or week_ago is None:
        return _factor("atl_velocity", 50, "neutral", "ATL 变化数据不足"), 0.0
    velocity = today - week_ago
    score = _clamp(round(85 - max(velocity, 0) * 3 + min(velocity, 0)))
    return (
        _factor("atl_velocity", score, _impact(score), f"ATL 7日变化 {velocity:+.1f}"),
        READINESS_WEIGHT_ATL_VELOCITY,
    )


def _hrv_factor(
    target_day: date, by_day: dict[date, Row]
) -> tuple[Factor, float, dict[str, object] | None]:
    hrv = _metric_value(target_day, by_day, "hrv")
    hrv_by_day = {
        d: val
        for d, row in by_day.items()
        if (val := _num(row, "hrv")) is not None and val > 0
    }
    trend = compute_hrv_trend(target_day, hrv_by_day, hrv)
    if trend is not None and isinstance(trend.get("score"), int):
        score = int(trend["score"])
        status_txt = (
            "低于基线"
            if trend["status"] == "below"
            else "高于基线"
            if trend["status"] == "above"
            else "正常带内"
        )
        detail = (
            f"7日均值 {trend['avg_7d']}ms（60日正常带 "
            f"{trend['band_low']}–{trend['band_high']}ms，{status_txt}）"
        )
        return _factor("hrv", score, _impact(score), detail), READINESS_WEIGHT_HRV, trend

    baseline = _baseline(target_day, by_day, "hrv")
    if hrv is None or baseline is None:
        return _factor("hrv", 50, "neutral", "HRV 数据不足"), 0.0, trend
    score = round(_compute_hrv_score(hrv, baseline))
    return (
        _factor("hrv", score, _impact(score), f"HRV {hrv:.0f}，7日均值 {baseline:.0f}"),
        READINESS_WEIGHT_HRV,
        trend,
    )


def _compute_hrv_score(today_hrv: float, baseline_hrv: float) -> float:
    if today_hrv <= 0 or baseline_hrv <= 0:
        return 50.0
    ratio = today_hrv / baseline_hrv
    if ratio >= 1.03:
        return 100.0
    if ratio >= 1.0:
        return _clamp(90.0 + (ratio - 1.0) / 0.03 * 10.0)
    if ratio >= 0.9:
        return _clamp(40.0 + (ratio - 0.9) / 0.1 * 50.0)
    if ratio >= 0.8:
        return _clamp(20.0 + (ratio - 0.8) / 0.1 * 20.0)
    return _clamp(ratio / 0.8 * 20.0)


def _readiness_band(score: int) -> tuple[str, str, str]:
    from domain.insights.recommendation import band_for_score  # noqa: PLC0415

    band = band_for_score(score)
    return str(band["level"]), str(band["max_intensity"]), str(band["recommendation"])


def _factor(name: str, score: int, impact: str, detail: str) -> Factor:
    return {"name": name, "score": _clamp(score), "impact": impact, "detail": detail}


def _public_factor(factor: Factor) -> dict[str, object]:
    return {
        "name": str(factor["name"]),
        "impact": str(factor["impact"]),
        "detail": str(factor["detail"]),
        "score": int(factor["score"]),
    }


def _weighted_score(factors: list[Factor], weights: list[float]) -> int:
    total_weight = sum(weights)
    if total_weight <= 0:
        return 50
    total = sum(
        int(factor["score"]) * weight for factor, weight in zip(factors, weights, strict=True)
    )
    return _clamp(round(total / total_weight))


def _impact(score: int) -> str:
    return "positive" if score >= 70 else "negative" if score < 45 else "neutral"


def _avg(values: list[float]) -> float | None:
    return mean(values) if values else None


def _num(row: Row | None, key: str) -> float | None:
    value = None if row is None else row.get(key)
    if value is None:
        return None
    return float(value) if isinstance(value, int | float | Decimal | str) else None


def _as_date(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _clamp(value: float | int) -> int:
    return max(0, min(100, int(value)))
