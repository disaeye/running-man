"""The release manifest names what went live together."""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import cast

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory

pytestmark = pytest.mark.no_db
API_DIR = Path(__file__).resolve().parents[1]
SCRIPT = API_DIR.parents[1] / "scripts" / "release_check.py"


def test_manifest_records_head_contract_and_algorithms() -> None:
    spec = importlib.util.spec_from_file_location("release_check", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    manifest = cast(Callable[[], dict[str, object]], getattr(module, "manifest"))

    data = manifest()

    # Alembic's own reading of the version graph, in process.
    config = Config(str(API_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(API_DIR / "alembic"))
    heads = set(ScriptDirectory.from_config(config).get_heads())
    assert data["alembic_head"] in heads
    assert isinstance(data["api_version"], str) and data["api_version"]
    assert set(cast(dict[str, object], data["client_contract"])) == {
        "openapi_sha256",
        "generated_client_sha256",
    }
    agent_contract = cast(dict[str, object], data["agent_contract"])
    assert set(agent_contract) == {
        "events_yaml_sha256",
        "mcp_tools_yaml_sha256",
        "guardrails_yaml_sha256",
        "agent_http_yaml_sha256",
        "pacing_yaml_sha256",
        "eval_baseline_sha256",
        "skills_index_sha256",
    }
    assert set(cast(dict[str, object], data["derived_algorithm_versions"])) == {
        "activity_load",
        "pmc",
        "run_classification",
        "vdot",
        "tss_estimate",
    }


def test_manifest_is_written_from_the_deploy_working_directory(tmp_path: Path) -> None:
    """Running release_check from apps/web without API .env or JWT_SECRET still writes the manifest."""
    env = {key: value for key, value in os.environ.items() if key != "JWT_SECRET"}
    output = tmp_path / "release-check.json"

    result = subprocess.run(
        [sys.executable, str(SCRIPT), "--output", str(output)],
        cwd=API_DIR.parent / "web",
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    data = json.loads(output.read_text())
    assert set(data) == {
        "agent_contract",
        "api_version",
        "alembic_head",
        "client_contract",
        "derived_algorithm_versions",
    }
