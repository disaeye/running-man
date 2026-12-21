"""Secret-protected endpoint that starts one-shot scheduled work in the cloud.

GitHub Actions cron only needs to POST here with ``X-Cloud-Tick-Secret``.
The work runs in-process as an asyncio task inside the API container, reusing
the shared DB pool instead of spawning a third Python interpreter inside
Railway's 512 MB memory budget.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

from fastapi import APIRouter, Header, HTTPException, Query, status

from application.cloud_jobs import TickMode, run_cloud_jobs

logger = logging.getLogger(__name__)
router = APIRouter()

JobExecutor = Callable[[TickMode], Awaitable[dict[str, object]]]


async def _default_executor(mode: TickMode) -> dict[str, object]:
    return await run_cloud_jobs(mode, manage_pool=False)


class CloudJobRunner:
    def __init__(self, executor: JobExecutor | None = None) -> None:
        self._executor: JobExecutor = executor or _default_executor
        self._task: asyncio.Task[None] | None = None
        self._last_result: dict[str, object] | None = None
        self._last_mode: TickMode | None = None
        self._last_finished_at: str | None = None

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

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
        self._last_result = None
        self._last_mode = mode
        self._task = asyncio.create_task(self._run(mode), name=f"cloud-jobs-{mode}")
        return True

    async def _run(self, mode: TickMode) -> None:
        try:
            self._last_result = await self._executor(mode)
        except Exception as error:
            logger.exception("in-process cloud_jobs failed (mode=%s)", mode)
            self._last_result = {
                "mode": mode,
                "status": "error",
                "error": str(error)[:500],
            }
        finally:
            self._last_finished_at = datetime.now(UTC).isoformat()
            status_label = (
                self._last_result.get("status")
                if isinstance(self._last_result, dict)
                else "unknown"
            )
            logger.info("cloud_jobs finished (mode=%s, status=%s)", mode, status_label)


_RUNNER = CloudJobRunner()


def _verify_tick_secret(provided: str | None) -> None:
    expected = os.environ.get("CLOUD_TICK_SECRET", "").strip()
    if not expected:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="not found")
    candidate = (provided or "").strip()
    if not candidate or not hmac.compare_digest(candidate, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="unauthorized")


@router.get("/internal/tick/status", include_in_schema=False)
async def cloud_tick_status(
    x_cloud_tick_secret: str | None = Header(default=None),
) -> dict[str, object]:
    _verify_tick_secret(x_cloud_tick_secret)
    return _RUNNER.result()


@router.post("/internal/tick", status_code=status.HTTP_202_ACCEPTED, include_in_schema=False)
async def cloud_tick(
    mode: TickMode = Query(default="sync"),
    x_cloud_tick_secret: str | None = Header(default=None),
) -> dict[str, object]:
    _verify_tick_secret(x_cloud_tick_secret)
    started = await _RUNNER.start(mode)
    return {"status": "started" if started else "already_running", "mode": mode}
