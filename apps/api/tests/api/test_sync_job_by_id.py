# pyright: reportPrivateImportUsage=false, reportArgumentType=false
"""GET /integrations/{source}/jobs/{job_id}: progress follows the id a trigger returned."""

from __future__ import annotations

from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from main import app
from tests.api.test_sync_job_endpoints import JOB_ID, _job, _JobRepo, _use

pytestmark = pytest.mark.no_db


async def test_job_by_id_returns_that_job_or_404() -> None:
    """Progress is followed by the id a trigger returned, not by whatever is current."""
    _use(job_repo=_JobRepo(current=_job(status="running")))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        found = await client.get(f"/api/v1/integrations/intervals_icu/jobs/{JOB_ID}")
        missing = await client.get(f"/api/v1/integrations/intervals_icu/jobs/{uuid4()}")

    assert found.status_code == 200
    assert found.json()["id"] == str(JOB_ID)
    assert missing.status_code == 404
