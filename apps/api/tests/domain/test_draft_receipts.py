"""Legacy draft receipts must never masquerade as warning-free commits."""

import pytest

from application.plan.draft_changes import ReplaceChange
from application.plan.draft_errors import DraftReceiptUnavailableError
from application.plan.draft_receipts import (
    freeze_changes,
    notes_from_receipt,
    warnings_from_receipt,
)


def test_freeze_detaches_nested_prescriptions_from_the_caller() -> None:
    payload = {"type": "easy", "segments": [{"duration_min": 10}]}
    frozen = freeze_changes([ReplaceChange("one", payload)])
    payload["segments"][0]["duration_min"] = 100
    assert isinstance(frozen[0], ReplaceChange)
    assert frozen[0].prescription["segments"] == [{"duration_min": 10}]


def test_a_legacy_receipt_is_explicitly_unavailable() -> None:
    with pytest.raises(DraftReceiptUnavailableError):
        warnings_from_receipt(None)


def test_an_empty_current_receipt_remains_warning_free() -> None:
    assert warnings_from_receipt({"warnings": []}) == []
    assert notes_from_receipt({"notes": []}) == []


def test_receipts_without_validation_notes_do_not_claim_completeness() -> None:
    with pytest.raises(DraftReceiptUnavailableError):
        notes_from_receipt({"warnings": []})
