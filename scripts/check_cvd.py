"""Colour-vision-deficiency gate: key colour pairs must stay separable.

The palette's two most important colours — the interactive violet and the
"good/recovery" blue — are 46° apart in OKLCH hue. Under deuteranopia they
collapse: measured ΔE76 is 3.2, i.e. the same colour. The tinted backgrounds
they paint collapse further (ΔE 0.1). Nothing in the contrast gates can see
this: both colours pass WCAG AA against their own surfaces.

This gate simulates protanopia, deuteranopia and tritanopia (Viénot 1999
matrices on linear sRGB) and requires every key pair to stay at ΔE76 ≥ 12.
`scripts/cvd_baseline.json` records the current minimum per pair so a
regression fails even while the palette is still being fixed; an improvement is
reported and asks for a baseline refresh.

Usage:
  scripts/check_cvd.py [--json] [--baseline scripts/cvd_baseline.json]
  scripts/check_cvd.py --write-baseline scripts/cvd_baseline.json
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

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
DEFAULT_BASELINE: Final = REPO_ROOT / "scripts" / "cvd_baseline.json"
THEMES: Final = (("light", ":root"), ("dark", ".dark"))

# Viénot, Brettel & Mollon (1999), applied to linear sRGB.
MATRICES: Final = {
    "normal": ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0)),
    "protan": ((0.152286, 1.052583, -0.204868), (0.114503, 0.786281, 0.099216), (-0.003882, -0.048116, 1.051998)),
    "deutan": ((0.367322, 0.860646, -0.227968), (0.280085, 0.672501, 0.047413), (-0.01182, 0.04294, 0.968881)),
    "tritan": ((1.255528, -0.076749, -0.178779), (-0.078411, 0.930809, 0.147602), (0.004733, 0.691367, 0.3039)),
}
VISIONS: Final = tuple(MATRICES)

# (label, first token, second token, floor). Pairs that carry meaning on their
# own: a reader must be able to tell them apart without any other cue.
PAIRS: Final = (
    ("interactive vs status-good", "color-accent-strong", "color-domain-recovery", 12.0),
    ("tint: strain vs recovery", "color-tint-strain", "color-tint-recovery", 12.0),
    ("text: secondary vs muted", "color-text-secondary", "color-text-muted", 12.0),
    ("zone 1 vs 2", "color-zone-1", "color-zone-2", 12.0),
    ("zone 2 vs 3", "color-zone-2", "color-zone-3", 12.0),
    ("zone 3 vs 4", "color-zone-3", "color-zone-4", 12.0),
    ("zone 4 vs 5", "color-zone-4", "color-zone-5", 12.0),
)
SERIES_TOKENS: Final = tuple(f"color-series-{index}" for index in range(1, 7))
SERIES_FLOOR: Final = 12.0
SERIES_BRAND_FLOOR: Final = 15.0
SERIES_STATUS_FLOOR: Final = 10.0
SERIES_SURFACE_FLOOR: Final = 3.0
STATUS_TOKENS: Final = ("color-domain-recovery", "color-domain-warm", "color-error")


def _linear(channel: int) -> float:
    value = channel / 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def _lab(colour: Rgba, vision: str) -> tuple[float, float, float]:
    linear = (_linear(colour.r), _linear(colour.g), _linear(colour.b))
    matrix = MATRICES[vision]
    simulated = [
        max(0.0, min(1.0, sum(row[index] * linear[index] for index in range(3))))
        for row in matrix
    ]
    x = 0.4124564 * simulated[0] + 0.3575761 * simulated[1] + 0.1804375 * simulated[2]
    y = 0.2126729 * simulated[0] + 0.7151522 * simulated[1] + 0.0721750 * simulated[2]
    z = 0.0193339 * simulated[0] + 0.1191920 * simulated[1] + 0.9503041 * simulated[2]

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116

    return (116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z)))


def delta_e(first: Rgba, second: Rgba, vision: str = "normal") -> float:
    a, b = _lab(first, vision), _lab(second, vision)
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) ** 0.5


def min_delta_e(first: Rgba, second: Rgba) -> float:
    return min(delta_e(first, second, vision) for vision in VISIONS)


def measure(theme: str, colours: dict[str, Rgba]) -> dict[str, float]:
    """Every key pair's minimum ΔE across the four visions, plus series checks."""
    measured: dict[str, float] = {}
    for label, first, second, _floor in PAIRS:
        if first in colours and second in colours:
            measured[f"{theme}|{label}"] = round(min_delta_e(colours[first], colours[second]), 1)
    series = [colours[name] for name in SERIES_TOKENS if name in colours]
    if len(series) >= 2:
        pairs = [
            min_delta_e(series[i], series[j])
            for i in range(len(series))
            for j in range(i + 1, len(series))
        ]
        measured[f"{theme}|series pairwise"] = round(min(pairs), 1)
        brand = colours.get("color-primary")
        if brand is not None:
            measured[f"{theme}|series vs brand"] = round(min(min_delta_e(s, brand) for s in series), 1)
        statuses = [colours[name] for name in STATUS_TOKENS if name in colours]
        if statuses:
            measured[f"{theme}|series vs status"] = round(
                min(min_delta_e(s, status) for s in series for status in statuses), 1
            )
        surface = colours.get("color-surface-card")
        if surface is not None:
            measured[f"{theme}|series vs surface contrast"] = round(
                min(contrast(s, surface) for s in series), 2
            )
    return measured


def floors() -> dict[str, float]:
    table = {f"{label}": floor for label, _f, _s, floor in PAIRS}
    table["series pairwise"] = SERIES_FLOOR
    table["series vs brand"] = SERIES_BRAND_FLOOR
    table["series vs status"] = SERIES_STATUS_FLOOR
    table["series vs surface contrast"] = SERIES_SURFACE_FLOOR
    return table


def floor_for(key: str) -> float | None:
    label = key.split("|", 1)[1]
    return floors().get(label)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    parser.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE)
    parser.add_argument("--write-baseline", type=Path, default=None)
    args = parser.parse_args(argv[1:])

    css = read_web_stylesheet()
    measured: dict[str, float] = {}
    for theme, selector in THEMES:
        measured.update(measure(theme, tokens(css, selector)))

    if args.write_baseline is not None:
        args.write_baseline.write_text(
            json.dumps({"measured": measured}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"wrote {len(measured)} measurement(s) to {args.write_baseline}")
        return 0

    baseline: dict[str, float] = {}
    if args.baseline.exists():
        try:
            baseline = json.loads(args.baseline.read_text(encoding="utf-8")).get("measured", {})
        except (OSError, json.JSONDecodeError) as error:
            raise SystemExit(f"{args.baseline} is unreadable: {error}") from error

    regressed: list[str] = []
    improved: list[str] = []
    for key in sorted(measured):
        floor = floor_for(key)
        value = measured[key]
        status = "ok " if floor is None or value >= floor else "low"
        note = ""
        if key in baseline:
            if value < baseline[key] - 0.05:
                regressed.append(f"{key}: {baseline[key]} -> {value}")
                note = " REGRESSED"
            elif value > baseline[key] + 0.05:
                improved.append(f"{key}: {baseline[key]} -> {value}")
                note = " improved, refresh the baseline"
        if args.json:
            continue
        floor_text = f"floor {floor}" if floor is not None else "no floor"
        print(f"[{status}] {key:48} ΔE {value:6} ({floor_text}){note}")

    missing = [name for name in SERIES_TOKENS if name not in tokens(css, ":root")]
    if missing and not args.json:
        print(f"\nseries tokens not declared yet ({len(missing)} of 6) — P1-2 lands them")

    if args.json:
        print(
            json.dumps(
                {"measured": measured, "regressed": regressed, "improved": improved},
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        print(
            f"\n{len(regressed)} regression(s), {len(improved)} improvement(s), "
            f"{len(measured)} pair(s) measured"
        )
    return 1 if regressed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
