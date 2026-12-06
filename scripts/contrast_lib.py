"""Colour maths and token extraction for `scripts/check_contrast.py`.

Split out to keep the gate within the repository's 250-line limit.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Final

HEX: Final = re.compile(r"^#(?P<rgb>[0-9a-fA-F]{6})$")
RGBA: Final = re.compile(
    r"^rgba?\(\s*(?P<r>\d+)\s*,\s*(?P<g>\d+)\s*,\s*(?P<b>\d+)\s*(?:,\s*(?P<a>[\d.]+)\s*)?\)$"
)
OKLCH: Final = re.compile(
    r"^oklch\(\s*(?P<l>[\d.]+)(?P<lp>%?)\s+(?P<c>[\d.]+)\s+(?P<h>[\d.]+)"
    r"(?:\s*/\s*(?P<a>[\d.]+)(?P<ap>%?))?\s*\)$"
)
DECLARATION: Final = re.compile(r"^\s*--color-(?P<name>[a-z0-9-]+)\s*:\s*(?P<value>[^;]+);")
ALIAS: Final = re.compile(r"^var\(\s*--(?P<target>[A-Za-z0-9-]+)\s*\)$")
ALIAS_DEPTH: Final = 8


@dataclass(frozen=True, slots=True)
class Rgba:
    r: int
    g: int
    b: int
    a: float = 1.0


def _oklch_to_srgb(lightness: float, chroma: float, hue_deg: float, alpha: float) -> Rgba:
    hue_rad = math.radians(hue_deg)
    a = chroma * math.cos(hue_rad)
    b = chroma * math.sin(hue_rad)
    l_ = lightness + 0.3963377774 * a + 0.2158037573 * b
    m_ = lightness - 0.1055613458 * a - 0.0638541728 * b
    s_ = lightness - 0.0894841775 * a - 1.2914855480 * b
    l_cubed = l_ ** 3
    m_cubed = m_ ** 3
    s_cubed = s_ ** 3
    r_lin = +4.0767416621 * l_cubed - 3.3077115913 * m_cubed + 0.2309699292 * s_cubed
    g_lin = -1.2684380046 * l_cubed + 2.6097574011 * m_cubed - 0.3413193965 * s_cubed
    b_lin = -0.0041960863 * l_cubed - 0.7034186147 * m_cubed + 1.7076147010 * s_cubed

    def encode(channel: float) -> int:
        clamped = max(0.0, min(1.0, channel))
        srgb = 12.92 * clamped if clamped <= 0.0031308 else 1.055 * (clamped ** (1.0 / 2.4)) - 0.055
        return round(srgb * 255)

    return Rgba(encode(r_lin), encode(g_lin), encode(b_lin), alpha)


def parse_colour(value: str) -> Rgba | None:
    text = value.strip()
    hex_match = HEX.match(text)
    if hex_match:
        digits = hex_match.group("rgb")
        return Rgba(int(digits[0:2], 16), int(digits[2:4], 16), int(digits[4:6], 16))
    rgba_match = RGBA.match(text)
    if rgba_match:
        return Rgba(
            int(rgba_match.group("r")),
            int(rgba_match.group("g")),
            int(rgba_match.group("b")),
            float(rgba_match.group("a") or 1.0),
        )
    oklch_match = OKLCH.match(text)
    if oklch_match:
        lightness = float(oklch_match.group("l"))
        if oklch_match.group("lp") == "%":
            lightness /= 100.0
        alpha = float(oklch_match.group("a")) if oklch_match.group("a") else 1.0
        if oklch_match.group("ap") == "%":
            alpha /= 100.0
        return _oklch_to_srgb(
            lightness,
            float(oklch_match.group("c")),
            float(oklch_match.group("h")),
            alpha,
        )
    return None


def block(css: str, selector: str) -> str:
    """The bodies of every top-level rule with this selector, concatenated.

    A stylesheet may split one selector across several rules (the palette keeps
    its role layer in its own file), and a gate that reads only the first rule
    would silently stop seeing everything declared in the others.
    """
    pattern = re.compile(rf"(?m)^{re.escape(selector)} \{{")
    bodies: list[str] = []
    for match in pattern.finditer(css):
        open_brace = css.find("{", match.start())
        depth = 0
        for index in range(open_brace, len(css)):
            if css[index] == "{":
                depth += 1
            elif css[index] == "}":
                depth -= 1
                if depth == 0:
                    bodies.append(css[open_brace + 1 : index])
                    break
    return "\n".join(bodies)


def tokens(css: str, selector: str) -> dict[str, Rgba]:
    """`--color-<name>` declarations in one block, with `var()` aliases resolved.

    A role token (`--color-status-good`) points at the value it inherits
    (`--color-success`); a gate that skips `var()` would stop seeing every role
    token, which is exactly what the palette restructure introduces. Aliases are
    followed to a concrete colour, and a cycle or an unresolvable target is
    dropped rather than guessed at.
    """
    raw: dict[str, str] = {}
    for line in block(css, selector).splitlines():
        match = DECLARATION.match(line)
        if match is not None:
            raw[match.group("name")] = match.group("value").strip()

    found: dict[str, Rgba] = {}
    for name in raw:
        value = raw[name]
        seen = {name}
        for _ in range(ALIAS_DEPTH):
            alias = ALIAS.match(value)
            if alias is None:
                break
            target = alias.group("target").removeprefix("color-")
            if target in seen or target not in raw:
                value = ""
                break
            seen.add(target)
            value = raw[target]
        colour = parse_colour(value)
        if colour is not None:
            found[f"color-{name}"] = colour
    return found


def _linear(value: int) -> float:
    channel = value / 255.0
    return channel / 12.92 if channel <= 0.03928 else ((channel + 0.055) / 1.055) ** 2.4


def luminance(colour: Rgba) -> float:
    return 0.2126 * _linear(colour.r) + 0.7152 * _linear(colour.g) + 0.0722 * _linear(colour.b)


def contrast(first: Rgba, second: Rgba) -> float:
    high, low = sorted((luminance(first), luminance(second)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def over(colour: Rgba, background: Rgba) -> Rgba:
    """Composite a translucent colour onto an opaque one."""
    if colour.a >= 1.0:
        return colour
    return Rgba(
        round(colour.r * colour.a + background.r * (1 - colour.a)),
        round(colour.g * colour.a + background.g * (1 - colour.a)),
        round(colour.b * colour.a + background.b * (1 - colour.a)),
    )


def describe(colour: Rgba) -> str:
    if colour.a >= 1.0:
        return f"#{colour.r:02x}{colour.g:02x}{colour.b:02x}"
    return f"rgba({colour.r}, {colour.g}, {colour.b}, {colour.a:g})"


def class_literals(path: Path) -> list[tuple[int, str]]:
    """String literals that carry class names, one entry per literal.

    A line usually holds several elements, so joining everything on it pairs a
    text class with a background that belongs to a sibling. Each complete literal
    is one element's class list, which is the only pairing worth measuring.
    """
    text = path.read_text(encoding="utf-8")
    results: list[tuple[int, str]] = []
    index = 0
    line = 1
    length = len(text)
    while index < length:
        char = text[index]
        if char == "\n":
            line += 1
            index += 1
            continue
        if char not in "\"'`":
            index += 1
            continue
        quote = char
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
        prefix = text[max(0, index - 40) : index]
        if "className" in prefix or "cn(" in prefix or "clsx(" in prefix:
            results.append((start_line, "".join(buffer)))
        index = cursor + 1
    return results


@dataclass(frozen=True, slots=True)
class Finding:
    key: str
    rule: str
    theme: str
    where: str
    detail: str
