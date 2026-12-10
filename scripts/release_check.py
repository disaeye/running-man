# pyright: reportMissingImports=false, reportMissingModuleSource=false
"""Record what a release ships: API version, schema head, client contract, algorithms.

Run by ``make release-manifest`` in the CI publish job, so every promoted image
comes with a manifest saying which API, which database head, which generated
client and which derived-data algorithms went live together.

The versions are read from the pure domain layer on purpose: the deploy check runs
from ``apps/web`` with neither the API's ``.env`` nor ``JWT_SECRET`` in sight.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections.abc import Sequence
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
OPENAPI = REPO_ROOT / "contracts/v1/openapi.json"
AGENT_EVENTS = REPO_ROOT / "contracts/agent/v1/events.yaml"
AGENT_MCP_TOOLS = REPO_ROOT / "contracts/agent/v1/mcp-tools.yaml"
AGENT_GUARDRAILS = REPO_ROOT / "contracts/agent/v1/guardrails.yaml"
AGENT_HTTP = REPO_ROOT / "contracts/agent/v1/agent-http.yaml"
AGENT_PACING = REPO_ROOT / "contracts/agent/v1/pacing.yaml"
EVAL_BASELINE = REPO_ROOT / "evals/baseline.json"
AGENT_SKILLS_INDEX = REPO_ROOT / "apps/agent/skills/index.yaml"
GENERATED_CLIENT = REPO_ROOT / "apps/web/shared/api/generated/clients.ts"
VERSIONS = REPO_ROOT / "apps/api/alembic/versions"

sys.path.insert(0, str(REPO_ROOT / "apps/api/src"))
from domain.algorithms import algorithm_contract  # noqa: E402
from domain.generated.algorithms import Algorithm  # noqa: E402
from domain.physiology import vdot  # noqa: E402
from domain.run_classification import schema  # noqa: E402
from domain.workout import tss_estimate  # noqa: E402


def _read(path: Path) -> str:
    try:
        return path.read_text()
    except OSError as error:
        raise RuntimeError(f"cannot read {path}: {error}") from error


def alembic_head() -> str:
    """The revision no other revision descends from, read from the version files."""
    revisions: set[str] = set()
    parents: set[str] = set()
    for path in VERSIONS.glob("*.py"):
        text = _read(path)
        revision = re.search(r'^revision(?::\s*str)?\s*=\s*"([^"]+)"', text, re.M)
        if revision:
            revisions.add(revision.group(1))
        down = re.search(r"^down_revision[^=]*=\s*(.+)$", text, re.M)
        if down:
            parents.update(re.findall(r'"([^"]+)"', down.group(1)))
    return ", ".join(sorted(revisions - parents))


def algorithm_versions() -> dict[str, str]:
    return {
        "activity_load": algorithm_contract(Algorithm.ACTIVITY_LOAD).version,
        "pmc": algorithm_contract(Algorithm.PMC).version,
        "run_classification": schema.ALGORITHM_VERSION,
        "vdot": vdot.VDOT_ALGORITHM_VERSION,
        "tss_estimate": tss_estimate.TSS_ESTIMATE_ALGORITHM_VERSION,
    }


def _sha256(path: Path) -> str:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError as error:
        raise RuntimeError(f"cannot read {path}: {error}") from error


def manifest() -> dict[str, object]:
    try:
        spec = json.loads(_read(OPENAPI))
    except json.JSONDecodeError as error:
        raise RuntimeError(f"{OPENAPI} is not valid JSON: {error}") from error
    info = spec.get("info") if isinstance(spec, dict) else None
    version = info.get("version") if isinstance(info, dict) else None
    return {
        "api_version": str(version or "unknown"),
        "alembic_head": alembic_head(),
        "client_contract": {
            "openapi_sha256": _sha256(OPENAPI),
            "generated_client_sha256": _sha256(GENERATED_CLIENT),
        },
        # The vocabulary the data service and the agent service share; which
        # version of it went live decides what the agent can understand.
        "agent_contract": {
            "events_yaml_sha256": _sha256(AGENT_EVENTS),
            "mcp_tools_yaml_sha256": _sha256(AGENT_MCP_TOOLS),
            "guardrails_yaml_sha256": _sha256(AGENT_GUARDRAILS),
            "agent_http_yaml_sha256": _sha256(AGENT_HTTP),
            "pacing_yaml_sha256": _sha256(AGENT_PACING),
            "eval_baseline_sha256": _sha256(EVAL_BASELINE),
            "skills_index_sha256": _sha256(AGENT_SKILLS_INDEX),
        },
        "derived_algorithm_versions": algorithm_versions(),
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="write the manifest here instead of stdout")
    args = parser.parse_args(argv)
    text = json.dumps(manifest(), indent=2, ensure_ascii=False)
    if args.output is not None:
        args.output.write_text(text + "\n")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
