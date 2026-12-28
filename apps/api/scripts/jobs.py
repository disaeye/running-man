#!/usr/bin/env python3
"""Scheduled work for the compose deployment: one container, three loops.

The activity sync runs every ``SYNC_INTERVAL_SECONDS`` and database maintenance
(missing partitions and stale computation audit) runs every
``MAINTENANCE_INTERVAL_SECONDS``. Each pass executes in a child process so a
transient failure never takes down the scheduler, and SIGTERM terminates the
active child before exiting.
"""

from __future__ import annotations

import asyncio
import os
import signal
import sys
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Final

APP_DIR: Final = Path(__file__).resolve().parents[1]
DEFAULT_INITIAL_DELAY: Final = "20"


async def _run(argv: Sequence[str], stop: asyncio.Event) -> int:
    """Run one pass; terminate the child when ``stop`` is set."""
    started = time.monotonic()
    process = await asyncio.create_subprocess_exec(sys.executable, *argv, cwd=APP_DIR)
    waiter = asyncio.ensure_future(process.wait())
    stopper = asyncio.ensure_future(stop.wait())
    done, pending = await asyncio.wait(
        {waiter, stopper}, return_when=asyncio.FIRST_COMPLETED
    )
    for task in pending:
        task.cancel()
    if waiter in done:
        print(f"jobs: {' '.join(argv)} exited {process.returncode}", flush=True)
        return process.returncode or 0
    process.terminate()
    try:
        await asyncio.wait_for(process.wait(), timeout=10)
    except TimeoutError:
        process.kill()
        await process.wait()
    print(f"jobs: stopped {' '.join(argv)} after {time.monotonic() - started:.0f}s", flush=True)
    return 0


async def _loop(
    name: str,
    argv: Sequence[str],
    interval: float,
    initial_delay: float,
    stop: asyncio.Event,
) -> None:
    print(f"jobs: {name} every {interval:.0f}s (delay {initial_delay:.0f}s)", flush=True)
    if initial_delay > 0:
        try:
            await asyncio.wait_for(stop.wait(), timeout=initial_delay)
            return
        except TimeoutError:
            pass
    while not stop.is_set():
        await _run(argv, stop)
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval)
        except TimeoutError:
            continue


async def main() -> int:
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    initial_delay = float(os.environ.get("JOBS_INITIAL_DELAY_SECONDS", DEFAULT_INITIAL_DELAY))
    sync_interval = float(os.environ.get("SYNC_INTERVAL_SECONDS", "1800"))
    maintenance_interval = float(os.environ.get("MAINTENANCE_INTERVAL_SECONDS", "86400"))
    marathon_sync_interval = float(os.environ.get("MARATHON_SYNC_INTERVAL_SECONDS", "604800"))
    await asyncio.gather(
        _loop(
            "sync",
            ["-m", "application.integrations.scheduler"],
            sync_interval,
            initial_delay,
            stop,
        ),
        _loop(
            "partitions",
            ["scripts/maintain_database.py", "partitions", "--months-ahead", "24", "--json"],
            maintenance_interval,
            initial_delay,
            stop,
        ),
        _loop(
            "stale-audit",
            ["scripts/maintain_database.py", "stale-audit", "--json"],
            maintenance_interval,
            initial_delay,
            stop,
        ),
        _loop(
            "marathon-catalog",
            ["-m", "application.marathons.sync_service"],
            marathon_sync_interval,
            initial_delay,
            stop,
        ),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
