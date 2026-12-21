from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from application.data_quality_streams import (
    gps_drift_activities,
    hr_jump_activities,
    speed_outlier_activities,
)

SYNC_WARNING_HOURS = 24
SYNC_ERROR_HOURS = 72
RUN_MISSING_GPS_INFO_COUNT = 2
WELLNESS_WARNING_DAYS = 4
PHYSIOLOGY_STALE_DAYS = 7


@dataclass(frozen=True, slots=True)
class QualityIssue:
    key: str
    severity: str
    label: str
    entity_type: str
    count: int | None = None


def never_synced_issue() -> QualityIssue:
    return QualityIssue(
        key="sync_freshness",
        severity="error",
        label="从未同步",
        entity_type="intervals_icu",
    )


async def compute_data_quality(
    athlete_id: UUID, db_pool_or_conn: Any, *, now: datetime | None = None
) -> dict[str, object]:
    checked_at = now or datetime.now(UTC)
    connection_factory = getattr(db_pool_or_conn, "connection", None)
    if callable(connection_factory):
        async with connection_factory() as conn, conn.cursor() as cur:
            return await _run_rules(cur, athlete_id, checked_at)

    async with db_pool_or_conn.cursor() as cur:
        return await _run_rules(cur, athlete_id, checked_at)


async def _sync_freshness(cur: Any, athlete_id: UUID, now: datetime) -> list[QualityIssue]:
    await cur.execute(
        "SELECT source, last_sync_at FROM user_integrations "
        "WHERE athlete_id = %s AND source = 'intervals_icu'",
        (athlete_id,),
    )
    row = await cur.fetchone()
    if row is None:
        return [never_synced_issue()]
    last_sync_at = row["last_sync_at"]
    if last_sync_at is None:
        return [never_synced_issue()]

    hours = (now - last_sync_at).total_seconds() / 3600
    if hours >= SYNC_ERROR_HOURS:
        return [
            QualityIssue(
                key="sync_freshness",
                severity="error",
                label="超过72小时未同步",
                entity_type="intervals_icu",
            )
        ]
    if hours >= SYNC_WARNING_HOURS:
        return [
            QualityIssue(
                key="sync_freshness",
                severity="warning",
                label="超过24小时未同步",
                entity_type="intervals_icu",
            )
        ]
    return []


async def _activity_missing_hr_90d(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    await cur.execute(
        "SELECT count(*) AS cnt FROM activity_compute "
        "WHERE athlete_id = %s "
        "AND start_time >= CURRENT_DATE - INTERVAL '90 days' "
        "AND avg_hr IS NULL",
        (athlete_id,),
    )
    row = await cur.fetchone()
    count = int(row["cnt"]) if row else 0
    if count > 0:
        return [
            QualityIssue(
                key="activity_missing_hr_90d",
                severity="warning",
                label=f"{count} 条活动缺少心率数据",
                entity_type="activity",
                count=count,
            )
        ]
    return []


async def _run_missing_gps_90d(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    await cur.execute(
        "SELECT count(*) AS cnt FROM activity_compute "
        "WHERE athlete_id = %s "
        "AND start_time >= now() - INTERVAL '90 days' "
        "AND LOWER(sport) IN ('run', 'trailrun', 'trail_run', 'virtualrun', 'virtual_run') "
        "AND has_gps = FALSE",
        (athlete_id,),
    )
    row = await cur.fetchone()
    count = int(row["cnt"]) if row else 0
    if count > RUN_MISSING_GPS_INFO_COUNT:
        return [
            QualityIssue(
                key="run_missing_gps_90d",
                severity="info",
                label=f"{count} 条跑步活动缺少GPS轨迹",
                entity_type="activity",
                count=count,
            )
        ]
    return []


async def _ride_missing_power_90d(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    await cur.execute(
        "SELECT count(*) AS cnt FROM activity_compute "
        "WHERE athlete_id = %s "
        "AND start_time >= now() - INTERVAL '90 days' "
        "AND LOWER(sport) IN ('ride', 'virtualride', 'virtual_ride', 'bike') "
        "AND avg_power IS NULL",
        (athlete_id,),
    )
    row = await cur.fetchone()
    count = int(row["cnt"]) if row else 0
    if count > 0:
        return [
            QualityIssue(
                key="ride_missing_power_90d",
                severity="warning",
                label=f"{count} 条骑行活动缺少功率数据",
                entity_type="activity",
                count=count,
            )
        ]
    return []


async def _wellness_missing_recent(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    await cur.execute(
        "SELECT count(*) AS cnt FROM health_wellness "
        "WHERE athlete_id = %s "
        "AND day BETWEEN (now() AT TIME ZONE "
        "COALESCE((SELECT timezone FROM athletes WHERE id = %s), 'UTC'))::date - 6 "
        "AND (now() AT TIME ZONE "
        "COALESCE((SELECT timezone FROM athletes WHERE id = %s), 'UTC'))::date",
        (athlete_id, athlete_id, athlete_id),
    )
    row = await cur.fetchone()
    count = int(row["cnt"]) if row else 0
    if count < WELLNESS_WARNING_DAYS:
        return [
            QualityIssue(
                key="wellness_missing_recent",
                severity="warning",
                label=f"近7天仅有 {count} 天健康数据",
                entity_type="wellness",
                count=count,
            )
        ]
    return []


async def _load_stale(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    tz = await _athlete_timezone(cur, athlete_id)
    await cur.execute(
        """
        SELECT max(day) AS load_day
        FROM current_daily_facts
        WHERE athlete_id = %s AND sport IS NULL AND metric_key = 'daily_tss'
        """,
        (athlete_id,),
    )
    load_row = await cur.fetchone()
    await cur.execute(
        """
        SELECT max((start_time AT TIME ZONE %s)::date) AS activity_day
        FROM activity_compute WHERE athlete_id = %s
        """,
        (tz, athlete_id),
    )
    activity_row = await cur.fetchone()
    load_day = load_row["load_day"] if load_row else None
    activity_day = activity_row["activity_day"] if activity_row else None
    if load_day is not None and activity_day is not None and load_day < activity_day:
        return [
            QualityIssue(
                key="load_stale",
                severity="warning",
                label=f"训练负荷滞后于最新活动 ({load_day} vs {activity_day})",
                entity_type="training_load",
            )
        ]
    return []


async def _athlete_timezone(cur: Any, athlete_id: UUID) -> str:
    await cur.execute("SELECT timezone FROM athletes WHERE id = %s", (athlete_id,))
    row = await cur.fetchone()
    raw = row["timezone"] if row else None
    if raw is None:
        return "UTC"
    return (raw.decode() if isinstance(raw, (bytes, bytearray)) else str(raw)) or "UTC"


async def _physiology_stale(cur: Any, athlete_id: UUID, now: datetime) -> list[QualityIssue]:
    await cur.execute(
        "SELECT physiology_updated_at FROM athletes WHERE id = %s",
        (athlete_id,),
    )
    row = await cur.fetchone()
    if row is None or row["physiology_updated_at"] is None:
        return [
            QualityIssue(
                key="physiology_stale",
                severity="info",
                label="尚未估算生理指标",
                entity_type="physiology",
            )
        ]
    delta = now - row["physiology_updated_at"]
    if delta.days > PHYSIOLOGY_STALE_DAYS:
        return [
            QualityIssue(
                key="physiology_stale",
                severity="info",
                label="生理指标已过期",
                entity_type="physiology",
            )
        ]
    return []


async def _run_rules(cur: Any, athlete_id: UUID, now: datetime) -> dict[str, object]:
    all_issues = [
        *await _sync_freshness(cur, athlete_id, now),
        *await _activity_missing_hr_90d(cur, athlete_id),
        *await _run_missing_gps_90d(cur, athlete_id),
        *await _ride_missing_power_90d(cur, athlete_id),
        *await _wellness_missing_recent(cur, athlete_id),
        *await _hrv_missing_recent(cur, athlete_id),
        *await _strength_missing_recent(cur, athlete_id),
        *await _stream_anomalies(cur, athlete_id),
        *await _upload_failures(cur, athlete_id),
        *await _load_stale(cur, athlete_id),
        *await _physiology_stale(cur, athlete_id, now),
    ]

    status = _summary_status(all_issues)
    return {
        "summary": {
            "status": status,
            "issue_count": len(all_issues),
            "last_checked_at": now.isoformat(),
        },
        "issues": [
            {
                "key": issue.key,
                "severity": issue.severity,
                "label": issue.label,
                "entity_type": issue.entity_type,
                "count": issue.count,
            }
            for issue in all_issues
        ],
    }


def _summary_status(issues: list[QualityIssue]) -> str:
    severities = {issue.severity for issue in issues}
    return "error" if "error" in severities else ("warning" if "warning" in severities else "ok")


async def _hrv_missing_recent(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    """近 7 天有健康记录但 HRV 全缺失时告警：恢复基线依赖 HRV。"""
    await cur.execute(
        """
        SELECT count(*) AS wellness_days,
               count(*) FILTER (WHERE hrv IS NOT NULL) AS hrv_days
        FROM health_wellness
        WHERE athlete_id = %s
          AND day BETWEEN (now() AT TIME ZONE
                           COALESCE((SELECT timezone FROM athletes WHERE id = %s), 'UTC'))::date - 6
                      AND (now() AT TIME ZONE
                           COALESCE((SELECT timezone FROM athletes WHERE id = %s), 'UTC'))::date
        """,
        (athlete_id, athlete_id, athlete_id),
    )
    row = await cur.fetchone()
    if row is None or int(row["wellness_days"]) == 0:
        return []
    if int(row["hrv_days"]) == 0:
        return [
            QualityIssue(
                key="hrv_missing_recent",
                severity="warning",
                label="近7天无HRV记录，恢复基线无法计算",
                entity_type="wellness",
                count=0,
            )
        ]
    return []


async def _strength_missing_recent(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    """有过力量训练历史但近 14 天零记录时提示。"""
    await cur.execute(
        """
        SELECT
            count(*) FILTER (WHERE start_time >= now() - interval '14 days') AS recent,
            count(*) AS ever
        FROM activity_compute
        WHERE athlete_id = %s
          AND LOWER(sport) IN ('workout', 'weight_training', 'strength', 'strength_training')
        """,
        (athlete_id,),
    )
    row = await cur.fetchone()
    if row is None or int(row["ever"]) == 0 or int(row["recent"]) > 0:
        return []
    return [
        QualityIssue(
            key="strength_missing_recent",
            severity="info",
            label="近14天无力量训练记录",
            entity_type="strength",
            count=0,
        )
    ]


async def _stream_anomalies(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    """近 30 天时序流脏数据：心率跳变 / GPS 漂移 / 速度异常。"""
    checks = (
        ("stream_hr_jump_30d", "活动心率流存在异常跳变", hr_jump_activities),
        ("stream_gps_drift_30d", "活动GPS轨迹存在漂移", gps_drift_activities),
        ("stream_speed_outlier_30d", "活动速度流存在异常值", speed_outlier_activities),
    )
    issues = []
    for key, label, check in checks:
        count = await check(cur, athlete_id)
        if count:
            issues.append(
                QualityIssue(
                    key=key,
                    severity="warning",
                    label=f"{count} 条{label}",
                    entity_type="stream",
                    count=count,
                )
            )
    return issues


async def _upload_failures(cur: Any, athlete_id: UUID) -> list[QualityIssue]:
    """近 30 天手动上传批次的失败统计。"""
    await cur.execute(
        """
        SELECT count(*) AS total,
               count(*) FILTER (WHERE status = 'failed' OR errors_count > 0) AS failed
        FROM integration_sync_runs
        WHERE athlete_id = %s AND source = 'manual'
          AND started_at >= now() - interval '30 days'
        """,
        (athlete_id,),
    )
    row = await cur.fetchone()
    if row is None or int(row["total"]) == 0:
        return []
    failed = int(row["failed"])
    if failed == 0:
        return []
    return [
        QualityIssue(
            key="upload_failures_30d",
            severity="warning",
            label=f"近30天 {failed} 个上传批次存在失败文件",
            entity_type="upload",
            count=failed,
        )
    ]
