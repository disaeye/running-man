"""Token contrast gate for the web design system.

Static check over `apps/web/app/globals.css`, the JSX that consumes it, and the
`cva` variant tables that define the controls:

* **R3** a hairline that composites to within 1.25:1 of the fill behind it is not
  a border, it is a rumour. Checked twice: once on the declared token (over the
  page canvas), once on every class list that ships, because a `/NN` opacity
  modifier multiplies the declared alpha at the point of use
* **R4** body text reaches WCAG AA 4.5:1 on every page surface
* **R5** text at title3 and above, and graphical objects, reach 3.0:1
* **R6** a variant's label reaches 4.5:1 on the fill that variant paints
* **R7** a variant does not fill with the container's own colour
* **R8** a disabled label stays above 3.0:1 once opacity is composited

Surface-token ordering is deliberately not checked. `surface-base` and
`surface-subtle` are meant to be nearly identical (an inset well inside the
canvas) and `surface-card` equals `surface-raised` on purpose — the raised layer
is chrome floating above everything, and its separation comes from elevation
shadows rather than from a fill. A rule that forced every pair apart would be
rewriting the design, not fixing a defect. R7 is a different question and keeps
its teeth: there the collision is between a control and the surface it is drawn
on, and a control that matches its parent has no shape.

Findings are keyed by rule, theme, location and token pair, so a baseline can be
checked in both directions: a new violation fails, and a baseline entry that no
longer reproduces also fails, which keeps the list shrinking.

Usage:
  scripts/check_contrast.py [--json] [--baseline scripts/contrast_baseline.json]
  scripts/check_contrast.py --write-baseline scripts/contrast_baseline.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Sequence
from dataclasses import asdict
from pathlib import Path
from typing import Final

sys.path.insert(0, str(Path(__file__).resolve().parent))

from contrast_cva import Variant, cva_variants  # noqa: E402
from contrast_borders import scan as border_usage_findings  # noqa: E402
from contrast_lib import Finding, Rgba, contrast, describe, over, tokens  # noqa: E402
from contrast_text import text_findings  # noqa: E402
from contrast_variants import variant_findings  # noqa: E402
from web_stylesheet import read_web_stylesheet  # noqa: E402

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
WEB_ROOT: Final = REPO_ROOT / "apps" / "web"
DEFAULT_BASELINE: Final = REPO_ROOT / "scripts" / "contrast_baseline.json"

THEMES: Final = (("light", ":root"), ("dark", ".dark"))
BORDER_VISIBLE_MIN: Final = 1.25

CONTAINER_TOKENS: Final = ("color-surface-card", "color-surface-base")


def border_findings(colours: dict[str, Rgba], theme: str) -> list[Finding]:
    """Token layer: the declared hairline against the canvas it is painted on.

    The canvas is the reference, not `surface-card`: a card's border is painted
    over whatever sits behind the card, and every bordered box in this app sits
    on the canvas.
    """
    border = colours.get("color-border-subtle")
    canvas = colours.get("color-surface-sunken")
    if border is None or canvas is None:
        return []
    resolved = over(border, canvas)
    gap = contrast(resolved, canvas)
    if gap >= BORDER_VISIBLE_MIN:
        return []
    detail = (
        f"border-subtle {describe(border)} over surface-sunken {describe(canvas)} "
        f"resolves to {describe(resolved)} = {gap:.2f}:1"
    )
    return [
        Finding(
            f"R3|{theme}|globals.css|border-subtle/surface-sunken",
            "R3",
            theme,
            "globals.css",
            detail,
        )
    ]


def read_sources(web_root: Path, repo_root: Path) -> list[tuple[str, str]]:
    """Read each `.tsx` once, without descending into dependency trees."""
    paths = []
    for directory, subdirs, names in os.walk(web_root):
        if "node_modules" in subdirs:
            subdirs.remove("node_modules")
        paths.extend(Path(directory, name) for name in names if name.endswith(".tsx"))
    return [
        (path.relative_to(repo_root).as_posix(), path.read_text(encoding="utf-8"))
        for path in sorted(paths)
    ]


def usage_sources(sources: Sequence[tuple[str, str]]) -> list[tuple[str, str]]:
    return [(path, text) for path, text in sources if ".test." not in Path(path).name]


def variant_tables(sources: Sequence[tuple[str, str]]) -> list[tuple[str, Variant]]:
    """Every `cva` variant entry that carries class names, with its location."""
    return [
        (path, variant)
        for path, text in sources
        if "cva(" in text
        for variant in cva_variants(text)
    ]


def collect() -> list[Finding]:
    css = read_web_stylesheet()
    sources = read_sources(WEB_ROOT, REPO_ROOT)
    tables = variant_tables(sources)
    by_theme = {theme: tokens(css, selector) for theme, selector in THEMES}
    findings: list[Finding] = []
    for theme, _selector in THEMES:
        colours = by_theme[theme]
        containers = {
            name: colours[name] for name in CONTAINER_TOKENS if name in colours
        }
        findings.extend(border_findings(colours, theme))
        findings.extend(text_findings(colours, theme))
        findings.extend(variant_findings(colours, containers, theme, tables))
    findings.extend(
        border_usage_findings(by_theme["light"], by_theme["dark"], usage_sources(sources))
    )
    return findings


def load_baseline(path: Path) -> dict[str, dict[str, str]]:
    if not path.exists():
        raise SystemExit(f"{path} does not exist; create it with --write-baseline")
    payload = json.loads(path.read_text(encoding="utf-8"))
    return {entry["key"]: entry for entry in payload.get("findings", [])}


def write_baseline(path: Path, findings: list[Finding]) -> None:
    entries = sorted(
        (asdict(finding) for finding in findings),
        key=lambda entry: entry["key"],
    )
    path.write_text(
        json.dumps({"findings": entries}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    parser.add_argument("--baseline", type=Path, default=None, help="checked-in baseline")
    parser.add_argument("--write-baseline", type=Path, default=None, help="record current findings")
    args = parser.parse_args(argv[1:])

    findings = collect()
    if args.write_baseline is not None:
        write_baseline(args.write_baseline, findings)
        print(f"wrote {len(findings)} finding(s) to {args.write_baseline}")
        return 0

    baseline = load_baseline(args.baseline) if args.baseline is not None else None
    if baseline is None:
        for finding in findings:
            print(f"[{finding.rule}] {finding.theme:5} {finding.where}: {finding.detail}")
        print(f"\n{len(findings)} finding(s) across {len(THEMES)} themes")
        if args.json:
            print(json.dumps({"findings": [asdict(f) for f in findings]}, ensure_ascii=False))
        return 1 if findings else 0

    current = {finding.key: finding for finding in findings}
    new = [current[key] for key in sorted(current.keys() - baseline.keys())]
    stale = [baseline[key] for key in sorted(baseline.keys() - current.keys())]

    for finding in new:
        print(f"[{finding.rule}] {finding.theme:5} {finding.where}: {finding.detail}")
    for entry in stale:
        print(
            f"[stale] {entry['rule']} {entry['theme']:5} {entry['where']}: "
            f"fixed, remove its baseline entry"
        )
    print(
        f"\n{len(new)} new violation(s), {len(stale)} stale baseline entr(ies), "
        f"{len(current)} open of {len(baseline)} recorded"
    )
    return 1 if new or stale else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
