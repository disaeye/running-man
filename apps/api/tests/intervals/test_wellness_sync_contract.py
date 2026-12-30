from __future__ import annotations

import json
from collections.abc import Iterator
from contextlib import contextmanager

import pytest

from infrastructure.integrations.intervals.wellness_sync import sync_wellness

pytestmark = pytest.mark.no_db


class FakeIntervalsClient:
    def __init__(self, records: list[dict[str, object]] | None = None) -> None:
        self._records = records

    async def get_wellness(
        self, athlete_id: str, oldest: str, newest: str
    ) -> list[dict[str, object]]:
        assert (athlete_id, oldest, newest) == ("athlete-1", "2026-06-17", "2026-06-17")
        if self._records is not None:
            return self._records
        return [
            {
                "id": "2026-06-17",
                "readiness": 93,
                "restingHR": 44,
                "hrv": 61.5,
                "hrvSDNN": 70.2,
                "vo2max": 52.1,
                "steps": 11234,
                "sleepSecs": 26100,
                "sleepScore": 81,
                "sleepQuality": 3,
                "avgSleepingHR": 43,
                "DeepSleep": 4980,
                "REMSleep": 6900,
                "LightSleep": 14220,
                "AwakeTime": 600,
                "TemperatureDeviation": -0.15,
                "ActiveEnergy": 680,
                "RestingEnergy": 1620,
                "FloorsClimbed": 12,
                "comments": "Slept well after easy run",
                "spO2": 97,
                "respiration": 14.5,
                "systolic": 118,
                "diastolic": 74,
                "kcalConsumed": 2250,
                "carbs": 300.5,
                "protein": 105.2,
                "fat": 78.4,
                "hydration": 2,
                "bodyFat": 17.1,
                "fatigue": 2,
                "soreness": 1,
                "stress": 2,
                "mood": 3,
                "motivation": 3,
                "injury": 1,
                "HuaweiBodyBattery": 88,
            }
        ]


class FakeCursor:
    def __init__(self) -> None:
        self.query: str = ""
        self.params: tuple[object, ...] = ()
        self._last_query: str = ""
        self.rowcount = 1

    def execute(self, query: str, params: tuple[object, ...] = ()) -> None:
        self._last_query = query
        if "INSERT INTO health_wellness" in query:
            self.query = query
            self.params = params

    def fetchone(self) -> tuple[object]:
        if "transaction_isolation" in self._last_query:
            return ("read committed",)
        return (1,)


class FakeConnection:
    autocommit = False

    def __init__(self) -> None:
        self.cursor_instance = FakeCursor()

    @contextmanager
    def cursor(self) -> Iterator[FakeCursor]:
        yield self.cursor_instance


async def test_sync_wellness_persists_source_readiness_sleep_stages_and_custom_fields() -> None:
    connection = FakeConnection()

    upserted = await sync_wellness(
        "athlete-1", FakeIntervalsClient(), connection, "2026-06-17", "2026-06-17"
    )

    assert upserted == 1
    query = connection.cursor_instance.query
    params = connection.cursor_instance.params
    columns = [
        column.strip()
        for column in query.split("(", 2)[1].split(")")[0].split(",")
    ]
    for column in (
        "hrv_sdnn",
        "sleep_quality",
        "avg_sleeping_hr",
        "deep_sleep_s",
        "rem_sleep_s",
        "light_sleep_s",
        "awake_sleep_s",
        "skin_temp_deviation",
        "active_kcal",
        "resting_kcal",
        "floors_climbed",
        "comments",
        "custom_fields",
        "spo2",
        "respiration_rate",
        "systolic_bp",
        "diastolic_bp",
        "kcal_consumed",
        "carbs_g",
        "protein_g",
        "fat_g",
        "hydration",
        "body_fat_pct",
        "injury_status",
        "menstrual_phase",
        "readiness",
    ):
        assert column in columns
    assert params[columns.index("readiness")] == 93
    assert params[columns.index("spo2")] == 97
    assert params[columns.index("injury_status")] == 1
    assert params[columns.index("hydration")] == 2
    assert params[columns.index("carbs_g")] == 300.5
    assert params[columns.index("hrv_sdnn")] == 70.2
    assert params[columns.index("sleep_quality")] == 3
    assert params[columns.index("deep_sleep_s")] == 4980
    assert params[columns.index("rem_sleep_s")] == 6900
    assert params[columns.index("light_sleep_s")] == 14220
    assert params[columns.index("awake_sleep_s")] == 600
    assert params[columns.index("skin_temp_deviation")] == -0.15
    assert params[columns.index("active_kcal")] == 680
    assert params[columns.index("resting_kcal")] == 1620
    assert params[columns.index("floors_climbed")] == 12
    assert params[columns.index("comments")] == "Slept well after easy run"
    raw_custom = params[columns.index("custom_fields")]
    assert isinstance(raw_custom, str)
    assert json.loads(raw_custom) == {"HuaweiBodyBattery": 88}


async def test_sync_wellness_converts_minute_sleep_stages_to_seconds() -> None:
    connection = FakeConnection()
    client = FakeIntervalsClient(
        [
            {
                "id": "2026-06-17",
                "sleepSecs": 27000,  # 7.5 hours
                "DeepSleep": 90,  # 90 minutes -> 5400 s
                "RemSleep": 105,  # 105 minutes -> 6300 s
                "LightSleep": 255,  # 255 minutes -> 15300 s
            }
        ]
    )

    await sync_wellness("athlete-1", client, connection, "2026-06-17", "2026-06-17")
    query = connection.cursor_instance.query
    params = connection.cursor_instance.params
    columns = [c.strip() for c in query.split("(", 2)[1].split(")")[0].split(",")]
    assert params[columns.index("deep_sleep_s")] == 5400
    assert params[columns.index("rem_sleep_s")] == 6300
    assert params[columns.index("light_sleep_s")] == 15300


async def test_sync_wellness_matches_prefixed_or_underscored_sleep_stage_keys() -> None:
    connection = FakeConnection()
    client = FakeIntervalsClient(
        [
            {
                "id": "2026-06-17",
                "sleepSecs": 28800,
                "HealthSync_Deep_Sleep": 5400,
                "Sleep_REM_Duration": 6600,
                "Light_Sleep_Sec": 16800,
            }
        ]
    )

    await sync_wellness("athlete-1", client, connection, "2026-06-17", "2026-06-17")
    query = connection.cursor_instance.query
    params = connection.cursor_instance.params
    columns = [c.strip() for c in query.split("(", 2)[1].split(")")[0].split(",")]
    assert params[columns.index("deep_sleep_s")] == 5400
    assert params[columns.index("rem_sleep_s")] == 6600
    assert params[columns.index("light_sleep_s")] == 16800
