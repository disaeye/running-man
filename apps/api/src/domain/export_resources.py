"""Which account resources can be exported, keyed by API name.

Shared vocabulary between the export API (presentation) and the export
queries (infrastructure), so neither layer has to import the other.
"""

from __future__ import annotations

from enum import StrEnum


class AccountExportResourceName(StrEnum):
    ACTIVITIES = "activities"
    ACTIVITY_LAPS = "activity_laps"
    CALENDAR_EVENTS = "calendar_events"
    DERIVED_METRICS = "derived_metrics"
    FTP_HISTORY = "ftp_history"
    GEAR = "gear"
    GOALS = "goals"
    HEALTH = "health"
    INTEGRATIONS = "integrations"
    NOTIFICATIONS = "notifications"
    SHARES = "shares"
    STRENGTH = "strength"
    SYNC_RUNS = "sync_runs"
    SESSION_CLASSIFICATIONS = "session_classifications"
    ACTIVITY_INTERVALS = "activity_intervals"
    WORKOUT_TEMPLATES = "workout_templates"
    ATHLETE_THRESHOLDS = "athlete_thresholds"
    ZONE_SCHEME = "zone_scheme"
    ZONE_OVERRIDES = "zone_overrides"
    PLAN_REVISIONS = "plan_revisions"
    TRAINING_PHASES = "training_phases"
    PLAN_ADJUSTMENTS = "plan_adjustments"
    RACE_RESULTS = "race_results"
    SOURCE_RECORDS = "source_records"
    WORKOUT_EXERCISES = "workout_exercises"
    ACTIVITY_STREAMS = "activity_streams"
