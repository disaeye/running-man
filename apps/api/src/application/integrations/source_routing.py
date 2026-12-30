"""Per-domain data source abstraction and conflict-free merge rules.

Athletes commonly connect multiple overlapping data sources (e.g. Intervals.icu
for training activities + PMC, and Android Health Connect for chronological
sleep stage timelines, HRV, and resting HR). This module defines the canonical
data domains and deterministic precedence rules so a secondary source can fill
missing fields without ever clobbering the athlete's chosen primary source.
"""

from __future__ import annotations

from typing import Literal

DataDomain = Literal["activities", "sleep", "recovery", "body"]
SourceChoice = Literal["auto", "intervals_icu", "health_connect"]
ConcreteSource = Literal["intervals_icu", "health_connect"]

VALID_SOURCES: frozenset[str] = frozenset({"auto", "intervals_icu", "health_connect"})

DEFAULT_SOURCE_PREFERENCES: dict[DataDomain, SourceChoice] = {
    "activities": "intervals_icu",
    "sleep": "auto",
    "recovery": "auto",
    "body": "auto",
}


def normalize_source_preferences(raw: object) -> dict[DataDomain, SourceChoice]:
    """Return a complete, validated per-domain source routing map."""
    prefs: dict[DataDomain, SourceChoice] = dict(DEFAULT_SOURCE_PREFERENCES)
    if not isinstance(raw, dict):
        return prefs
    for domain in ("activities", "sleep", "recovery", "body"):
        val = raw.get(domain)
        if isinstance(val, str) and val in VALID_SOURCES:
            if domain == "activities" and val == "health_connect":
                # Activities ingestion from Health Connect is not enabled yet; keep safe fallback.
                prefs[domain] = "intervals_icu"
            else:
                prefs[domain] = val  # type: ignore[assignment]
    return prefs


def should_primary_overwrite(
    domain: DataDomain,
    incoming_source: ConcreteSource,
    existing_source: str | None,
    preferences: dict[DataDomain, SourceChoice],
) -> bool:
    """Return True if ``incoming_source`` should overwrite non-null fields for ``domain``.

    When False, the caller must only fill NULL fields (non-destructive fallback).
    """
    preferred = preferences.get(domain, "auto")
    if preferred == incoming_source:
        return True
    if existing_source is None or existing_source == incoming_source:
        return True
    if preferred == "auto":
        # In auto mode, Health Connect wins for sleep because it carries
        # chronological sleep-stage timelines (start/end per segment).
        if domain == "sleep" and incoming_source == "health_connect":
            return True
        if domain == "sleep" and existing_source == "health_connect":
            return False
        # For recovery/body in auto mode, allow latest sync to update cleanly.
        return True
    # Existing source matches the athlete's explicit primary preference -> protect it.
    return existing_source != preferred
