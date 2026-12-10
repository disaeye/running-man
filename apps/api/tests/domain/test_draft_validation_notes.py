"""Serialized validation notes distinguish missing safety evidence from success."""

from __future__ import annotations

from datetime import date

from application.plan.proposal_validation import ProposalVerdict
from domain.workout.proposal_types import ProposalFacts


def test_missing_safety_evidence_is_exposed_in_the_wire_verdict() -> None:
    facts = ProposalFacts(date(2026, 6, 8), None, "unknown", frozenset(), 120, 2, None)
    verdict = ProposalVerdict([], facts, ["近期跑步记录不足，未校验周跑量"])
    assert verdict.ok
    assert verdict.to_payload()["notes"] == ["近期跑步记录不足，未校验周跑量"]
