"""Rewrite chart call sites to the role tokens in `tokens-roles.css`.

Before P1-1 a chart picked its colour by reaching for whichever semantic token
looked right — pace used `--color-ctl` (fitness), heart rate used
`--color-hr-rest` (resting heart rate), altitude used `--color-weight` (body
weight). Those tokens now exist under role names that say what the colour is
for. This script rewrites a known call site to the role token and leaves
everything else alone, so the migration is reviewable as a diff rather than as
a search-and-replace across the tree.

Usage:
  scripts/migrate_role_tokens.py [--write] [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Final

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
WEB_DIR: Final = REPO_ROOT / "apps" / "web"

# (relative path, what the colour means there, legacy token, role token).
# Each entry is a deliberate decision, not a pattern match: a token that is used
# for its own meaning elsewhere (a fitness curve really is `--color-ctl`) is not
# in this table.
CHART_CALL_SITES: Final = (
    (
        "features/activity/components/ActivityStreamCharts.tsx",
        "pace stream",
        "var(--color-ctl)",
        "var(--color-chart-pace)",
    ),
    (
        "features/activity/components/ActivityStreamCharts.tsx",
        "heart-rate stream",
        "var(--color-hr-rest)",
        "var(--color-chart-heart-rate)",
    ),
    (
        "features/activity/components/ActivityStreamCharts.tsx",
        "altitude stream",
        "var(--color-weight)",
        "var(--color-chart-altitude)",
    ),
)


def plan() -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for relative, meaning, legacy, role in CHART_CALL_SITES:
        path = WEB_DIR / relative
        if not path.exists():
            rows.append({"path": relative, "meaning": meaning, "status": "missing file"})
            continue
        text = path.read_text(encoding="utf-8")
        count = text.count(legacy)
        rows.append(
            {
                "path": relative,
                "meaning": meaning,
                "legacy": legacy,
                "role": role,
                "occurrences": count,
                "status": "already migrated" if count == 0 else "to rewrite",
            }
        )
    return rows


def apply() -> int:
    rewritten = 0
    for relative, _meaning, legacy, role in CHART_CALL_SITES:
        path = WEB_DIR / relative
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        if legacy not in text:
            continue
        path.write_text(text.replace(legacy, role), encoding="utf-8")
        rewritten += 1
    return rewritten


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--write", action="store_true", help="apply the rewrite")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv[1:])

    rows = plan()
    pending = [row for row in rows if row["status"] == "to rewrite"]

    if args.write:
        rewritten = apply()
        rows = plan()
        pending = [row for row in rows if row["status"] == "to rewrite"]
        if not args.json:
            print(f"rewrote {rewritten} file(s)")

    if args.json:
        print(json.dumps({"call_sites": rows, "pending": len(pending)}, ensure_ascii=False, indent=2))
    else:
        for row in rows:
            print(
                f"{row['status']:18} {row['path']}  {row['meaning']}  "
                f"{row.get('legacy', '-')} -> {row.get('role', '-')}  "
                f"x{row.get('occurrences', 0)}"
            )
        print(f"\n{len(pending)} call site(s) still on legacy tokens")
    return 1 if pending and not args.write else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
