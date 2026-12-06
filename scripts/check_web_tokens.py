"""Reject panel styling that bypasses the design tokens.

Design-system invariants checked mechanically (rules live in
`web_tokens_rules.py`, one function per invariant):

  A. `glass-surface` / `backdrop-blur-*` outside `shared/layout/`. Glass is
     chrome only — navigation bar / tab dock.
  B. A panel surface with the wrong radius, or arbitrary `rounded-[...]`
     overrides. Panel radius is 20px (`rounded-2xl`, `--radius-2xl: 1.25rem`);
     `rounded-xl` is the legacy panel radius.
  C. A raw Tailwind palette colour (`bg-emerald-500`, `text-sky-400`).
  D. A colour token declared in `:root` but omitted from `@theme inline`.
  E. `text-caption2` carrying CJK content (at 11px Chinese glyphs smear; CJK
     starts at `text-caption1`), including multi-line / interpolated labels.
  F. Missing measurement concatenated directly with a unit string (`未记录 bpm`).
  G. A radius outside the whitelist. Only `rounded-2xl` (20) / `rounded-xl` (14)
     / `rounded-lg` (12) / `rounded-full` are tokenized, plus `rounded-none`.
     `rounded-xs` (2), `rounded-sm` (4), `rounded-md` (8), `rounded-3xl` (28), a
     bare `rounded` (4) and a side-only `rounded-t` (4) all add a corner tier
     the scale does not have, and each one breaks the concentric rule.
  H. A hand-rolled panel: a card surface (`bg-surface-card` / `bg-card`) painted
     on a panel radius outside `shared/ui/`. Panels come from `Card`, so a
     component that paints its own cannot pick up the accent/tone/hero variants.

Known violations live in `scripts/web_tokens_exemptions.json` and are checked in
both directions: a new violation fails, and an exemption that no longer
reproduces also fails, which keeps the list shrinking. Each entry records the
phase that removes it.

Usage:
  scripts/check_web_tokens.py [--json] [--exemptions PATH] [--write-exemptions PATH]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict
from pathlib import Path
from typing import Final

sys.path.insert(0, str(Path(__file__).resolve().parent))

from web_stylesheet import read_web_stylesheet  # noqa: E402
from web_tokens_rules import Finding, scan_lines  # noqa: E402

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
WEB_DIR: Final = REPO_ROOT / "apps" / "web"
SCAN_ROOTS: Final = (WEB_DIR / "app", WEB_DIR / "features", WEB_DIR / "shared")
SUFFIXES: Final = (".ts", ".tsx")
DEFAULT_EXEMPTIONS: Final = REPO_ROOT / "scripts" / "web_tokens_exemptions.json"


def source_files() -> list[Path]:
    files: list[Path] = []
    for root in SCAN_ROOTS:
        if not root.exists():
            continue
        for path in sorted(root.rglob("*")):
            if path.is_file() and path.suffix in SUFFIXES:
                files.append(path)
    return files


def scan(path: Path) -> list[Finding]:
    return scan_lines(
        path.relative_to(WEB_DIR).as_posix(),
        path.read_text(encoding="utf-8").splitlines(),
        is_test=".test." in path.name or ".spec." in path.name,
    )


def theme_coverage() -> list[Finding]:
    """Colour tokens the utilities cannot see because `@theme inline` omits them."""
    css = read_web_stylesheet()
    declared = _tokens_in_block(css, ":root {")
    exposed = _tokens_in_block(css, "@theme inline {")
    return [
        Finding(
            "theme-coverage",
            "app/globals.css",
            0,
            f"--color-{name} is declared but missing from @theme inline, "
            f"so bg-{name}/text-{name}/border-{name} compile to nothing",
        )
        for name in sorted(declared - exposed)
    ]


def _tokens_in_block(css: str, opener: str) -> set[str]:
    if opener not in css:
        return set()
    body = css.split(opener, 1)[1].split("\n}", 1)[0]
    return set(re.findall(r"^\s*--color-([a-z0-9-]+)\s*:", body, re.M))


def finding_key(finding: Finding) -> str:
    return f"{finding.rule}|{finding.path}|{finding.line}|{finding.detail}"


def load_exemptions(path: Path) -> dict[str, dict[str, object]]:
    if not path.exists():
        raise SystemExit(f"{path} does not exist; create it with --write-exemptions")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise SystemExit(f"{path} is unreadable: {error}") from error
    return {entry["key"]: entry for entry in payload.get("exemptions", [])}


def write_exemptions(path: Path, findings: list[Finding], note: str) -> None:
    unique = {finding_key(finding): finding for finding in findings}
    entries = sorted(
        ({"key": key, **asdict(finding), "remove_by": note} for key, finding in unique.items()),
        key=lambda entry: entry["key"],
    )
    path.write_text(
        json.dumps({"exemptions": entries}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def collect() -> list[Finding]:
    findings: list[Finding] = []
    for path in source_files():
        findings.extend(scan(path))
    findings.extend(theme_coverage())
    return findings


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    parser.add_argument("--exemptions", type=Path, default=DEFAULT_EXEMPTIONS, help="known violations")
    parser.add_argument("--write-exemptions", type=Path, default=None, help="record current findings")
    parser.add_argument("--note", default="unassigned", help="phase that removes each exemption")
    args = parser.parse_args(argv[1:])

    findings = collect()
    if args.write_exemptions is not None:
        write_exemptions(args.write_exemptions, findings, args.note)
        print(f"wrote {len(findings)} exemption(s) to {args.write_exemptions}")
        return 0

    exemptions = load_exemptions(args.exemptions)
    current = {finding_key(f): f for f in findings}
    new = [current[key] for key in sorted(current.keys() - exemptions.keys())]
    stale = [exemptions[key] for key in sorted(exemptions.keys() - current.keys())]

    if args.json:
        print(
            json.dumps(
                {
                    "new": [asdict(f) for f in new],
                    "stale": stale,
                    "open": len(current),
                    "recorded": len(exemptions),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        for finding in new:
            print(f"{finding.path}:{finding.line}: [{finding.rule}] {finding.detail}")
        for entry in stale:
            print(f"[stale] {entry['path']}:{entry['line']}: [{entry['rule']}] fixed, remove its exemption")
        print(
            f"\n{len(new)} new violation(s), {len(stale)} stale exemption(s), "
            f"{len(current)} open of {len(exemptions)} recorded"
        )
    return 1 if new or stale else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
