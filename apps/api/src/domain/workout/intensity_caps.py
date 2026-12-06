"""Which session types a readiness band allows.

The band comes from the contract (``contracts/v1/readiness-bands.yaml``:
``max_intensity`` of high / moderate / low / none). The class of a session
type is the ACSM/ESSA intensity domain it targets (``plan_evidence``):
easy, recovery and long runs sit below the first threshold, tempo between the
thresholds, intervals and racing above the second.

Under the ``none`` band a recovery jog is tolerated with a warning, because
moving a little is still what the band's own recommendation allows.
"""

from __future__ import annotations

from typing import Final, Literal

from domain.workout.proposal_types import ProposedSession, RuleViolation

Severity = Literal["error", "warning"]

INTENSITY_CLASS: Final[dict[str, str]] = {
    "recovery": "low",
    "easy": "low",
    "long": "low",
    "tempo": "moderate",
    "intervals": "high",
    "race": "high",
}
ALLOWED_BY_BAND: Final[dict[str, frozenset[str]]] = {
    "high": frozenset({"low", "moderate", "high"}),
    "moderate": frozenset({"low", "moderate"}),
    "low": frozenset({"low"}),
    "none": frozenset(),
}


def cap_for(session: ProposedSession, band: str) -> RuleViolation | None:
    """The violation when ``session`` exceeds what ``band`` allows, else ``None``."""
    intensity = INTENSITY_CLASS.get(session.training_type, "low")
    if intensity in ALLOWED_BY_BAND.get(band, frozenset()):
        return None
    soft_recovery = band == "none" and session.training_type == "recovery"
    severity: Severity = "warning" if soft_recovery else "error"
    return RuleViolation(
        "readiness_cap",
        f"{session.date.isoformat()} 恢复度允许的最高强度为 {band}，{session.training_type} 超出",
        session.date,
        session.event_id,
        severity,
    )
