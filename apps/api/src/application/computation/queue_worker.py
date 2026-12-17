from __future__ import annotations

import asyncio
import logging
import os
from uuid import UUID

import anyio

from application.computation.orchestration import recompute_after_activity_change
from infrastructure.repositories.recompute_jobs import RecomputeJob, RecomputeJobRepo

POLL_INTERVAL_SECONDS = 1.0
EMPTY_POLL_INTERVAL_SECONDS = 3.0
HEARTBEAT_INTERVAL_SECONDS = 30.0
logger = logging.getLogger(__name__)


def _configured_poll_interval() -> float:
    raw = os.environ.get("RECOMPUTE_POLL_INTERVAL_SECONDS", "").strip()
    if not raw:
        return EMPTY_POLL_INTERVAL_SECONDS
    try:
        return max(0.0, float(raw))
    except ValueError:
        return EMPTY_POLL_INTERVAL_SECONDS


class RecomputeQueueWorker:
    def __init__(self, repository: RecomputeJobRepo | None = None) -> None:
        self.repository = repository or RecomputeJobRepo()
        self._wake_event: asyncio.Event | None = None
        self._wake_requested = False

    def wake(self) -> None:
        """Ask an event-driven worker to check the queue now.

        A no-op while the polling loop (the default local/compose mode) is in
        charge, or before the worker task has started.
        """
        self._wake_requested = True
        event = self._wake_event
        if event is not None:
            event.set()

    async def _idle(self, poll_interval: float) -> None:
        if poll_interval > 0:
            await anyio.sleep(poll_interval)
            return
        event = self._wake_event
        if event is None:
            await anyio.sleep(EMPTY_POLL_INTERVAL_SECONDS)
            return
        if self._wake_requested:
            self._wake_requested = False
            event.clear()
            return
        await event.wait()
        event.clear()
        self._wake_requested = False

    async def enqueue(self, athlete_id: UUID, trigger: str) -> int:
        generation = await self.repository.enqueue(athlete_id, trigger)
        self.wake()
        return generation

    async def run(
        self, task_status: anyio.abc.TaskStatus[None] = anyio.TASK_STATUS_IGNORED
    ) -> None:
        poll_interval = _configured_poll_interval()
        self._wake_event = asyncio.Event()
        task_status.started()
        try:
            while True:
                try:
                    job = await self.repository.claim_next()
                    if job is None:
                        await self._idle(poll_interval)
                        continue
                    await self._process(job)
                except Exception:
                    logger.exception("重算 worker 执行失败")
                    await anyio.sleep(EMPTY_POLL_INTERVAL_SECONDS if poll_interval > 0 else 1.0)
        finally:
            self._wake_event = None
            self._wake_requested = False

    async def process_pending_once(self, athlete_id: UUID) -> bool:
        job = await self.repository.claim_next(athlete_id)
        if job is None:
            return False
        await self._process(job)
        return True

    async def drain(self, max_jobs: int | None = None) -> int:
        """Process queued jobs until empty (or ``max_jobs`` reached); one-shot."""
        processed = 0
        while max_jobs is None or processed < max_jobs:
            job = await self.repository.claim_next()
            if job is None:
                break
            await self._process(job)
            processed += 1
        return processed

    async def _process(self, job: RecomputeJob) -> None:
        async with anyio.create_task_group() as task_group:
            task_group.start_soon(self._heartbeat, job)
            try:
                await recompute_after_activity_change(
                    job.athlete_id, job.trigger, dirty_from=job.dirty_from
                )
            except Exception as error:
                await self.repository.fail(job, error)
            else:
                await self.repository.complete(job)
            finally:
                task_group.cancel_scope.cancel()

    async def _heartbeat(self, job: RecomputeJob) -> None:
        while True:
            await anyio.sleep(HEARTBEAT_INTERVAL_SECONDS)
            await self.repository.heartbeat(job)


RECOMPUTE_QUEUE = RecomputeQueueWorker()


async def start_recompute_worker(task_group: anyio.abc.TaskGroup) -> None:
    await task_group.start(RECOMPUTE_QUEUE.run)


async def enqueue_activity_recompute(athlete_id: UUID, trigger: str) -> int:
    return await RECOMPUTE_QUEUE.enqueue(athlete_id, trigger)


async def run_queued_recompute_once(athlete_id: UUID | None = None) -> bool:
    job = await RECOMPUTE_QUEUE.repository.claim_next(athlete_id)
    if job is None:
        return False
    await RECOMPUTE_QUEUE._process(job)
    return True


def wake_recompute_worker() -> None:
    RECOMPUTE_QUEUE.wake()
