"""Errors a plan draft can fail with, kept distinguishable.

The agent has to react differently to each: a missing object is a question to
ask, a stale draft needs a fresh preview, a conflict needs a new proposal. The
three classes are the data service's half of the five categories the agent
protocol carries (``MISSING`` / ``STALE`` / ``CONFLICT``; ``FORBIDDEN`` and
``TRANSIENT`` arise elsewhere).
"""

from __future__ import annotations

from domain.workout.proposal_rules import RuleViolation


class DraftMissingError(LookupError):
    """Something the draft refers to does not exist (or is not the athlete's)."""


class DraftStaleError(Exception):
    """The plan changed since the draft was written; the athlete needs a new preview."""


class DraftReceiptUnavailableError(Exception):
    """A legacy commit exists, but its complete original receipt was not stored."""


class DraftConflictError(Exception):
    """The proposal breaks a hard rule; the violations travel with the error."""

    def __init__(self, violations: list[RuleViolation]) -> None:
        super().__init__("提案未通过校验：" + "；".join(v.message for v in violations))
        self.violations = violations
