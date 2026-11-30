"""An archived activity comes back unchanged."""

from __future__ import annotations

import importlib.util
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import psycopg
import pytest

pytestmark = pytest.mark.no_db


def _scalar(cur: psycopg.Cursor[Any]) -> Any:
    row = cur.fetchone()
    assert row is not None
    return row[0]
SCRIPTS = Path(__file__).resolve().parents[4] / "scripts"


def _function(script: str, name: str) -> Callable[..., Any]:
    spec = importlib.util.spec_from_file_location(script, SCRIPTS / f"{script}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return cast(Callable[..., Any], getattr(module, name))


def test_archive_then_restore_returns_the_same_row(db_conn: psycopg.Connection) -> None:
    archive_copy = _function("archive_old_streams", "archive_copy")
    delete_archived = _function("archive_old_streams", "delete_archived")
    restore_one = _function("restore_archive", "restore_one")
    athlete = uuid4()
    # Inside the partitions that exist, and older than the archive cutoff.
    old, cutoff = datetime(2025, 2, 1, tzinfo=UTC), datetime(2025, 5, 1, tzinfo=UTC)
    with db_conn.cursor() as cur:
        cur.execute(
            "INSERT INTO athletes (id, email, password_hash) VALUES (%s, %s, 'hash')",
            (athlete, f"arc-{athlete}@example.test"),
        )
        cur.execute(
            "INSERT INTO activity_summary (activity_id, athlete_id, start_time, sport, distance_m) "
            "VALUES ('arc-1', %s, %s, 'run', 5000)",
            (athlete, old),
        )
        cur.execute("SELECT row_to_json(a) FROM activity_summary a WHERE activity_id = 'arc-1'")
        before = _scalar(cur)

        assert archive_copy(cur, cutoff) >= 1
        assert delete_archived(cur, cutoff) >= 1
        cur.execute("SELECT count(*) FROM activity_summary WHERE activity_id = 'arc-1'")
        assert _scalar(cur) == 0
        cur.execute("SELECT count(*) FROM activity_summary_archive WHERE activity_id = 'arc-1'")
        assert _scalar(cur) == 1

        assert restore_one(cur, "arc-1") == 1
        cur.execute("SELECT row_to_json(a) FROM activity_summary a WHERE activity_id = 'arc-1'")
        after = _scalar(cur)
        cur.execute("DELETE FROM activity_summary_archive WHERE athlete_id = %s", (athlete,))
    db_conn.commit()
    assert after == before
