"""Self-test for `scripts/check_web_tokens.py`: proves each rule catches its defect.

A gate that cannot fail is not a gate. Every rule in `web_tokens_rules.py` is fed
a synthetic line that violates it and a fixed line that must pass, so a rule that
stops matching fails here rather than silently letting the defect back in.

Usage:
  scripts/check_web_tokens_selftest.py [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from web_tokens_rules import scan_lines  # noqa: E402

CASES: tuple[tuple[str, str, str, bool], ...] = (
    # (rule, label, source line, must be caught)
    ("panel-glass", "glass outside chrome", '<div className="glass-surface" />', True),
    ("panel-glass", "glass inside chrome", '<div className="glass-surface" />', False),
    ("panel-backdrop-blur", "blur outside chrome", '<div className="backdrop-blur-xl" />', True),
    ("panel-radius", "legacy panel radius", '<div className="bg-surface-card rounded-xl" />', True),
    ("panel-radius", "tokenized panel radius", '<div className="bg-surface-card rounded-2xl" />', False),
    ("arbitrary-radius", "arbitrary radius", '<div className="rounded-[18px]" />', True),
    ("off-scale-radius", "rounded-xs", '<span className="rounded-xs" />', True),
    ("off-scale-radius", "rounded-sm", '<span className="rounded-sm" />', True),
    ("off-scale-radius", "rounded-md", '<span className="rounded-md" />', True),
    ("off-scale-radius", "rounded-3xl", '<span className="rounded-3xl" />', True),
    ("off-scale-radius", "side-only rounded-t", '<span className="rounded-t" />', True),
    ("off-scale-radius", "side rounded-t-md", '<span className="rounded-t-md" />', True),
    ("off-scale-radius", "side rounded-t-3xl", '<span className="rounded-t-3xl" />', True),
    ("off-scale-radius", "responsive rounded-md", '<span className="sm:rounded-md" />', True),
    ("off-scale-radius", "bare rounded", '<span className="rounded" />', True),
    ("off-scale-radius", "rounded-lg is whitelisted", '<span className="rounded-lg" />', False),
    ("off-scale-radius", "rounded-full is whitelisted", '<span className="rounded-full" />', False),
    ("off-scale-radius", "rounded-none is whitelisted", '<span className="rounded-none" />', False),
    ("off-scale-radius", "rounded-t-lg keeps its size", '<span className="rounded-t-lg" />', False),
    ("off-scale-radius", "side pill keeps its size", '<span className="first:rounded-l-full" />', False),
    ("hand-rolled-panel", "painted panel", '<div className="rounded-2xl bg-surface-card p-4" />', True),
    ("hand-rolled-panel", "panel inside shared/ui", '<div className="rounded-2xl bg-surface-card p-4" />', False),
    ("hand-rolled-panel", "card surface on a pill", '<span className="rounded-full bg-surface-card/95" />', False),
    ("card-override", "Card surface repainted", '<Card className="bg-surface-overlay" />', True),
    ("card-override", "Card radius changed", '<PageCard className="rounded-xl" />', True),
    ("card-override", "Card via cn()", '<Card className={cn("bg-tint-warm", gap)} />', True),
    ("card-override", "pill button in the action slot", '<PageCard action={<Button className="rounded-full" />} />', False),
    ("card-override", "layout-only className", '<Card className="h-full justify-between gap-4" />', False),
    ("card-override", "Card inside shared/ui", '<Card className="bg-surface-overlay" />', False),
    ("fill-as-text", "fill used as text", '<span className="text-primary" />', True),
    ("brand-role", "measured VDOT uses brand violet", '<span className="text-accent-strong">47.5</span>', True),
    ("brand-role", "measured VDOT uses neutral ink", '<span className="text-text-primary">47.5</span>', False),
    ("brand-role", "strain row uses brand tint", 'cardWash: "bg-tint-strain/55",', True),
    ("brand-role", "strain row uses neutral surface", 'cardWash: "bg-surface-subtle/85",', False),
    ("brand-role", "strain load bar uses chart-data role", 'barClass: "bg-chart-load",', False),
    ("brand-role", "neutral info Badge reuses violet", 'info: "bg-tint-strain text-accent-strong",', True),
    ("brand-role", "current Badge may use violet", 'current: "bg-tint-strain text-accent-strong",', False),
    ("brand-role", "load chart uses legacy strain fill", 'color: "var(--color-fill-strain)",', True),
    ("brand-role", "load chart uses chart role", 'color: "var(--color-chart-load)",', False),
    ("raw-palette", "raw palette colour", '<div className="bg-emerald-500" />', True),
    ("caption2-cjk", "Chinese at caption2", '<span className="text-caption2">恢复评估</span>', True),
    ("caption2-cjk", "Latin at caption2", '<span className="text-caption2">CTL / FITNESS</span>', False),
    ("empty-placeholder", "em-dash placeholder", '<span>—</span>', True),
    ("no-value-with-unit", "NO_VALUE with a unit", '<span>{NO_VALUE} bpm</span>', True),
)

# Paths that change what a rule means.
CHROME = "shared/layout/BottomTabBar.tsx"
PRIMITIVE = "shared/ui/Card.tsx"
FEATURE = "features/today/components/TodayReadinessCard.tsx"


def path_for(rule: str, label: str) -> str:
    if rule in {"panel-glass", "panel-backdrop-blur"} and "inside chrome" in label:
        return CHROME
    if rule in {"hand-rolled-panel", "card-override"} and "inside shared/ui" in label:
        return PRIMITIVE
    if rule == "brand-role":
        if "VDOT" in label:
            return "features/today/components/ReadinessHeroParts.tsx"
        if "Badge" in label:
            return "shared/ui/Badge.tsx"
        if "chart" in label or "load chart" in label:
            return "features/calendar/components/DailyLoadPulse.tsx"
        return "features/calendar/lib/workout-tone.ts"
    return FEATURE


def run() -> list[str]:
    failures: list[str] = []
    for rule, label, source, must_catch in CASES:
        findings = scan_lines(path_for(rule, label), [source])
        caught = any(finding.rule == rule for finding in findings)
        ok = caught is must_catch
        print(f"[{'ok  ' if ok else 'FAIL'}] {rule:22} {label:34} caught={caught}")
        if not ok:
            failures.append(f"{rule}: {label}")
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
