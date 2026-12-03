from datetime import UTC, datetime, timedelta
from uuid import uuid4

import psycopg
import pytest

from infrastructure.repositories.insight_reads import InsightReadRepo


@pytest.mark.no_db
async def test_heart_rate_intervals_use_timestamps_and_do_not_bridge_missing_data(
    db_conn: psycopg.Connection,
) -> None:
    start = datetime(2026, 11, 2, 10, tzinfo=UTC)
    athlete_id, other_athlete_id = uuid4(), uuid4()
    run, isolated, sparse = (str(uuid4()) for _ in range(3))
    samples = [
        # Ignore pre-start time; the first covered intervals are 3 s and 7 s.
        (run, -1, 195),
        (run, 2, 150),
        (run, 5, 170),
        (run, 12, 195),
        # The 48 s and 31 s outages contribute no time; 30 s is still covered.
        (run, 60, 150),
        (run, 91, 160),
        (run, 93, 161),
        (run, 123, 162),
        (isolated, 2, 195),
        (sparse, 0, 195),
        (sparse, 600, 150),
    ]
    try:
        with db_conn.transaction():
            rows = [
                (athlete_id, activity_id, start + timedelta(seconds=offset), "heart_rate", bpm)
                for activity_id, offset, bpm in samples
            ]
            rows += [
                (other_athlete_id, run, start + timedelta(seconds=3), "heart_rate", 195),
                (athlete_id, run, start + timedelta(seconds=4), "speed", 3),
            ]
            for row in rows:
                _ = db_conn.execute(
                    """
                    INSERT INTO activity_streams
                        (athlete_id, activity_id, sample_time, metric_type, value)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    row,
                )
        measured = await InsightReadRepo().heart_rate_interval_seconds(
            athlete_id,
            [
                {"activity_id": activity_id, "start_time": start, "duration_s": 600}
                for activity_id in (run, isolated, sparse)
            ],
        )
        assert measured == {run: {150.0: 3.0, 170.0: 7.0, 160.0: 2.0, 161.0: 30.0}}
    finally:
        with db_conn.transaction():
            _ = db_conn.execute(
                "DELETE FROM activity_streams WHERE athlete_id IN (%s, %s)",
                (athlete_id, other_athlete_id),
            )
