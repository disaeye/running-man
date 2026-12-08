"""Uploaded altitude must remain available as a stream metric, not only a GPS field."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest

from domain.ingestion import IngestionError, canonical_stream
from infrastructure.parsing.models import FitSample
from infrastructure.repositories.activity_sql import _stream_params
from presentation.api._upload_helpers import parse_upload, streams_from_samples

pytestmark = pytest.mark.no_db


def test_altitude_stream_keeps_zero_and_absent_samples_distinct() -> None:
    when = datetime(2026, 7, 15, 10, tzinfo=UTC)
    rows = streams_from_samples(
        [
            FitSample(timestamp=when, altitude=0, lat=31, lon=121, heart_rate=140),
            FitSample(timestamp=when, altitude=None, heart_rate=141),
        ]
    )
    altitude = [row for row in rows if row["metric_type"] == "altitude"]
    assert altitude == [
        {
            "sample_time": when,
            "metric_type": "altitude",
            "value": 0.0,
            "lat": 31,
            "lon": 121,
            "alt": 0,
        }
    ]
    assert canonical_stream(altitude[0])["value"] == 0.0
    assert _stream_params(uuid4(), "activity", altitude[0])[3:5] == ("altitude", 0.0)


def test_gpx_track_with_only_coordinates_and_elevation_produces_streams() -> None:
    gpx = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
      <trk><trkseg>
        <trkpt lat="31.0" lon="121.0"><ele>12.5</ele><time>2026-07-15T10:00:00Z</time></trkpt>
        <trkpt lat="31.1" lon="121.1"><ele>14.0</ele><time>2026-07-15T10:00:01Z</time></trkpt>
      </trkseg></trk>
    </gpx>"""
    samples, _, _ = parse_upload(gpx, "gpx")
    rows = streams_from_samples(samples)
    assert [(row["metric_type"], row["value"]) for row in rows] == [
        ("altitude", 12.5),
        ("altitude", 14.0),
    ]
    assert all(row["lat"] is not None and row["lon"] is not None for row in rows)


def test_uploaded_altitude_obeys_the_existing_metric_range() -> None:
    sample = FitSample(timestamp=datetime(2026, 7, 15, 10, tzinfo=UTC), altitude=10001)
    with pytest.raises(IngestionError, match="altitude"):
        _stream_params(uuid4(), "activity", streams_from_samples([sample])[0])
