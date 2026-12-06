"""Contract-tier gate definitions.

Split out of `run_gates.py` so that adding a gate does not push the runner past
the repository's 250-line limit. Everything here is declarative: a gate is a
command plus the inputs that invalidate its cached pass.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Final

from gate_execute import Gate

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
API_DIR: Final = REPO_ROOT / "apps" / "api"

CONTRACT_INPUTS: Final = ("contracts", "scripts", "apps/api/src", "apps/web")
GENERATED_OUTPUTS: Final = (
    "apps/api/src/domain/generated",
    "apps/web/shared/config/generated",
)
SIZE_INPUTS: Final = ("apps", "docs", "scripts", "CLAUDE.md", "README.md", "CONTRIBUTING.md")

# The browser measurement gates read the *deployed* app on :31000 with a QA
# token, so they cannot run where no app is deployed. CI declares that with
# MEASURE_ALLOW_SKIP=1, and the runner then reports SKIPPED with a reason
# instead of recording a pass for a measurement that never happened.
MEASUREMENT_OPT_OUT: Final = "MEASURE_ALLOW_SKIP"


def measurement_gate(name: str, script: str) -> Gate:
    """A gate that measures the deployed app; SKIPPED only under an explicit opt-out."""
    opted_out = os.environ.get(MEASUREMENT_OPT_OUT) == "1"
    return Gate(
        "contract",
        name,
        ["node", script],
        REPO_ROOT,
        300,
        skip_reason=(
            f"{MEASUREMENT_OPT_OUT}=1: this gate measures the deployed app on :31000, "
            "which this environment does not run"
            if opted_out
            else None
        ),
        inputs=CONTRACT_INPUTS,
    )


def contract_gates() -> list[Gate]:
    python = str(API_DIR / ".venv/bin/python")
    hint = (
        "generated files differ from the index — if you just ran "
        "generate_data_contract.py or edited generators, commit the output"
    )
    inputs: tuple[str, ...] = CONTRACT_INPUTS
    return [
        Gate("contract", "validate v1 contract", [python, "scripts/validate_data_contract.py", "contracts/v1", "--json"], REPO_ROOT, inputs=inputs),
        Gate("contract", "validate agent contract", [python, "scripts/generate_agent_contract.py", "--json", "--check"], REPO_ROOT, inputs=inputs),
        Gate("contract", "grading contract (CAA / WMA)", [python, "scripts/check_grading_contract.py", "--json"], REPO_ROOT, inputs=inputs),
        Gate(
            "contract",
            "generate semantic registries",
            [python, "scripts/generate_data_contract.py", "contracts/v1", "--json"],
            REPO_ROOT,
            invalidates_snapshot=True,
            inputs=CONTRACT_INPUTS,
            excludes=GENERATED_OUTPUTS,
        ),
        Gate("contract", "check generated registry drift", [python, "scripts/check_generated_data_contract.py", "--json"], REPO_ROOT, inputs=inputs),
        Gate("contract", "metric semantics (web)", [python, "scripts/check_metric_semantics.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "confirmed source examples", [python, "scripts/verify_confirmed_source.py"], REPO_ROOT, inputs=("docs", "scripts")),
        Gate("contract", "design tokens vs DESIGN.md", [python, "scripts/check_design_tokens.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "web tokens (panels, palette, type)", [python, "scripts/check_web_tokens.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "web tokens gate self-test", [python, "scripts/check_web_tokens_selftest.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "token contrast (WCAG AA)", [python, "scripts/check_contrast.py", "--baseline", "scripts/contrast_baseline.json"], REPO_ROOT, inputs=inputs),
        Gate("contract", "contrast gate self-test", [python, "scripts/check_contrast_selftest.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "colour-vision deficiency (ΔE)", [python, "scripts/check_cvd.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "surface ladder visibility", [python, "scripts/check_surface_ladder.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "surface ladder self-test", [python, "scripts/check_surface_ladder_selftest.py"], REPO_ROOT, inputs=inputs),
        measurement_gate("colour area per route", "scripts/check_color_area.mjs"),
        measurement_gate("bundle budget per route", "scripts/check_bundle_budget.mjs"),
        measurement_gate("lighthouse mobile budget", "scripts/check_lighthouse_mobile.mjs"),
        measurement_gate("concentric radius", "scripts/check_concentric_radius.mjs"),
        measurement_gate("type budget per route", "scripts/check_type_budget.mjs"),
        measurement_gate("box styles per route", "scripts/check_box_styles.mjs"),
        measurement_gate("chart contract per route", "scripts/check_chart_contract.mjs"),
        Gate("contract", "algorithm reference values", [python, "scripts/check_algorithm_references.py"], REPO_ROOT, inputs=inputs),
        Gate("contract", "generated files checked in", ["git", "diff", "--exit-code", "--", "apps/api/src/domain/generated", "apps/web/shared/config/generated"], REPO_ROOT, failure_hint=hint, inputs=inputs),
        Gate("contract", "file-size (repo)", ["python3", "scripts/lint_file_size.py"], REPO_ROOT, inputs=SIZE_INPUTS),
    ]
