#!/usr/bin/env python3
"""Layer boundaries for ``apps/api/src``.

Two kinds of rules, both enforced on every ``make lint-api``:

* **SQL placement** — SQL strings and ``execute()`` calls belong in
  infrastructure repositories. The rule is scoped to the presentation layer:
  application-layer SQL is widespread legacy and is not flagged here, so this
  gate stops new leaks at the API edge rather than rewriting the codebase.
* **Import direction** — ``presentation → application → {domain,
  infrastructure}``, ``infrastructure → domain``, ``domain → domain``. Relative
  imports never cross a top-level layer package and are ignored.

Usage: ``check_layer_boundaries.py apps/api/src [--json]``. Exit 1 on any violation.
"""

from __future__ import annotations

import argparse
import ast
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Final

SQL_PREFIXES: Final = ("SELECT", "INSERT", "UPDATE", "DELETE", "WITH")
SQL_MARKERS: Final = (" FROM ", " INTO ", " SET ", " JOIN ")

LAYERS: Final = ("presentation", "application", "domain", "infrastructure")
MAY_IMPORT: Final[dict[str, frozenset[str]]] = {
    "presentation": frozenset({"presentation", "application", "domain", "infrastructure"}),
    "application": frozenset({"application", "domain", "infrastructure"}),
    "infrastructure": frozenset({"domain", "infrastructure"}),
    "domain": frozenset({"domain"}),
}


@dataclass(frozen=True)
class Violation:
    file: str
    line: int
    rule_id: str
    message: str


def layer_of(path: Path, root: Path) -> str | None:
    """The top-level layer package a file sits in, or ``None`` for unlayered files."""
    parts = path.relative_to(root).parts
    if parts and parts[0] in LAYERS:
        return parts[0]
    return root.name if root.name in LAYERS else None


class BoundaryVisitor(ast.NodeVisitor):
    def __init__(self, path: Path, layer: str | None) -> None:
        self.path = path
        self.layer = layer
        self.violations: list[Violation] = []

    def visit_Constant(self, node: ast.Constant) -> None:
        # Unlayered files keep the strictest reading so ad-hoc scans still work.
        if self.layer in (None, "presentation") and isinstance(node.value, str) and _is_sql(node.value):
            self.violations.append(
                Violation(
                    str(self.path),
                    node.lineno,
                    "presentation-sql",
                    "SQL string belongs in infrastructure repositories",
                )
            )
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        if (
            self.layer in (None, "presentation")
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "execute"
        ):
            self.violations.append(
                Violation(
                    str(self.path),
                    node.lineno,
                    "presentation-execute",
                    "Direct execute call belongs in infrastructure repositories",
                )
            )
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if node.level == 0 and node.module is not None:
            self._check_target(node, node.module.split(".", 1)[0])
        self.generic_visit(node)

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            self._check_target(node, alias.name.split(".", 1)[0])

    def _check_target(self, node: ast.stmt, target: str) -> None:
        layer = self.layer
        if layer is None or target not in LAYERS or target in MAY_IMPORT[layer]:
            return
        self.violations.append(
            Violation(
                str(self.path),
                node.lineno,
                "layer-import",
                f"{layer} must not import {target} ({ast.unparse(node)})",
            )
        )


def scan(root: Path) -> list[Violation]:
    files = [root] if root.is_file() else sorted(root.rglob("*.py"))
    scan_root = root if root.is_dir() else root.parent
    violations: list[Violation] = []
    for path in files:
        layer = layer_of(path, scan_root)
        visitor = BoundaryVisitor(path, layer)
        visitor.visit(ast.parse(path.read_text(encoding="utf-8"), filename=str(path)))
        violations.extend(visitor.violations)
    return violations


def _is_sql(value: str) -> bool:
    normalized = f" {value.strip().upper()} "
    return normalized.lstrip().startswith(SQL_PREFIXES) and any(
        marker in normalized for marker in SQL_MARKERS
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    _ = parser.add_argument("roots", nargs="+", type=Path)
    _ = parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    violations = [violation for root in args.roots for violation in scan(root)]
    if args.json:
        print(json.dumps([asdict(violation) for violation in violations]))
    else:
        for violation in violations:
            print(f"{violation.file}:{violation.line}: {violation.rule_id}: {violation.message}")
    return int(bool(violations))


if __name__ == "__main__":
    raise SystemExit(main())
