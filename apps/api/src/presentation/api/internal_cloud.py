"""Secret-protected endpoint that starts one-shot scheduled work in the cloud.

GitHub Actions cron only needs to POST here with ``X-Cloud-Tick-Secret``.
The work runs as a child process of the API container, so it inherits the
service environment (Neon URL, agent keys, proxy settings) and keeps the
container awake until it exits. No extra Railway service is needed.
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Query, status

logger = logging.getLogger(__name__)
router = APIRouter()
TickMode = Literal["sync", "daily"]

_APP_DIR = Path(__file__).resolve().parents[3]
_SCRIPT = _APP_DIR / "scripts" / "cloud_jobs.py"


class CloudJobRunner:
    def __init__(self) -> None:
        self._process: asyncio.subprocess.Process | None = None
        self._last_result: dict[str, object] | None = None
        self._last_mode: TickMode | None = None
        self._last_finished_at: str | None = None
        self._reaper: asyncio.Task[None] | None = None

    @property
    def running(self) -> bool:
        return self._process is not None and self._process.returncode is None

    def result(self) -> dict[str, object]:
        return {
            "running": self.running,
            "mode": self._last_mode,
            "result": self._last_result,
            "finished_at": self._last_finished_at,
        }

    async def start(self, mode: TickMode) -> bool:
        if self.running:
            return False
        result_path = _APP_DIR / ".cloud-tick-result.json"
        result_path.unlink(missing_ok=True)
        env = os.environ.copy()
        source_root = str(_APP_DIR / "src")
        existing_path = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = (
            source_root if not existing_path else f"{source_root}{os.pathsep}{existing_path}"
        )
        env["CLOUD_TICK_RESULT_PATH"] = str(_APP_DIR / ".cloud-tick-result.json")
        self._last_result = None
        self._last_mode = mode
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            str(_SCRIPT),
            "--mode",
            mode,
            cwd=str(_APP_DIR),
            env=env,
        )
        self._process = process
        self._reaper = asyncio.create_task(self._reap(process))
        return True

    async def _reap(self, process: asyncio.subprocess.Process) -> None:
        code = await process.wait()
        result_path = _APP_DIR / ".cloud-tick-result.json"
        try:
            self._last_result = json.loads(result_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            self._last_result = {
                "status": "error",
                "exit_code": code,
                "detail": "result file missing or invalid",
            }
        self._last_finished_at = datetime.now(UTC).isoformat()
        if self._process is process:
            self._process = None
        logger.info("cloud_jobs exited with code %s", code)


_RUNNER = CloudJobRunner()


@router.get("/internal/tick/status", include_in_schema=False)
async def cloud_tick_status(
    x_cloud_tick_secret: str | None = Header(default=None),
) -> dict[str, object]:
    expected = os.environ.get("CLOUD_TICK_SECRET", "").strip()
    provided = (x_cloud_tick_secret or "").strip()
    if not expected:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="not found")
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="unauthorized")
    return _RUNNER.result()


@router.post("/internal/tick", status_code=status.HTTP_202_ACCEPTED, include_in_schema=False)
async def cloud_tick(
    mode: TickMode = Query(default="sync"),
    x_cloud_tick_secret: str | None = Header(default=None),
) -> dict[str, object]:
    expected = os.environ.get("CLOUD_TICK_SECRET", "").strip()
    if not expected:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="not found")
    provided = (x_cloud_tick_secret or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="unauthorized")
    try:
        started = await _RUNNER.start(mode)
    except OSError as error:
        logger.exception("failed to start cloud_jobs")
        raise HTTPException(status_code=500, detail="failed to start") from error
    return {"status": "started" if started else "already_running", "mode": mode}
