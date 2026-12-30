import os
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Final, Literal

import anyio
import httpx
from fastapi import FastAPI
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict

from application.computation.queue_worker import start_recompute_worker
from application.events.dispatcher import start_domain_event_dispatcher
from application.integrations.sync_jobs import retire_abandoned_jobs
from infrastructure.db.pool import close_pool, close_sync_pool, get_pool, open_pool
from presentation.agent.proxy import router as agent_proxy_router
from presentation.api import (
    activities,
    activity_analysis,
    activity_flags,
    activity_rpe,
    activity_stats,
    athlete_grade,
    athletes,
    auto_calculate,
    calendar,
    coach_context,
    data_health,
    data_sources,
    export,
    gear,
    goal_result_api,
    goals,
    home_summary,
    insights,
    insights_ability,
    integration_jobs,
    integrations,
    manual_activity,
    marathons,
    metrics,
    passport,
    personal_range,
    plan,
    plan_adjustments,
    plan_state,
    pmc,
    race,
    race_results,
    run_classifications,
    share,
    strength,
    strength_catalog,
    strength_dataset,
    strength_sessions,
    sync_runs,
    weight,
    wellness,
    workouts,
)
from presentation.api.internal_cloud import router as internal_cloud_router
from presentation.api.notifications import router as notifications_router
from presentation.api.strength_analytics import router as strength_analytics_router
from presentation.api.zones import router as zones_router
from presentation.auth.routes import router as auth_router
from presentation.background_wake import BackgroundWakeMiddleware
from presentation.errors import register_error_handlers
from presentation.middleware import ErrorHandlingMiddleware
from presentation.webhooks.routes import router as webhooks_router

API_V1_PREFIX: Final = "/api/v1"
WEBHOOKS_V1_PREFIX: Final = "/webhooks/v1"


class HealthResponse(BaseModel):
    model_config = ConfigDict(frozen=True)

    status: Literal["ok"] = "ok"


def _operation_id(route: APIRoute) -> str:
    path = route.path_format.strip("/").replace("/", "_").replace("{", "").replace("}", "")
    method = "_".join(sorted(route.methods or ())).lower()
    return f"{route.name}_{path}_{method}"


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    opened_pool = bool(get_pool().closed)
    if opened_pool:
        await open_pool()
    # No sync executor survives a restart, so any job still marked queued or
    # running belongs to the previous process and has to be retired before this
    # one starts serving; otherwise it would refuse every new trigger.
    _ = await retire_abandoned_jobs()
    _app.state.agent_api_url = os.environ.get("AGENT_API_URL", "")
    _app.state.agent_admin_emails = os.environ.get("AGENT_ADMIN_EMAILS", "")
    agent_client = httpx.AsyncClient(
        timeout=httpx.Timeout(connect=15.0, read=180.0, write=30.0, pool=10.0),
        trust_env=False,
    )
    _app.state.agent_http_client = agent_client
    try:
        async with anyio.create_task_group() as task_group:
            await start_recompute_worker(task_group)
            # Idle until AGENT_INTERNAL_URL is set (application/events/dispatcher.py).
            await start_domain_event_dispatcher(task_group)
            try:
                yield
            finally:
                task_group.cancel_scope.cancel()
    finally:
        await agent_client.aclose()
        if opened_pool:
            close_sync_pool()
            await close_pool()


app = FastAPI(
    title="Running Man API",
    version="1.0.0",
    lifespan=lifespan,
    generate_unique_id_function=_operation_id,
)
register_error_handlers(app)
# The error layer is the only user middleware. It is added last, which makes it
# outermost: it sees every exception the inner stack raises and answers with the
# shared envelope, and its ``send_with_ids`` stamps ``X-API-Version`` and
# ``X-Request-Id`` on every response (including 500s and 404s). A separate
# ``BaseHTTPMiddleware`` for the version header used to sit inside it; it was
# redundant and cost ~220 us/request, so it was removed.
app.add_middleware(BackgroundWakeMiddleware)
app.add_middleware(ErrorHandlingMiddleware)
app.include_router(internal_cloud_router)
app.include_router(auth_router, prefix=API_V1_PREFIX)
app.include_router(webhooks_router, prefix=WEBHOOKS_V1_PREFIX)
app.include_router(athletes.router, prefix=API_V1_PREFIX)
app.include_router(pmc.router, prefix=API_V1_PREFIX)
app.include_router(race.router, prefix=API_V1_PREFIX)
app.include_router(plan.router, prefix=API_V1_PREFIX)
app.include_router(plan_state.router, prefix=API_V1_PREFIX)
app.include_router(plan_adjustments.router, prefix=API_V1_PREFIX)
app.include_router(activity_stats.router, prefix=API_V1_PREFIX)
app.include_router(activity_flags.router, prefix=API_V1_PREFIX)
app.include_router(activity_rpe.router, prefix=API_V1_PREFIX)
app.include_router(run_classifications.router, prefix=API_V1_PREFIX)
app.include_router(activities.router, prefix=API_V1_PREFIX)
app.include_router(manual_activity.router, prefix=API_V1_PREFIX)
app.include_router(activity_analysis.router, prefix=API_V1_PREFIX)
app.include_router(share.router, prefix=API_V1_PREFIX)
app.include_router(calendar.router, prefix=API_V1_PREFIX)
app.include_router(goals.router, prefix=API_V1_PREFIX)
app.include_router(goal_result_api.router, prefix=API_V1_PREFIX)
app.include_router(coach_context.router, prefix=API_V1_PREFIX)
app.include_router(home_summary.router, prefix=API_V1_PREFIX)
app.include_router(data_health.router, prefix=API_V1_PREFIX)
app.include_router(insights_ability.router, prefix=API_V1_PREFIX)
app.include_router(personal_range.router, prefix=API_V1_PREFIX)
app.include_router(insights.router, prefix=API_V1_PREFIX)
app.include_router(zones_router, prefix=API_V1_PREFIX)
app.include_router(sync_runs.router, prefix=f"{API_V1_PREFIX}/integrations")
app.include_router(integrations.router, prefix=API_V1_PREFIX)
app.include_router(integration_jobs.router, prefix=API_V1_PREFIX)
app.include_router(metrics.router, prefix=API_V1_PREFIX)
app.include_router(notifications_router, prefix=API_V1_PREFIX)
app.include_router(workouts.router, prefix=API_V1_PREFIX)
app.include_router(strength.router, prefix=API_V1_PREFIX)
app.include_router(strength_catalog.router, prefix=API_V1_PREFIX)
app.include_router(strength_sessions.router, prefix=API_V1_PREFIX)
app.include_router(strength_dataset.router, prefix=API_V1_PREFIX)
app.include_router(strength_analytics_router, prefix=API_V1_PREFIX)
app.include_router(data_sources.router, prefix=API_V1_PREFIX)
app.include_router(wellness.router, prefix=API_V1_PREFIX)
app.include_router(weight.router, prefix=API_V1_PREFIX)
app.include_router(export.router, prefix=API_V1_PREFIX)
app.include_router(gear.router, prefix=API_V1_PREFIX)
app.include_router(race_results.router, prefix=API_V1_PREFIX)
app.include_router(marathons.router, prefix=API_V1_PREFIX)
app.include_router(passport.router, prefix=API_V1_PREFIX)
app.include_router(athlete_grade.router, prefix=API_V1_PREFIX)
app.include_router(auto_calculate.router, prefix=API_V1_PREFIX)
app.include_router(agent_proxy_router, prefix=API_V1_PREFIX)


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse()
