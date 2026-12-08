"""Self-test for the contrast gates: proves each detector catches its defect.

A gate that cannot fail is not a gate. This script feeds synthetic stylesheets
and class lists to the detectors in `check_contrast.py` / `contrast_borders.py`
and asserts that every defect the rules claim to catch is caught, and that the
fixed version passes. It needs no database and no browser, so it runs in the
fast tier next to the gates it protects.

Usage:
  scripts/check_contrast_selftest.py [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Final

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_contrast import border_findings, read_sources, usage_sources, variant_tables  # noqa: E402
from contrast_borders import scan  # noqa: E402
from contrast_lib import Rgba  # noqa: E402

CANVAS_LIGHT: Final = Rgba(240, 241, 245)
CANVAS_DARK: Final = Rgba(8, 9, 13)
CARD_LIGHT: Final = Rgba(255, 255, 255)
CARD_DARK: Final = Rgba(21, 21, 28)
DARK_SURFACE: Final = Rgba(29, 28, 43)

LIGHT: Final = {
    "color-border-subtle": Rgba(29, 31, 39, 0.17),
    "color-border-dark": Rgba(255, 255, 255, 0.20),
    "color-primary": Rgba(98, 85, 166, 1.0),
    "color-surface-sunken": CANVAS_LIGHT,
    "color-surface-card": CARD_LIGHT,
}
DARK: Final = {
    "color-border-subtle": Rgba(255, 255, 255, 0.16),
    "color-border-dark": Rgba(255, 255, 255, 0.18),
    "color-primary": Rgba(110, 98, 180, 1.0),
    "color-surface-sunken": CANVAS_DARK,
    "color-surface-card": CARD_DARK,
    "color-surface-dark": DARK_SURFACE,
}


def usage(source: str, name: str = "Probe.tsx") -> list[str]:
    return [finding.where for finding in scan(LIGHT, DARK, [(name, source)])]


def check(label: str, condition: bool, failures: list[str]) -> None:
    status = "ok  " if condition else "FAIL"
    print(f"[{status}] {label}")
    if not condition:
        failures.append(label)


def check_source_scan(failures: list[str]) -> None:
    variant = 'const v = cva("base", { variants: { size: { small: "label" } } });'
    with TemporaryDirectory() as directory:
        repo = Path(directory)
        web = repo / "web"
        for folder in ("app", "app/node_modules/dependency", ".next-dev"):
            (web / folder).mkdir(parents=True)
        (web / "app/Card.tsx").write_text(variant, encoding="utf-8")
        (web / "app/Card.test.tsx").write_text(variant, encoding="utf-8")
        (web / ".next-dev/Probe.tsx").write_text("probe", encoding="utf-8")
        (web / "app/node_modules/dependency/Skipped.tsx").write_bytes(b"\xff")
        sources = read_sources(web, repo)

    check(
        "usage scan omits tests and dependencies but keeps the existing directory scope",
        [path for path, _ in usage_sources(sources)] == ["web/.next-dev/Probe.tsx", "web/app/Card.tsx"],
        failures,
    )
    check(
        "variant scan still inspects tests and uses the same source snapshot",
        [path for path, _ in variant_tables(sources)] == ["web/app/Card.test.tsx", "web/app/Card.tsx"],
        failures,
    )


def run() -> list[str]:
    failures: list[str] = []
    check_source_scan(failures)

    # R3 usage layer — the defect that shipped: an opacity modifier halves the
    # declared alpha, so the token-level check passes and the border vanishes.
    caught = usage('const TONE = { default: "border border-border-subtle/45 bg-surface-card" };')
    check("R3 usage catches border-border-subtle/45 in a TONE_CLASS record", bool(caught), failures)
    check(
        "R3 usage reports 1.16:1 for that border",
        any("1.16:1" in finding.detail for finding in scan(LIGHT, DARK, [("Probe.tsx", 'x="border-border-subtle/45"')])),
        failures,
    )
    check(
        "R3 usage accepts the fixed /80 border",
        not usage('className="border border-border-subtle/80 bg-surface-card"'),
        failures,
    )
    check(
        "R3 usage catches an invisible divide-* hairline",
        bool(usage('className="divide-x divide-primary/15"')),
        failures,
    )
    check(
        "R3 usage accepts divide-primary/30",
        not usage('className="divide-x divide-primary/30"'),
        failures,
    )

    # A 2px ring is a cut-out, not an edge between two surfaces: the width and
    # the colour sit in sibling literals of one cn() call.
    ring = (
        'className={cn("absolute size-3.5 rounded-full border-2", '
        'dark ? "border-surface-card bg-on-dark" : "border-surface-card bg-text-primary")}'
    )
    check("R3 usage exempts a border-2 ring across cn() literals", not usage(ring), failures)

    # border-dark only ever paints on a data-surface="dark" container.
    check(
        "R3 usage measures border-dark against the dark surface",
        not usage('className="border border-border-dark"'),
        failures,
    )
    check(
        "R3 usage catches a hairline the wide border does not cover",
        bool(usage('className="border-x-2 border-border-subtle/45"')),
        failures,
    )
    check(
        "R3 usage exempts a hairline an explicit 2px width overrides",
        not usage('className="border-2 border-border-subtle/45"'),
        failures,
    )

    # R3 token layer — reference surface is the canvas, not the card fill.
    weak = dict(LIGHT, **{"color-border-subtle": Rgba(29, 31, 39, 0.05)})
    token_findings = border_findings(weak, "light")
    check("R3 token layer catches a 5% hairline over the canvas", bool(token_findings), failures)
    check(
        "R3 token layer keys the finding to the canvas",
        bool(token_findings) and "surface-sunken" in token_findings[0].key,
        failures,
    )
    check("R3 token layer accepts the shipped 17% token", not border_findings(LIGHT, "light"), failures)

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
