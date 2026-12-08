#!/usr/bin/env python3
"""Wait until the configured PostgreSQL database answers ``SELECT 1``."""

from __future__ import annotations

import os
import sys
import time
from urllib.parse import urlsplit

import psycopg


def _normalize_dsn(raw: str) -> str:
    return raw.replace("+asyncpg://", "://", 1).replace("+psycopg://", "://", 1)


def main() -> int:
    raw = os.environ.get("DATABASE_URL", "").strip()
    if not raw:
        print("wait_for_db: DATABASE_URL is required", file=sys.stderr)
        return 1
    dsn = _normalize_dsn(raw)
    parsed = urlsplit(dsn)
    target = f"{parsed.hostname or 'localhost'}:{parsed.port or 5432}/{parsed.path.lstrip('/')}"
    timeout = float(os.environ.get("DB_WAIT_TIMEOUT_SECONDS", "30"))
    deadline = time.monotonic() + timeout
    last_error = "unknown"
    while True:
        try:
            with psycopg.connect(dsn, connect_timeout=3) as conn:
                conn.execute("SELECT 1")
            return 0
        except psycopg.Error as exc:
            last_error = type(exc).__name__
            if time.monotonic() >= deadline:
                print(
                    f"wait_for_db: timed out after {timeout:.0f}s for {target} ({last_error})",
                    file=sys.stderr,
                )
                return 1
            time.sleep(1.0)


if __name__ == "__main__":
    raise SystemExit(main())
