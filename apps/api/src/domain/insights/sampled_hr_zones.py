"""Zone distribution for time covered by adjacent heart-rate readings."""

from collections.abc import Mapping, Sequence
from datetime import datetime
from math import isfinite

from domain.insights.zones import ActivityDistribution, Zone, empty_by_zone, zone_for_value
from domain.time import local_day


def sampled_hr_distribution(
    start_time: datetime,
    seconds_by_bpm: Mapping[float, float],
    zones: Sequence[Zone],
    timezone: str | None,
) -> ActivityDistribution | None:
    """Bucket only observed interval seconds; do not estimate from a summary."""
    by_zone = empty_by_zone()
    for bpm, seconds in seconds_by_bpm.items():
        if not isfinite(bpm) or bpm <= 0 or not isfinite(seconds) or seconds <= 0:
            continue
        zone = zone_for_value(bpm, zones)
        if zone is not None:
            by_zone[f"z{zone}"] += seconds / 60
    if not any(by_zone.values()):
        return None
    return ActivityDistribution(local_day(start_time, timezone), by_zone, "heart_rate")
