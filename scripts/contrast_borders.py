"""Hairline usage scan for `scripts/check_contrast.py` (rule R3, usage layer).

`check_contrast.border_findings` reads `--color-border-subtle` exactly as the
stylesheet declares it. Tailwind's `/NN` opacity modifier multiplies that alpha
where the class is used, so `border-border-subtle/45` paints at 7.65% while the
token still reads 17%: the token check passes and the border stays invisible.
This module measures what a browser would actually paint, class list by class
list.

Reference surface: the page canvas (`--color-surface-sunken`). Every bordered
box in this app sits on the canvas, so a hairline that vanishes against it
vanishes for the reader. `--color-border-dark` is the one exception — it only
ever paints on a `data-surface="dark"` container, so it is measured against the
dark surface in both themes.

Borders wider than 1px are not hairlines: a `border-2` ring around a gauge
pointer is a cut-out, not an edge that has to separate two surfaces, so a class
list carrying an explicit width of 2px or more is skipped.

Split out of `check_contrast.py` to keep that gate within the 250-line limit.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Final

from contrast_lib import Finding, Rgba, contrast, describe, over

BORDER_VISIBLE_MIN: Final = 1.25

# `border-border-subtle/45`, `border-t-border-subtle/75`, `divide-primary/15`
BORDER_UTILITY: Final = re.compile(
    r"^(?P<kind>border|divide)(?:-(?P<side>[trblxy]{1,2}))?-(?P<name>[a-z][a-z0-9-]*)"
    r"(?:/(?P<mod>\d{1,3}))?$"
)
# `border-2`, `border-t-4`, `border-[3px]` — an explicit width, not a hairline.
WIDE_BORDER: Final = re.compile(
    r"^border(?:-(?P<side>[trblxy]{1,2}))?-(?:[2-9]|\[[0-9.]+px\])$"
)
ALL_SIDES: Final = frozenset("trbl")
QUOTES: Final = "\"'`"
# `cn("border-2 …", dark ? "border-surface-card …" : "…")` — the width and the
# colour live in sibling literals of one call, so a class list is a call's
# literals joined, not one literal. `cva(` is deliberately not grouped: its
# variants are separate class lists and must not excuse each other.
GROUPING_CALL: Final = re.compile(r"\b(?:cn|clsx|classNames)\(")


def literals(text: str) -> list[tuple[int, int, str]]:
    """Every quoted literal as `(start offset, start line, body)`."""
    results: list[tuple[int, int, str]] = []
    index = 0
    line = 1
    length = len(text)
    while index < length:
        char = text[index]
        if char == "\n":
            line += 1
            index += 1
            continue
        if char not in QUOTES:
            index += 1
            continue
        quote = char
        start = index
        start_line = line
        buffer: list[str] = []
        cursor = index + 1
        while cursor < length:
            current = text[cursor]
            if current == "\\":
                buffer.append(text[cursor : cursor + 2])
                cursor += 2
                continue
            if current == quote:
                break
            if current == "\n":
                line += 1
                if quote != "`":
                    break
            buffer.append(current)
            cursor += 1
        results.append((start, start_line, "".join(buffer)))
        index = cursor + 1
    return results


def class_lists(text: str) -> list[tuple[int, str]]:
    """`(line, class list)` per element: one entry per `cn()` call or literal."""
    found = literals(text)
    spans: list[tuple[int, int]] = []
    for match in GROUPING_CALL.finditer(text):
        depth = 0
        cursor = match.end() - 1
        while cursor < len(text):
            if text[cursor] == "(":
                depth += 1
            elif text[cursor] == ")":
                depth -= 1
                if depth == 0:
                    break
            cursor += 1
        spans.append((match.end(), cursor))
    grouped: list[tuple[int, str]] = []
    used: set[int] = set()
    for start, end in spans:
        inside = [item for item in found if start <= item[0] < end]
        if not inside:
            continue
        used.update(item[0] for item in inside)
        grouped.append((inside[0][1], " ".join(item[2] for item in inside)))
    grouped.extend((line, body) for start, line, body in found if start not in used)
    return sorted(grouped)


def effective(token: Rgba, modifier: str | None) -> Rgba:
    """The colour a browser paints for `token` with a `/NN` opacity modifier."""
    if modifier is None:
        return token
    try:
        scale = int(modifier) / 100
    except ValueError:
        return token
    return Rgba(token.r, token.g, token.b, token.a * scale)


def sides_of(side: str | None) -> frozenset[str]:
    """Which edges a border utility paints: `x` is left+right, `y` is top+bottom."""
    if not side:
        return ALL_SIDES
    edges: set[str] = set()
    for letter in side:
        edges.update({"l", "r"} if letter == "x" else {"t", "b"} if letter == "y" else {letter})
    return frozenset(edges)


def reference_surface(name: str, light: dict[str, Rgba], dark: dict[str, Rgba]) -> tuple[str, dict[str, Rgba], Rgba] | None:
    """`(theme, table, surface)` the hairline is composited onto."""
    if name == "border-dark":
        table = dark
        surface = table.get("color-surface-dark") or table.get("color-surface-card")
        return ("dark", table, surface) if surface else None
    return None


def scan(
    light: dict[str, Rgba],
    dark: dict[str, Rgba],
    sources: Iterable[tuple[str, str]],
) -> list[Finding]:
    findings: dict[str, Finding] = {}
    for relative, text in sources:
        for line, literal in class_lists(text):
            entries = literal.split()
            wide: frozenset[str] = frozenset()
            for utility in entries:
                match = WIDE_BORDER.match(utility)
                if match is not None:
                    wide |= sides_of(match.group("side"))
            for utility in entries:
                match = BORDER_UTILITY.match(utility)
                if match is None:
                    continue
                kind = match.group("kind")
                if kind == "border" and sides_of(match.group("side")) <= wide:
                    # An explicit width overrides this edge: it is not a hairline.
                    continue
                name, modifier = match.group("name"), match.group("mod")
                token_name = f"color-{name}"
                for theme, table in (("light", light), ("dark", dark)):
                    colour = table.get(token_name)
                    if colour is None:
                        continue
                    special = reference_surface(name, light, dark)
                    if special is not None:
                        theme, table, surface = special
                        colour = table[token_name]
                    else:
                        surface = table.get("color-surface-sunken")
                    if surface is None:
                        continue
                    painted = effective(colour, modifier)
                    gap = contrast(over(painted, surface), surface)
                    if gap >= BORDER_VISIBLE_MIN:
                        continue
                    identity = f"R3|{theme}|{relative}:{line}|{utility}"
                    findings.setdefault(
                        identity,
                        Finding(
                            identity,
                            "R3",
                            theme,
                            f"{relative}:{line}",
                            f"{utility} paints {describe(painted)} over "
                            f"{describe(surface)} = {gap:.2f}:1",
                        ),
                    )
    return sorted(findings.values(), key=lambda finding: finding.key)
