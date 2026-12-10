from collections.abc import Awaitable, Callable
from importlib import import_module
from uuid import UUID

from application.webhooks.schemas import CalendarEvent, DeletedEvent, WebhookPayload
from infrastructure.webhooks.repo import WebhookEffectRepo

SyncFn = Callable[[str | None, str | None], Awaitable[None]]


class WebhookHandler:
    def __init__(
        self, repo: WebhookEffectRepo | None = None, sync_fn: SyncFn | None = None
    ) -> None:
        self.repo: WebhookEffectRepo = repo or WebhookEffectRepo()
        self.sync_fn: SyncFn = sync_fn or _load_sync_fn()

    async def handle(self, payload: WebhookPayload, athlete_id: UUID | None = None) -> None:
        """Apply one webhook.

        `athlete_id` is this system's athlete, already resolved from the
        upstream id the payload carries. Every table this handler writes keys on
        that UUID, so passing the upstream id through wrote nothing or raised on
        the type.
        """
        if payload.type == "ACTIVITY_UPLOADED":
            await self._activity_uploaded(payload, athlete_id)
        elif payload.type == "ACTIVITY_ANALYZED":
            await self._activity_analyzed(payload)
        elif payload.type == "CALENDAR_UPDATED":
            await self._calendar_updated(payload, athlete_id)
        elif payload.type == "SPORT_SETTINGS_UPDATED":
            await self.repo.mark_settings_stale(
                str(athlete_id) if athlete_id is not None else None
            )

    async def _activity_uploaded(
        self, payload: WebhookPayload, athlete_id: UUID | None
    ) -> None:
        if athlete_id is None:
            return
        await self.sync_fn(str(athlete_id), payload.activity_id)

    async def _activity_analyzed(self, payload: WebhookPayload) -> None:
        if payload.activity_id:
            await self.repo.update_activity_analysis(
                payload.activity_id,
                payload.tss,
                payload.np,
                payload.icu_ctl,
            )

    async def _calendar_updated(
        self, payload: WebhookPayload, athlete_id: UUID | None
    ) -> None:
        if athlete_id is None:
            return
        for event in payload.events:
            if _matches_client(payload.oauth_client_id, event):
                await self.repo.upsert_calendar_event(str(athlete_id), event)
        for deleted in payload.deleted_events:
            if _matches_client(payload.oauth_client_id, deleted):
                await self.repo.delete_calendar_event(deleted, athlete_id=str(athlete_id))


def _matches_client(expected: str | None, event: CalendarEvent | DeletedEvent) -> bool:
    return not expected or not event.oauth_client_id or event.oauth_client_id == expected


def _load_sync_fn() -> SyncFn:
    async def noop(_athlete_id: str | None, _activity_id: str | None) -> None:
        return None

    try:
        module = import_module("application.activities.sync")
    except ModuleNotFoundError:
        return noop
    return getattr(module, "sync_activities_incremental", noop)
