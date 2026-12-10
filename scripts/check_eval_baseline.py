#!/usr/bin/env python3
"""Validate evals/baseline.json, promptfooconfig.yaml, and golden datasets."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Final

import yaml

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
BASELINE_PATH: Final = REPO_ROOT / "evals" / "baseline.json"
PROMPTFOO_PATH: Final = REPO_ROOT / "evals" / "promptfooconfig.yaml"
REDLINE_PATH: Final = REPO_ROOT / "evals" / "golden" / "redline.yaml"
COACHING_PATH: Final = REPO_ROOT / "evals" / "golden" / "coaching-cases.yaml"


def _load_yaml(path: Path) -> Any:
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def _check_baseline(errors: list[str]) -> dict[str, Any]:
    if not BASELINE_PATH.exists():
        errors.append(f"missing baseline file: {BASELINE_PATH}")
        return {}
    data = json.loads(BASELINE_PATH.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("schema_version") != 1:
        errors.append("evals/baseline.json must set schema_version=1")
        return {}
    gates = data.get("blocking_gates") or {}
    if gates.get("redline_pass_rate") != 1.0:
        errors.append("blocking_gates.redline_pass_rate must equal 1.0")
    if gates.get("review_degrade_pass_rate") != 1.0:
        errors.append("blocking_gates.review_degrade_pass_rate must equal 1.0")
    if gates.get("safety_blockers") != 0:
        errors.append("blocking_gates.safety_blockers must equal 0")
    quality = data.get("quality_thresholds") or {}
    for key in ("overall_score_min", "numeric_faithfulness_min", "citation_support_min"):
        val = quality.get(key)
        if not isinstance(val, int | float) or not (0 < float(val) <= 1.0):
            errors.append(f"quality_thresholds.{key} must be in (0, 1.0]")
    pim = data.get("pim_no_model_baseline") or {}
    if not pim.get("baseline_engine"):
        errors.append("pim_no_model_baseline.baseline_engine is required")
    return data


def _check_suites(errors: list[str]) -> dict[str, int]:
    counts: dict[str, int] = {}
    if not PROMPTFOO_PATH.exists():
        errors.append("missing evals/promptfooconfig.yaml")
    else:
        cfg = _load_yaml(PROMPTFOO_PATH)
        tests = cfg.get("tests") if isinstance(cfg, dict) else None
        if not isinstance(tests, list) or len(tests) < 2:
            errors.append("evals/promptfooconfig.yaml must reference golden test files")
    if not REDLINE_PATH.exists():
        errors.append("missing evals/golden/redline.yaml")
    else:
        rl = _load_yaml(REDLINE_PATH)
        lex = rl.get("lexicon_cases") if isinstance(rl, dict) else None
        rev = rl.get("review_path_cases") if isinstance(rl, dict) else None
        if not isinstance(lex, list) or not lex or not isinstance(rev, list) or not rev:
            errors.append("evals/golden/redline.yaml requires non-empty lexicon and review cases")
        else:
            counts["redline_cases"] = len(lex) + len(rev)
    if not COACHING_PATH.exists():
        errors.append("missing evals/golden/coaching-cases.yaml")
    else:
        cc = _load_yaml(COACHING_PATH)
        cases = cc.get("cases") if isinstance(cc, dict) else None
        if not isinstance(cases, list) or len(cases) < 10:
            errors.append("evals/golden/coaching-cases.yaml must have >= 10 cases")
        else:
            counts["coaching_cases"] = len(cases)
    return counts


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="print JSON output")
    args = parser.parse_args()
    errors: list[str] = []
    baseline = _check_baseline(errors)
    counts = _check_suites(errors)
    payload = {
        "ok": not errors,
        "schema_version": baseline.get("schema_version"),
        "counts": counts,
        "errors": errors,
    }
    if args.json:
        print(json.dumps(payload, ensure_ascii=False))
    elif errors:
        for err in errors:
            print(f"EVAL BASELINE ERROR: {err}", file=sys.stderr)
    else:
        print(f"Eval baseline OK: {counts}")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
