"""The v1 SSE vocabulary has explicit optional fields and valid type grammar."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "scripts"))
SPEC = importlib.util.spec_from_file_location("generate_agent_contract", ROOT / "scripts/generate_agent_contract.py")
assert SPEC is not None and SPEC.loader is not None
GENERATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(GENERATOR)


def test_sse_optional_fields_are_explicit_and_domain_fields_stay_required() -> None:
    path = ROOT / "contracts/agent/v1/events.yaml"
    events = GENERATOR.load_events(path)
    assert GENERATOR.validate(events, path) == []
    entries = {entry["key"]: entry for entry in events["agent_events"]}
    assert "session" in entries
    assert entries["tool_status"]["payload"]["duration_ms"] == "integer?"
    assert entries["hitl_resolved"]["payload"]["revision_id"] == "uuid?"
    assert GENERATOR._base_type("string[]?") == "string"


def test_domain_optional_fields_and_invalid_suffixes_are_rejected() -> None:
    path = Path("events.yaml")
    for kind in ("uuid?", "uuid??", "uuid?[]", "uuid[][]"):
        events = {"domain_events": [{"key": "sample", "description": "test", "data_class": "athlete_fact", "payload": {"id": kind}}]}
        assert GENERATOR.validate(events, path)
