"""Safety checks requiring baseline load or daily readiness before increasing workload."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date

from application.plan.proposal_window import DAYS_PER_WEEK, SessionRow
from domain.workout.plan_constraints import HARD_WORKOUTS
from domain.workout.proposal_rules import ProposalFacts, RuleViolation

UNKNOWN_INTENSITY = "unknown"


def missing_evidence_violations(
    weeks: set[date],
    existing: Sequence[SessionRow],
    resulting: Sequence[SessionRow],
    targets: dict[str, SessionRow],
    facts: ProposalFacts,
    today: date,
) -> list[RuleViolation]:
    """Block workload/intensity increases when supporting evidence is missing."""
    findings: list[RuleViolation] = []
    if facts.baseline_weekly_distance_m is None and _increases_weekly_distance(
        weeks, existing, resulting
    ):
        findings.append(
            RuleViolation(
                "missing_volume_baseline",
                "缺少近期跑量基线，不允许增加周跑量；仅允许降量、调整日期或取消课程",
                None,
            )
        )
    if facts.max_intensity == UNKNOWN_INTENSITY:
        findings.extend(_unbacked_today_intensity(existing, resulting, targets, today))
    return findings


def _increases_weekly_distance(
    weeks: set[date], existing: Sequence[SessionRow], resulting: Sequence[SessionRow]
) -> bool:
    for week_start in sorted(weeks):
        week_end = week_start.toordinal() + DAYS_PER_WEEK
        before_m = sum(
            r.distance_m or 0.0
            for r in existing
            if week_start.toordinal() <= r.date.toordinal() < week_end
        )
        after_m = sum(
            r.distance_m or 0.0
            for r in resulting
            if week_start.toordinal() <= r.date.toordinal() < week_end
        )
        if after_m > before_m + 1e-6:
            return True
    return False


def _unbacked_today_intensity(
    existing: Sequence[SessionRow],
    resulting: Sequence[SessionRow],
    targets: dict[str, SessionRow],
    today: date,
) -> list[RuleViolation]:
    prior = {row.event_id: row for row in existing}
    prior.update(targets)
    findings: list[RuleViolation] = []
    for row in resulting:
        if row.date != today or row.training_type not in HARD_WORKOUTS:
            continue
        prev = prior.get(row.event_id)
        if prev is None or prev.date != today or prev.training_type not in HARD_WORKOUTS:
            findings.append(
                RuleViolation(
                    "missing_readiness_evidence",
                    "缺少当日恢复度数据，不允许在当日新增或升级高强度课",
                    today,
                    row.event_id,
                )
            )
            continue
        dist_up = (row.distance_m or 0.0) > (prev.distance_m or 0.0) + 1e-6
        dur_up = (row.duration_min or 0) > (prev.duration_min or 0)
        if dist_up or dur_up:
            findings.append(
                RuleViolation(
                    "missing_readiness_evidence",
                    "缺少当日恢复度数据，不允许上调当日高强度课负荷",
                    today,
                    row.event_id,
                )
            )
    return findings
