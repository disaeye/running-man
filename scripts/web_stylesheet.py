"""Read the app's stylesheet with its local imports in cascade order."""

from __future__ import annotations

import re
from pathlib import Path

STYLESHEET = Path(__file__).resolve().parents[1] / "apps" / "web" / "app" / "globals.css"
LOCAL_IMPORT = re.compile(r'^@import\s+"(\./[^"\n]+\.css)";[^\S\n]*$', re.MULTILINE)


def read_web_stylesheet() -> str:
    """Expand local CSS only; Tailwind and other package imports stay untouched."""

    def expand(path: Path, stack: tuple[Path, ...] = ()) -> str:
        if path in stack:
            raise ValueError(f"Circular stylesheet import: {path}")
        source = path.read_text(encoding="utf-8")
        return LOCAL_IMPORT.sub(
            lambda match: "\n" + expand((path.parent / match[1]).resolve(), (*stack, path)),
            source,
        )

    return expand(STYLESHEET)
