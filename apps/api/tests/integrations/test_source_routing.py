"""Unit tests for per-domain primary data source routing."""

from __future__ import annotations

import pytest

from domain.integrations.source_routing import (
    DEFAULT_SOURCE_PREFERENCES,
    normalize_source_preferences,
    should_primary_overwrite,
)

pytestmark = pytest.mark.no_db


def test_normalize_source_preferences_defaults_and_validation() -> None:
    assert normalize_source_preferences(None) == DEFAULT_SOURCE_PREFERENCES
    cleaned = normalize_source_preferences(
        {
            "sleep": "health_connect",
            "recovery": "intervals_icu",
            "body": "unknown_source",
            "activities": "health_connect",  # not allowed for activities
            "bogus": "health_connect",
        }
    )
    assert cleaned == {
        "activities": "intervals_icu",
        "sleep": "health_connect",
        "recovery": "intervals_icu",
        "body": "auto",
    }


def test_auto_mode_prefers_health_connect_for_sleep() -> None:
    prefs = DEFAULT_SOURCE_PREFERENCES
    assert should_primary_overwrite("sleep", "health_connect", "intervals_icu", prefs) is True
    assert should_primary_overwrite("sleep", "intervals_icu", "health_connect", prefs) is False
    assert should_primary_overwrite("sleep", "intervals_icu", None, prefs) is True


def test_explicit_primary_is_protected_against_secondary_overwrite() -> None:
    prefs = normalize_source_preferences({"sleep": "intervals_icu", "body": "health_connect"})
    assert should_primary_overwrite("sleep", "health_connect", "intervals_icu", prefs) is False
    assert should_primary_overwrite("sleep", "intervals_icu", "health_connect", prefs) is True
    assert should_primary_overwrite("body", "intervals_icu", "health_connect", prefs) is False
    assert should_primary_overwrite("body", "health_connect", "intervals_icu", prefs) is True
