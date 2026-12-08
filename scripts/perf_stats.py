"""Common reporting for isolated performance probes (milliseconds)."""

from collections.abc import Sequence
from math import ceil
from statistics import median

# A percentile from fewer samples than this is noise, so it is withheld.
_MIN_SAMPLES_FOR_P95 = 100
_MIN_SAMPLES_FOR_P99 = 500


def _percentile(ordered: Sequence[float], ratio: float) -> float:
    return round(ordered[ceil(ratio * len(ordered)) - 1], 3)


def timing_summary(samples: Sequence[float]) -> dict[str, int | float | None]:
    ordered = sorted(samples)
    count = len(ordered)
    return {
        "samples": count,
        "p50_ms": round(median(ordered), 3) if count else None,
        "p95_ms": _percentile(ordered, 0.95) if count >= _MIN_SAMPLES_FOR_P95 else None,
        "p99_ms": _percentile(ordered, 0.99) if count >= _MIN_SAMPLES_FOR_P99 else None,
        "max_ms": round(ordered[-1], 3) if count else None,
    }
