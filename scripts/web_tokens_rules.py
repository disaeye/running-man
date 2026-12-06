"""Line rules behind `scripts/check_web_tokens.py`.

Each design-system invariant is one small function over a `LineContext`, so a
rule can be read, tested and changed without touching the others. The CLI in
`check_web_tokens.py` owns file discovery, the theme-coverage rule and the
exemption ledger.
"""

from __future__ import annotations

import re
from brand_role_rules import findings as brand_role_findings
from collections.abc import Callable
from dataclasses import dataclass
from typing import Final

# Chrome owns the glass treatment.
GLASS_ALLOWED_PREFIX: Final = "shared/layout/"
# Panel primitives live here; a component outside them must use <Card>.
PRIMITIVE_PREFIX: Final = "shared/ui/"
# The standalone marketing surface uses display-scale type and accent-coloured
# headings on purpose.
FILL_AS_TEXT_EXEMPT_PREFIX: Final = "app/(public)/landing/"

GLASS: Final = re.compile(r"\bglass-surface(-strong)?\b")
BACKDROP_BLUR: Final = re.compile(r"\bbackdrop-blur(?:-[a-z0-9]+|-\[[^\]]+\])?\b")
PANEL_SURFACE: Final = re.compile(r"\b(?:bg-surface-card|bg-card)\b")
LEGACY_PANEL_RADIUS: Final = re.compile(r"\brounded-xl\b")
PANEL_RADIUS: Final = re.compile(r"\brounded-2xl\b")
ARBITRARY_RADIUS: Final = re.compile(r"\brounded(?:-[trblxy]{1,2})?-\[[^\]]+\]")
# The whitelist is rounded-2xl (20) / rounded-xl (14) / rounded-lg (12) /
# rounded-full, plus rounded-none and side variants of those. Every other size
# renders a fifth corner tier: `rounded-xs` (2), `rounded-sm` (4), `rounded-md`
# (8), `rounded-3xl` (28), a bare `rounded` (4) and a side-only `rounded-t` (4).
# `rounded-md` alone had 40 call sites and was never checked, which is how the
# rendered pages kept an 8px tier while every gate stayed green.
SIDE: Final = r"(?:t|b|l|r|tl|tr|bl|br)"
OFF_SCALE_SIZE: Final = r"(?:xs|sm|md|3xl)"
OFF_SCALE_RADIUS: Final = re.compile(
    rf"\brounded(?!-)"
    rf"|\brounded-{OFF_SCALE_SIZE}\b"
    rf"|\brounded-{SIDE}(?![-a-z0-9])"
    rf"|\brounded-{SIDE}-{OFF_SCALE_SIZE}\b"
)
# A radius class only means something inside a class list, so the rule looks at
# quoted literals rather than the whole line: `const rounded = Math.round(...)`
# is an identifier, and flagging it would train reviewers to ignore the gate.
# A template literal's `${...}` interpolation is an expression, not a class, so
# it is stripped before the scan.
CLASS_LIST: Final = re.compile(r"""(?:"([^"]*)"|'([^']*)'|`([^`]*)`)""")
INTERPOLATION: Final = re.compile(r"\$\{[^{}]*\}")
FILL_AS_TEXT: Final = re.compile(r"(?<![\w-])text-(?:primary)(?![\w-])")
PALETTE: Final = re.compile(
    r"\b(?:bg|text|border|ring|from|to|via)-"
    r"(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald"
    r"|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-"
    r"(?:50|[1-9]00|950)\b"
)
# `text-caption2` whose text node (single or multi-line up to 3 lines) carries CJK.
CAPTION2_CJK: Final = re.compile(r"text-caption2[^>]*>\s*([^<{]{1,60})")
CAPTION2_INTERPOLATED_CJK: Final = re.compile(
    r"\{\s*(?:[a-zA-Z_]\w*\.)?(?:label|hint|note|display_line|formatWindow|formatRelativeTime|TRIGGER_LABEL|STATUS_LABEL)\b"
)
CJK: Final = re.compile(r"[\u4e00-\u9fff]")
# Empty-value placeholders other than NO_VALUE.
EMPTY_PLACEHOLDER: Final = re.compile(r"\"—\"|'—'|>—<|\"——\"|'——'|>——<")
NO_VALUE_WITH_UNIT: Final = re.compile(
    r"(?:\$\{NO_VALUE\}|\{\s*NO_VALUE\s*\}|NO_VALUE\s*\+\s*[\"']|[\"']未记录)\s*"
    r"(?:bpm|km|min|/km|kcal|spm|rpm|ms|kg|cm|W|h|m)\b"
)


@dataclass(frozen=True, slots=True)
class Finding:
    rule: str
    path: str
    line: int
    detail: str


@dataclass(frozen=True, slots=True)
class LineContext:
    relative: str
    number: int
    text: str
    lines: list[str]
    is_test: bool

    def finding(self, rule: str, detail: str) -> Finding:
        return Finding(rule, self.relative, self.number, detail)

    @property
    def chrome(self) -> bool:
        return self.relative.startswith(GLASS_ALLOWED_PREFIX)

    @property
    def primitive(self) -> bool:
        return self.relative.startswith(PRIMITIVE_PREFIX)


def caption2_segment(lines: list[str], start_idx: int) -> str | None:
    """Extract the JSX text snippet after the opening tag carrying text-caption2."""
    window = "\n".join(lines[start_idx : min(len(lines), start_idx + 4)])
    pos = window.find("text-caption2")
    if pos == -1:
        return None
    gt = window.find(">", pos)
    if gt == -1:
        return None
    tail = window[gt + 1 :]
    close = tail.find("</")
    return tail[:close] if close != -1 else tail.splitlines()[0]


def rule_glass(ctx: LineContext) -> list[Finding]:
    if ctx.chrome or not GLASS.search(ctx.text):
        return []
    return [ctx.finding("panel-glass", "glass is chrome-only; panels use bg-surface-card")]


def rule_backdrop_blur(ctx: LineContext) -> list[Finding]:
    if ctx.chrome or not BACKDROP_BLUR.search(ctx.text):
        return []
    return [
        ctx.finding(
            "panel-backdrop-blur",
            "backdrop-blur is chrome-only (shared/layout/); panels and sheets use opaque bg-surface-card",
        )
    ]


def rule_panel_radius(ctx: LineContext) -> list[Finding]:
    if not (PANEL_SURFACE.search(ctx.text) and LEGACY_PANEL_RADIUS.search(ctx.text)):
        return []
    return [
        ctx.finding(
            "panel-radius",
            "panel surfaces are rounded-2xl (20px); rounded-xl is the legacy panel radius",
        )
    ]


def rule_arbitrary_radius(ctx: LineContext) -> list[Finding]:
    if ctx.is_test or not ARBITRARY_RADIUS.search(ctx.text):
        return []
    return [
        ctx.finding(
            "arbitrary-radius",
            "use tokenized rounded-* classes (rounded-2xl / rounded-xl / rounded-lg / rounded-full) instead of arbitrary rounded-[...]",
        )
    ]


def rule_off_scale_radius(ctx: LineContext) -> list[Finding]:
    if ctx.is_test:
        return []
    findings: list[Finding] = []
    seen: set[str] = set()
    for quoted in CLASS_LIST.finditer(ctx.text):
        literal = next(group for group in quoted.groups() if group is not None)
        for match in OFF_SCALE_RADIUS.finditer(INTERPOLATION.sub(" ", literal)):
            token = match.group(0)
            if token in seen:
                continue
            seen.add(token)
            findings.append(
                ctx.finding(
                    "off-scale-radius",
                    f"{token} is outside the radius whitelist "
                    "(rounded-2xl 20 / rounded-xl 14 / rounded-lg 12 / rounded-full)",
                )
            )
    return findings


def rule_hand_rolled_panel(ctx: LineContext) -> list[Finding]:
    if ctx.is_test or ctx.primitive:
        return []
    if not (PANEL_SURFACE.search(ctx.text) and PANEL_RADIUS.search(ctx.text)):
        return []
    return [
        ctx.finding(
            "hand-rolled-panel",
            "a panel surface comes from Card; a component that paints "
            "bg-surface-card on a panel radius cannot use its variants",
        )
    ]


# A `<Card …>` opening tag, up to its closing `>`. The attribute body stops at
# the first `>`, so a nested element in the `action` slot cannot be mistaken for
# the card's own className.
CARD_TAG: Final = re.compile(r"<(?:Card|PageCard|HeroCard)\b((?:[^>]|\n)*?)>")
CARD_CLASSNAME: Final = re.compile(r"""className=(?:"([^"]*)"|\{cn\(([^)]*)\)\})""")
# The surface, radius and border belong to Card. Overriding them through
# className produces a box that no longer matches the ladder, which is how 32
# box styles accumulated on the home page.
CARD_OVERRIDE: Final = re.compile(
    r"\b(?:bg-surface-[a-z0-9-]+|bg-card|bg-tint-[a-z]+|rounded-(?:xs|sm|md|lg|xl|2xl|3xl|full))\b"
)


def rule_card_override(ctx: LineContext) -> list[Finding]:
    """A Card's own className may not repaint its surface or change its radius.

    Only the tag's own attributes are scanned, not its `action` / children: a
    pill button inside a card's action slot is not an override of the card.
    """
    if ctx.is_test or ctx.primitive:
        return []
    findings: list[Finding] = []
    for tag in CARD_TAG.finditer(ctx.text):
        attrs = tag.group(1)
        # The card's own className is the one before any nested element: a
        # `<Button className=…>` inside `action={…}` belongs to that button.
        head = attrs.split("<", 1)[0]
        classname = CARD_CLASSNAME.search(head)
        if classname is None:
            continue
        body = classname.group(1) or classname.group(2) or ""
        for match in CARD_OVERRIDE.finditer(body):
            findings.append(
                ctx.finding(
                    "card-override",
                    f"{match.group(0)} overrides a surface Card owns; "
                    "use tone / accent / variant instead of className",
                )
            )
    return findings


def rule_fill_as_text(ctx: LineContext) -> list[Finding]:
    if ctx.relative.startswith(FILL_AS_TEXT_EXEMPT_PREFIX) or not FILL_AS_TEXT.search(ctx.text):
        return []
    return [ctx.finding("fill-as-text", "accent/primary are fills; text uses text-accent-strong")]


def rule_raw_palette(ctx: LineContext) -> list[Finding]:
    return [
        ctx.finding("raw-palette", f"{match.group(0)} is not a design token")
        for match in PALETTE.finditer(ctx.text)
    ]


def rule_caption2_cjk(ctx: LineContext) -> list[Finding]:
    if ctx.is_test or "text-caption2" not in ctx.text:
        return []
    segment = caption2_segment(ctx.lines, ctx.number - 1)
    inline_hit = any(CJK.search(match.group(1)) for match in CAPTION2_CJK.finditer(ctx.text))
    multiline_hit = segment is not None and (
        bool(CJK.search(segment)) or bool(CAPTION2_INTERPOLATED_CJK.search(segment))
    )
    if not (inline_hit or multiline_hit):
        return []
    return [
        ctx.finding(
            "caption2-cjk",
            "text-caption2 is 11px and Latin-only; Chinese starts at text-caption1",
        )
    ]


def rule_brand_role(ctx: LineContext) -> list[Finding]:
    return [ctx.finding("brand-role", message) for message in brand_role_findings(ctx.relative, ctx.text)]


def rule_empty_placeholder(ctx: LineContext) -> list[Finding]:
    if not EMPTY_PLACEHOLDER.search(ctx.text):
        return []
    return [
        ctx.finding(
            "empty-placeholder",
            "use NO_VALUE from @shared/lib/use-data-state for a missing measurement",
        )
    ]


def rule_no_value_with_unit(ctx: LineContext) -> list[Finding]:
    if ctx.is_test or not NO_VALUE_WITH_UNIT.search(ctx.text):
        return []
    return [
        ctx.finding(
            "no-value-with-unit",
            "do not concatenate NO_VALUE or '未记录' directly with a unit string",
        )
    ]


LINE_RULES: Final[tuple[Callable[[LineContext], list[Finding]], ...]] = (
    rule_glass,
    rule_backdrop_blur,
    rule_panel_radius,
    rule_arbitrary_radius,
    rule_off_scale_radius,
    rule_hand_rolled_panel,
    rule_card_override,
    rule_fill_as_text,
    rule_raw_palette,
    rule_caption2_cjk,
    rule_brand_role,
    rule_empty_placeholder,
    rule_no_value_with_unit,
)


def scan_lines(relative: str, lines: list[str], is_test: bool = False) -> list[Finding]:
    findings: list[Finding] = []
    for number, text in enumerate(lines, 1):
        context = LineContext(relative, number, text, lines, is_test)
        for rule in LINE_RULES:
            findings.extend(rule(context))
    return findings
