"""Scheduling rules for automatic sync.

The settings screen has always offered ``auto_sync`` and ``sync_frequency``, and
nothing ever read them — so an athlete could choose "hourly" and the app would
still only update when they pressed the button. These tests pin the decision
that the timer now makes: who is due, and who is deliberately skipped.

The reason a given athlete was skipped matters as much as the sync itself,
because "why is my dashboard stale" is answered by that list.
"""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import psycopg
import pytest

from application.integrations.scheduler import (
    DUE_TOLERANCE,
    FREQUENCY_INTERVALS,
    SyncTarget,
    is_due,
    run_due_syncs,
)

NOW = datetime(2026, 9, 11, 12, 0, tzinfo=UTC)


class TestIsDue:
    def test_an_athlete_who_never_synced_is_due_immediately(self) -> None:
        # Waiting a full interval after connecting would leave the app empty
        # for a day, which reads as "broken" rather than "new".
        assert is_due("daily", None, NOW) is True
        assert is_due("hourly", None, NOW) is True

    def test_hourly_becomes_due_after_an_hour(self) -> None:
        assert is_due("hourly", NOW - timedelta(hours=1), NOW) is True
        assert is_due("hourly", NOW - timedelta(hours=3), NOW) is True

    def test_hourly_is_not_due_before_the_interval(self) -> None:
        assert is_due("hourly", NOW - timedelta(minutes=20), NOW) is False

    def test_daily_becomes_due_after_a_day(self) -> None:
        assert is_due("daily", NOW - timedelta(days=1), NOW) is True
        assert is_due("daily", NOW - timedelta(hours=6), NOW) is False

    def test_tolerance_absorbs_a_timer_firing_slightly_early(self) -> None:
        # A 30-minute timer that fires at :55 would otherwise skip a whole
        # hourly cycle for that athlete.
        just_short = NOW - (FREQUENCY_INTERVALS["hourly"] - DUE_TOLERANCE / 2)
        assert is_due("hourly", just_short, NOW) is True

    def test_tolerance_does_not_swallow_a_meaningful_gap(self) -> None:
        clearly_short = NOW - (FREQUENCY_INTERVALS["hourly"] - DUE_TOLERANCE * 3)
        assert is_due("hourly", clearly_short, NOW) is False

    def test_manual_never_becomes_due(self) -> None:
        """``manual`` means "only when I ask", which is the setting's point."""
        assert is_due("manual", NOW - timedelta(days=30), NOW) is False
        assert is_due("manual", None, NOW) is False

    def test_an_unknown_frequency_never_becomes_due(self) -> None:
        # Rather than guessing an interval, refuse: a typo in a stored setting
        # must not turn into unexpected background traffic.
        assert is_due("fortnightly", NOW - timedelta(days=30), NOW) is False

    def test_a_future_last_sync_does_not_block_forever(self) -> None:
        # Clock skew or bad data must not disable an athlete's sync permanently.
        assert is_due("daily", NOW + timedelta(days=2), NOW) is True

    def test_a_naive_timestamp_is_treated_as_utc(self) -> None:
        # Stored values are timestamptz, but a naive one must not raise.
        naive = datetime(2026, 9, 9, 12, 0)
        assert is_due("daily", naive, NOW) is True


class TestFrequencyIntervals:
    def test_manual_is_absent_by_design(self) -> None:
        assert "manual" not in FREQUENCY_INTERVALS

    def test_the_ui_offers_only_defined_frequencies(self) -> None:
        # The frontend's SyncFrequency union lists hourly/daily/manual; every
        # value it can send must map to a defined interval or be manual.
        for frequency in ("hourly", "daily"):
            assert frequency in FREQUENCY_INTERVALS


class TestRunDueSyncs:
    @pytest.mark.no_db
    async def test_scans_notifications_and_continues_after_unique_violation(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        athlete_one = uuid4()
        athlete_two = uuid4()
        targets = [
            SyncTarget(athlete_one, "intervals_icu", {"api_key": "k1"}, "hourly"),
            SyncTarget(athlete_two, "intervals_icu", {"api_key": "k2"}, "daily"),
        ]
        fake_pool = MagicMock()
        fake_cm = AsyncMock()
        fake_conn = MagicMock()
        fake_cm.__aenter__.return_value = fake_conn
        fake_pool.connection.return_value = fake_cm

        monkeypatch.setattr("application.integrations.scheduler.open_pool", AsyncMock())
        monkeypatch.setattr("application.integrations.scheduler.get_pool", lambda: fake_pool)
        sweep = AsyncMock(return_value=[])
        monkeypatch.setattr("application.integrations.scheduler.SyncJobRepo.sweep_stale", sweep)
        monkeypatch.setattr(
            "application.integrations.scheduler.collect_targets",
            AsyncMock(return_value=(targets, ["intervals_icu:manual"])),
        )

        async def fake_create_sync_job(athlete_id: object, *_args: object) -> dict[str, object]:
            if athlete_id == athlete_one:
                raise psycopg.errors.UniqueViolation("duplicate active job")
            return {"id": str(uuid4())}

        monkeypatch.setattr(
            "application.integrations.scheduler.create_sync_job", fake_create_sync_job
        )
        run_sync = AsyncMock(return_value=MagicMock(status="success"))
        monkeypatch.setattr("application.integrations.scheduler.run_sync_job", run_sync)
        scan_mock = AsyncMock(return_value={"athletes_scanned": 2, "notifications_generated": 3})
        monkeypatch.setattr("application.integrations.scheduler.scan_all_athletes", scan_mock)

        report = await run_due_syncs(NOW)

        sweep.assert_awaited_once_with()
        assert report.considered == 3
        assert report.due == 2
        assert report.synced == 2
        assert report.failed == 0
        assert report.notifications_generated == 3
        assert "notifications=3" in report.summary()
        run_sync.assert_awaited_once()
        scan_mock.assert_awaited_once_with(fake_conn)
