from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Final, LiteralString, cast
from uuid import UUID

from fastapi.encoders import jsonable_encoder

from domain.export_resources import AccountExportResourceName
from domain.generated.agent_events import DOMAIN_EVENT_DEFINITIONS, DomainEvent
from domain.json_document import JsonDocument
from infrastructure.db.pool import ConnectionContext, get_pool
from infrastructure.repositories.domain_events import DomainEventRepo


@dataclass(frozen=True, slots=True)
class _ExportResourceQuery:
    name: AccountExportResourceName
    table_name: str
    query: LiteralString


@dataclass(frozen=True, slots=True)
class ExportResource:
    """One exportable resource as plain data; the API layer wraps it in a model."""

    name: AccountExportResourceName
    records: list[JsonDocument]


_RESOURCE_QUERIES: Final[Sequence[_ExportResourceQuery]] = (
    _ExportResourceQuery(
        AccountExportResourceName.ACTIVITIES,
        "activity_summary",
        "SELECT * FROM activity_summary WHERE athlete_id = %s ORDER BY start_time",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.ACTIVITY_LAPS,
        "activity_laps",
        "SELECT * FROM activity_laps WHERE athlete_id = %s ORDER BY start_time, lap_index",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.CALENDAR_EVENTS,
        "training_calendar",
        "SELECT * FROM training_calendar WHERE athlete_id = %s ORDER BY start_time",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.DERIVED_METRICS,
        "derived_metric_facts",
        "SELECT * FROM derived_metric_facts WHERE athlete_id = %s ORDER BY computed_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.FTP_HISTORY,
        "ftp_history",
        "SELECT * FROM ftp_history WHERE athlete_id = %s ORDER BY effective_from",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.GEAR,
        "gear_shoes",
        "SELECT * FROM gear_shoes WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.GOALS,
        "goals",
        "SELECT * FROM goals WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.HEALTH,
        "health_wellness",
        "SELECT * FROM health_wellness WHERE athlete_id = %s ORDER BY day",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.INTEGRATIONS,
        "user_integrations",
        """SELECT id, athlete_id, source, connected, settings, last_sync_at,
                  last_sync_status, last_sync_error, last_sync_detail, created_at, updated_at
           FROM user_integrations WHERE athlete_id = %s ORDER BY source""",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.NOTIFICATIONS,
        "notifications",
        "SELECT * FROM notifications WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.SHARES,
        "share_tokens",
        "SELECT * FROM share_tokens WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.STRENGTH,
        "workout_sets",
        "SELECT ws.* FROM workout_sets AS ws WHERE ws.athlete_id = %s "
        "ORDER BY ws.created_at, ws.id",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.SYNC_RUNS,
        "integration_sync_runs",
        "SELECT * FROM integration_sync_runs WHERE athlete_id = %s ORDER BY started_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.SESSION_CLASSIFICATIONS,
        "session_classifications",
        "SELECT * FROM session_classifications WHERE athlete_id = %s ORDER BY local_day",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.ACTIVITY_INTERVALS,
        "activity_intervals",
        "SELECT * FROM activity_intervals WHERE athlete_id = %s ORDER BY activity_id",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.WORKOUT_TEMPLATES,
        "workout_templates",
        "SELECT * FROM workout_templates WHERE athlete_id = %s "
        "OR source = 'builtin' ORDER BY goal_type",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.ATHLETE_THRESHOLDS,
        "athlete_thresholds",
        "SELECT * FROM athlete_thresholds WHERE athlete_id = %s ORDER BY effective_from",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.ZONE_SCHEME,
        "athlete_zone_scheme",
        "SELECT * FROM athlete_zone_scheme WHERE athlete_id = %s ORDER BY effective_from",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.ZONE_OVERRIDES,
        "zone_overrides",
        "SELECT * FROM zone_overrides WHERE athlete_id = %s ORDER BY metric, zone",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.PLAN_REVISIONS,
        "plan_revisions",
        "SELECT * FROM plan_revisions WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.TRAINING_PHASES,
        "training_phases",
        "SELECT * FROM training_phases WHERE athlete_id = %s ORDER BY start_date",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.PLAN_ADJUSTMENTS,
        "plan_adjustments",
        "SELECT * FROM plan_adjustments WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.RACE_RESULTS,
        "race_results",
        "SELECT * FROM race_results WHERE athlete_id = %s ORDER BY race_date",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.SOURCE_RECORDS,
        "source_records",
        "SELECT * FROM source_records WHERE athlete_id = %s ORDER BY entity_type, source_record_id",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.WORKOUT_EXERCISES,
        "workout_exercises",
        "SELECT * FROM workout_exercises WHERE athlete_id = %s ORDER BY created_at",
    ),
    _ExportResourceQuery(
        AccountExportResourceName.ACTIVITY_STREAMS,
        "activity_streams",
        "SELECT * FROM activity_streams WHERE athlete_id = %s "
        "ORDER BY activity_id, sample_time, metric_type",
    ),
)


def _connect() -> ConnectionContext:
    return get_pool().connection()


class AccountRepo:
    async def delete(self, athlete_id: UUID) -> bool:
        async with _connect() as conn:
            async with conn.cursor() as cur:
                _ = await cur.execute(
                    "DELETE FROM activity_streams WHERE athlete_id = %s", (athlete_id,)
                )
                _ = await cur.execute(
                    "DELETE FROM activity_laps WHERE athlete_id = %s", (athlete_id,)
                )
                _ = await cur.execute("DELETE FROM athletes WHERE id = %s", (athlete_id,))
                deleted = cur.rowcount > 0
            if deleted:
                # The cascade has removed the athlete's other events; this one
                # is written after it, in the same transaction, with the id in
                # subject_id only, so the agent can purge its own copy of the
                # account. It is deleted once served.
                await DomainEventRepo().record(
                    conn,
                    subject_id=athlete_id,
                    event_type=DomainEvent.ACCOUNT_DELETED.value,
                    payload="{}",
                    data_class=str(
                        DOMAIN_EVENT_DEFINITIONS[DomainEvent.ACCOUNT_DELETED.value]["data_class"]
                    ),
                )
            return deleted

    async def export(
        self, athlete_id: UUID
    ) -> tuple[dict[str, object] | None, list[ExportResource]]:
        """The athlete row plus every exportable resource as plain data.

        Pydantic models are built by the API layer; the repository only knows
        table names and queries.
        """
        async with _connect() as conn, conn.cursor() as cur:
            _ = await cur.execute(
                "SELECT id, email, name, timezone, created_at FROM athletes WHERE id = %s",
                (athlete_id,),
            )
            athlete = await cur.fetchone()
            if athlete is None:
                return None, []
            resources: list[ExportResource] = []
            for resource in _RESOURCE_QUERIES:
                _ = await cur.execute(
                    "SELECT to_regclass(%s) IS NOT NULL AS table_exists",
                    (f"public.{resource.table_name}",),
                )
                existence = await cur.fetchone()
                table_exists = (
                    bool(cast(dict[str, object], existence)["table_exists"])
                    if existence is not None
                    else False
                )
                if not table_exists:
                    resources.append(ExportResource(name=resource.name, records=[]))
                    continue
                _ = await cur.execute(resource.query, (athlete_id,))
                records = jsonable_encoder([dict(row) for row in await cur.fetchall()])
                resources.append(ExportResource(name=resource.name, records=records))
        return dict(athlete), resources
