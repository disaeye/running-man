#!/usr/bin/env python3
"""Validate apps/agent/skills/*.md frontmatter and index.yaml parity (I6)."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any, Final

import yaml

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
SKILLS_DIR: Final = REPO_ROOT / "apps" / "agent" / "skills"
MCP_TOOLS_PATH: Final = REPO_ROOT / "contracts" / "agent" / "v1" / "mcp-tools.yaml"

REQUIRED_KEYS: Final = (
    "name",
    "role",
    "version",
    "description",
    "triggers",
    "requiredEvidence",
    "allowedTools",
    "sourcingRequired",
    "exitPaths",
    "budget",
)


def _exposed_tools(path: Path = MCP_TOOLS_PATH) -> set[str]:
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or not isinstance(raw.get("mcp_tools"), list):
        raise ValueError(f"{path}: invalid mcp_tools list")
    return {
        str(entry["name"])
        for entry in raw["mcp_tools"]
        if isinstance(entry, dict) and entry.get("exposed_to_model") is True
    }


def _split_frontmatter(raw: str, path: Path) -> tuple[dict[str, Any], str]:
    norm = raw.replace("\r\n", "\n")
    if not norm.startswith("---\n"):
        raise ValueError(f"{path.name}: missing opening YAML frontmatter '---'")
    end = norm.find("\n---\n", 4)
    if end < 0:
        raise ValueError(f"{path.name}: missing closing YAML frontmatter '---'")
    parsed = yaml.safe_load(norm[4:end])
    if not isinstance(parsed, dict):
        raise ValueError(f"{path.name}: frontmatter must be a mapping")
    return parsed, norm[end + 5 :].strip()


def _validate_budget(budget: Any, where: str, errors: list[str]) -> None:
    if not isinstance(budget, dict):
        errors.append(f"{where}: budget must be a mapping")
        return
    bounds = (("maxTurns", 6), ("maxToolCalls", 10), ("maxSeconds", 120), ("maxCostUsd", 0.30))
    for key, upper in bounds:
        val = budget.get(key)
        if not isinstance(val, (int, float)) or isinstance(val, bool) or val <= 0 or val > upper:
            errors.append(f"{where}: budget.{key} must be in (0, {upper}], got {val!r}")


def _validate_one(md_path: Path, exposed: set[str]) -> tuple[dict[str, Any] | None, list[str]]:
    errors: list[str] = []
    try:
        meta, body = _split_frontmatter(md_path.read_text(encoding="utf-8"), md_path)
    except (OSError, ValueError, yaml.YAMLError) as err:
        return None, [str(err)]
    where = md_path.name
    for key in REQUIRED_KEYS:
        if key not in meta:
            errors.append(f"{where}: missing required key {key!r}")
    if meta.get("name") != md_path.stem:
        errors.append(f"{where}: name {meta.get('name')!r} must match stem {md_path.stem!r}")
    if meta.get("role") not in ("base", "skill"):
        errors.append(f"{where}: role must be 'base' or 'skill'")
    ver = meta.get("version")
    if not isinstance(ver, int) or isinstance(ver, bool) or ver < 1:
        errors.append(f"{where}: version must be positive int, got {ver!r}")
    if not isinstance(meta.get("description"), str) or not meta["description"].strip():
        errors.append(f"{where}: description must be a non-empty string")
    if meta.get("role") == "skill" and (
        not isinstance(meta.get("triggers"), list) or len(meta["triggers"]) == 0
    ):
        errors.append(f"{where}: role=skill requires non-empty triggers")
    allowed = meta.get("allowedTools")
    if not isinstance(allowed, list) or len(allowed) == 0 or any(str(t) not in exposed for t in allowed):
        errors.append(f"{where}: allowedTools must be a non-empty subset of {sorted(exposed)}")
    if not isinstance(meta.get("sourcingRequired"), bool):
        errors.append(f"{where}: sourcingRequired must be boolean")
    if not isinstance(meta.get("exitPaths"), list) or len(meta["exitPaths"]) == 0:
        errors.append(f"{where}: exitPaths must be a non-empty list")
    _validate_budget(meta.get("budget"), where, errors)
    if not body:
        errors.append(f"{where}: markdown body must not be empty")
    return {"file": md_path.name, **meta}, errors


def validate_skills(skills_dir: Path = SKILLS_DIR, mcp_tools_path: Path = MCP_TOOLS_PATH) -> list[str]:
    exposed = _exposed_tools(mcp_tools_path)
    md_files = sorted(skills_dir.glob("*.md"))
    if not md_files:
        return [f"{skills_dir}: no skill markdown files found"]
    errors: list[str] = []
    expected_items: list[dict[str, Any]] = []
    for path in md_files:
        item, item_errs = _validate_one(path, exposed)
        errors.extend(item_errs)
        if item is not None:
            expected_items.append(item)

    index_path = skills_dir / "index.yaml"
    if not index_path.exists():
        return [*errors, f"{index_path}: missing skills index"]
    idx = yaml.safe_load(index_path.read_text(encoding="utf-8"))
    if not isinstance(idx, dict) or idx.get("schema_version") != 2:
        errors.append(f"{index_path}: expected schema_version: 2")
        return errors
    actual_items = idx.get("skills")
    if not isinstance(actual_items, list) or len(actual_items) != len(expected_items):
        errors.append(f"{index_path}: skill entry count mismatch; run npm run skills:index")
        return errors
    compare_keys = ("file", "name", "role", "version", "description", "triggers", "allowedTools", "budget")
    for exp, act in zip(expected_items, actual_items, strict=True):
        if not isinstance(act, dict) or any(exp.get(k) != act.get(k) for k in compare_keys):
            errors.append(f"{index_path}: entry for {exp.get('file')} drifted; run npm run skills:index")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    _ = parser.add_argument("--skills-dir", type=Path, default=SKILLS_DIR)
    _ = parser.add_argument("--mcp-tools", type=Path, default=MCP_TOOLS_PATH)
    args = parser.parse_args()
    errors = validate_skills(args.skills_dir, args.mcp_tools)
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1
    print(f"Skills OK: {args.skills_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
