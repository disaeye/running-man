from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

REPO_ROOT = Path(__file__).parents[3]


def _module() -> ModuleType:
    path = REPO_ROOT / "scripts" / "check_layer_boundaries.py"
    spec = importlib.util.spec_from_file_location("check_layer_boundaries", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_fixture_reports_sql_and_reverse_imports_with_lines_and_rules() -> None:
    module = _module()
    root = REPO_ROOT / "scripts" / "fixtures" / "layer-boundary-violation"

    violations = module.scan(root)

    actual = [
        (str(Path(v.file).relative_to(root)), v.line, v.rule_id) for v in violations
    ]
    assert actual == [
        ("application/leaks_to_presentation.py", 1, "layer-import"),
        ("domain/leaks_to_infra.py", 1, "layer-import"),
        ("infrastructure/leaks_to_application.py", 1, "layer-import"),
        ("infrastructure/leaks_to_application.py", 3, "layer-import"),
        ("presentation/router.py", 2, "presentation-sql"),
        ("presentation/router.py", 3, "presentation-execute"),
    ]


def test_fixture_messages_name_both_layers_and_the_import() -> None:
    module = _module()
    root = REPO_ROOT / "scripts" / "fixtures" / "layer-boundary-violation"

    [violation] = [v for v in module.scan(root) if v.rule_id == "layer-import" and "domain" in v.file]

    assert violation.message == (
        "domain must not import infrastructure "
        "(from infrastructure.auth.settings import settings)"
    )


def test_api_source_tree_has_no_layer_violations() -> None:
    """The real tree must stay clean: this is the same rule ``make lint-api`` runs."""
    module = _module()

    violations = module.scan(REPO_ROOT / "apps" / "api" / "src")

    assert [(v.file, v.line, v.rule_id, v.message) for v in violations] == []
