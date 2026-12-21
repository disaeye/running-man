#!/usr/bin/env python3
"""One-shot CLI wrapper for cloud scheduled work.

In production Railway runs this logic in-process via ``POST /internal/tick``
(see ``application.cloud_jobs``). This script stays available for manual
one-shot invocations against an external database.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

APP_DIR = Path(__file__).resolve().parents[1]
for _path in (APP_DIR, APP_DIR / "src"):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

from application.cloud_jobs import TickMode, run_cloud_jobs  # noqa: E402


def _write_tick_result(result: dict[str, object]) -> None:
    target = os.environ.get("CLOUD_TICK_RESULT_PATH", "").strip()
    if not target:
        return
    destination = Path(target)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile("w", encoding="utf-8", dir=destination.parent, delete=False) as tmp:
        json.dump(result, tmp, default=str, ensure_ascii=False)
        tmp.flush()
        os.fsync(tmp.fileno())
        temp_path = Path(tmp.name)
    temp_path.replace(destination)


async def _main(mode: TickMode) -> int:
    exit_code = 0
    try:
        result = await run_cloud_jobs(mode, manage_pool=True)
        if result.get("status") == "error":
            exit_code = 1
    except Exception as error:
        result = {"mode": mode, "status": "error", "error": str(error)[:500]}
        exit_code = 1
    try:
        _write_tick_result(result)
    except OSError:
        print("cloud_jobs: failed to persist tick result", file=sys.stderr, flush=True)
        exit_code = 1
    print("cloud_jobs: " + json.dumps(result, default=str, ensure_ascii=False), flush=True)
    return exit_code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="One-shot cloud scheduled work")
    parser.add_argument("--mode", choices=("sync", "daily"), default="sync")
    args = parser.parse_args(argv)
    return asyncio.run(_main(args.mode))


if __name__ == "__main__":
    raise SystemExit(main())
