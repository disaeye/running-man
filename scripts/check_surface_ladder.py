"""Surface-ladder gate: a card must be visible against what it sits on.

The shipped design removed card borders and relied on "fill contrast against the
canvas plus a soft shadow". Measured, all three signals were below the visible
threshold: the card fill was 1.129:1 against the canvas, the border composited
to 1.154:1, and the shadow was 3–4.5% alpha. On a phone outdoors the cards
disappeared and only the text remained. `DESIGN.md` §3.1.1 records the decision
that reversed it.

This gate keeps the decision from drifting:

* **S1** a card fill reaches 1.20:1 against the canvas it is painted on
* **S2** a card reaches 1.15:1 against the inset well inside it
* **S3** a hairline token reaches 1.25:1 against the canvas (the R3 threshold,
  restated here so the ladder and the border cannot be fixed in isolation)

Dark mode cannot reach these by lowering the canvas — an OLED panel crushes
near-black steps further — so the dark ladder raises the card instead. The
floors are deliberately modest: they are the point at which an edge becomes
perceptible, not a target to maximise.

Usage:
  scripts/check_surface_ladder.py [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Final

sys.path.insert(0, str(Path(__file__).resolve().parent))

from contrast_lib import Rgba, contrast, over, tokens  # noqa: E402
from web_stylesheet import read_web_stylesheet  # noqa: E402

THEMES: Final = (("light", ":root"), ("dark", ".dark"))

CARD_FILL_MIN: Final = 1.20
CARD_WELL_MIN: Final = 1.15
CARD_TINT_MIN: Final = 1.15
BORDER_MIN: Final = 1.25

# (rule, label, numerator token, denominator token, floor)
CHECKS: Final = (
    ("S1", "card fill vs canvas", "color-surface-card", "color-surface-sunken", CARD_FILL_MIN),
    ("S2", "card vs inset well", "color-surface-card", "color-surface-overlay", CARD_WELL_MIN),
)
DARK_TINTS: Final = (
    ("S4", "card vs tint-strain", "color-surface-card", "color-tint-strain", CARD_TINT_MIN),
    ("S4", "card vs tint-recovery", "color-surface-card", "color-tint-recovery", CARD_TINT_MIN),
    ("S4", "card vs tint-sleep", "color-surface-card", "color-tint-sleep", CARD_TINT_MIN),
    ("S4", "card vs tint-warm", "color-surface-card", "color-tint-warm", CARD_TINT_MIN),
)


def evaluate(colours: dict[str, Rgba], theme: str | None = None) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    checks = CHECKS + (DARK_TINTS if theme == "dark" else ())
    for rule, label, numerator, denominator, floor in checks:
        first, second = colours.get(numerator), colours.get(denominator)
        if first is None or second is None:
            rows.append({"rule": rule, "label": label, "ratio": None, "floor": floor, "ok": False})
            continue
        ratio = contrast(first, second)
        rows.append({"rule": rule, "label": label, "ratio": round(ratio, 3), "floor": floor, "ok": ratio >= floor})

    border = colours.get("color-border-subtle")
    canvas = colours.get("color-surface-sunken")
    if border is None or canvas is None:
        rows.append({"rule": "S3", "label": "border-subtle vs canvas", "ratio": None, "floor": BORDER_MIN, "ok": False})
    else:
        ratio = contrast(over(border, canvas), canvas)
        rows.append(
            {
                "rule": "S3",
                "label": "border-subtle vs canvas",
                "ratio": round(ratio, 3),
                "floor": BORDER_MIN,
                "ok": ratio >= BORDER_MIN,
            }
        )
    return rows


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv[1:])

    css = read_web_stylesheet()
    failures = 0
    payload: dict[str, list[dict[str, object]]] = {}
    for theme, selector in THEMES:
        rows = evaluate(tokens(css, selector), theme=theme)
        payload[theme] = rows
        for row in rows:
            if not row["ok"]:
                failures += 1
            if args.json:
                continue
            ratio = row["ratio"]
            status = "ok " if row["ok"] else "LOW"
            text = f"{ratio:.3f}:1" if isinstance(ratio, float) else "unresolved"
            print(f"[{status}] {theme:5} {row['rule']} {str(row['label']):26} {text} (floor {row['floor']})")

    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print(f"\n{failures} failing check(s) across {len(THEMES)} themes")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
