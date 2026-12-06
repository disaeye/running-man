"""Self-test for `scripts/check_surface_ladder.py`: proves each floor has teeth.

Each rule is fed the values that shipped before `DESIGN.md` §3.1.1 — a card fill
at 1.129:1, a border compositing to 1.154:1, a dark ladder whose card and well
collapse to 1.022:1 — and the fixed values, so a floor that drifts below the
visible threshold fails here instead of shipping.

Usage:
  scripts/check_surface_ladder_selftest.py [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_surface_ladder import evaluate  # noqa: E402
from contrast_lib import Rgba  # noqa: E402

WHITE = Rgba(255, 255, 255)
SHIPPED_LIGHT = {
    "color-surface-sunken": Rgba(240, 241, 245),  # L 0.958, the shipped canvas
    "color-surface-card": WHITE,
    "color-surface-overlay": Rgba(236, 238, 243),
    "color-border-subtle": Rgba(29, 31, 39, 0.17),
}
FIXED_LIGHT = {
    "color-surface-sunken": Rgba(232, 233, 237),  # L 0.935
    "color-surface-card": WHITE,
    "color-surface-overlay": Rgba(236, 238, 243),
    "color-border-subtle": Rgba(29, 31, 39, 0.17),
}
SHIPPED_DARK = {
    "color-surface-sunken": Rgba(8, 9, 13),
    "color-surface-card": Rgba(21, 21, 28),  # L 0.200
    "color-surface-overlay": Rgba(29, 30, 38),
    "color-border-subtle": Rgba(255, 255, 255, 0.16),
}
FIXED_DARK = {
    "color-surface-sunken": Rgba(12, 12, 17),  # L 0.156 (#0C0C11 >= #0B0B0F)
    "color-surface-card": Rgba(35, 36, 43),    # L 0.262
    "color-surface-overlay": Rgba(47, 47, 56), # L 0.310
    "color-tint-strain": Rgba(45, 45, 85),     # L 0.318
    "color-tint-recovery": Rgba(34, 68, 80),   # L 0.365
    "color-tint-sleep": Rgba(43, 50, 67),      # L 0.318
    "color-tint-warm": Rgba(67, 46, 25),       # L 0.320
    "color-border-subtle": Rgba(255, 255, 255, 0.16),
}
COLLAPSED_DARK_TINT = {
    **FIXED_DARK,
    "color-tint-warm": Rgba(47, 30, 12),       # L 0.252 -> 1.04:1 vs card (must fail S4)
}

# (label, palette, theme, rule that must fail or pass, expected ok)
CASES = (
    ("shipped light canvas fails S1", SHIPPED_LIGHT, "light", "S1", False),
    ("fixed light canvas passes S1", FIXED_LIGHT, "light", "S1", True),
    ("shipped dark ladder fails S1", SHIPPED_DARK, "dark", "S1", False),
    ("fixed dark ladder passes S1", FIXED_DARK, "dark", "S1", True),
    ("dark card raised without the well fails S2", SHIPPED_DARK, "dark", "S2", False),
    ("fixed dark ladder passes S2", FIXED_DARK, "dark", "S2", True),
    ("collapsed dark tint-warm fails S4", COLLAPSED_DARK_TINT, "dark", "S4", False),
    ("fixed dark tints pass S4", FIXED_DARK, "dark", "S4", True),
    ("a 5% hairline fails S3", {**FIXED_LIGHT, "color-border-subtle": Rgba(29, 31, 39, 0.05)}, "light", "S3", False),
    ("the shipped 17% hairline passes S3", FIXED_LIGHT, "light", "S3", True),
)


def run() -> list[str]:
    failures: list[str] = []
    for label, palette, theme, rule, expected in CASES:
        matches = [r for r in evaluate(palette, theme=theme) if r["rule"] == rule]
        # For S4 there is one row per tint token; fail when any tint collapses.
        all_ok = all(bool(r["ok"]) for r in matches)
        worst = min((r["ratio"] for r in matches if isinstance(r["ratio"], float)), default=0.0)
        ok = all_ok is expected
        floor = matches[0]["floor"]
        print(f"[{'ok  ' if ok else 'FAIL'}] {label:44} {rule} = {worst}:1 (floor {floor})")
        if not ok:
            failures.append(f"{label} ({rule})")
    return failures


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv[1:])
    failures = run()
    if args.json:
        print(json.dumps({"failures": failures}, ensure_ascii=False))
    print(f"\n{len(failures)} failing self-test(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
