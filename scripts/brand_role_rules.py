"""Color-responsibility checks for the shared web token gate."""
from __future__ import annotations

import re

READINESS_BRAND_TEXT = re.compile(r"\btext-accent-strong\b")
WORKOUT_STRAIN_BRAND_ROLE = re.compile(
    r'(?:cardWash:\s*"bg-tint-strain|dotClass:\s*"bg-fill-strain|barClass:\s*"bg-fill-strain|badge:\s*"(?:accent|info)")'
)
NEUTRAL_BADGE_BRAND = re.compile(
    r'(?:info:\s*"[^"]*(?:tint-strain|domain-strain|accent-strong)|accent:\s*"[^"]*(?:tint-strain|domain-strain|accent-strong))'
)
CHART_ROLE_LEGACY_STRAIN = re.compile(r"(?:var\(--color-fill-strain\)|\bbg-fill-strain\b)")


def findings(relative: str, text: str) -> list[str]:
    """Return messages for source-scoped brand-role violations."""
    if relative == "features/today/components/ReadinessHeroParts.tsx" and READINESS_BRAND_TEXT.search(text):
        return ["VDOT is measured data; use neutral text instead of interactive brand violet"]
    if relative == "features/calendar/lib/workout-tone.ts" and WORKOUT_STRAIN_BRAND_ROLE.search(text):
        return ["ordinary strain data must not borrow brand-violet row/dot/badge roles"]
    if relative == "shared/ui/Badge.tsx" and NEUTRAL_BADGE_BRAND.search(text):
        return ["info/accent Badge variants are neutral metadata; only current state may use brand violet"]
    if relative == "features/calendar/components/DailyLoadPulse.tsx" and CHART_ROLE_LEGACY_STRAIN.search(text):
        return ["load series use chart-load, not the legacy brand-violet fill-strain role"]
    return []
