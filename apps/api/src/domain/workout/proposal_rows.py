"""Turn loose row and mapping values into the typed fields the rules read.

Kept apart from ``proposal_rules`` so the rules themselves stay short enough
to read in one screen. Every helper names what it expected when it refuses.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, datetime


def date_value(value: object) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    raise ValueError(f"expected a date, got {type(value).__name__}")


def optional_date(value: object) -> date | None:
    return None if value is None else date_value(value)


def optional_datetime(value: object) -> datetime | None:
    if value is None or isinstance(value, datetime):
        return value
    raise ValueError(f"expected a datetime or None, got {type(value).__name__}")


def int_value(value: object) -> int:
    if isinstance(value, int | float) and not isinstance(value, bool):
        return int(value)
    raise ValueError(f"expected a number, got {type(value).__name__}")


def optional_int(value: object) -> int | None:
    return None if value is None else int_value(value)


def optional_float(value: object) -> float | None:
    if value is None:
        return None
    if isinstance(value, int | float) and not isinstance(value, bool):
        return float(value)
    raise ValueError(f"expected a number, got {type(value).__name__}")


def str_value(value: object) -> str:
    if isinstance(value, str):
        return value
    raise ValueError(f"expected a string, got {type(value).__name__}")


def optional_str(value: object) -> str | None:
    return None if value is None else str_value(value)


def iterable_value(value: object) -> Iterable[object]:
    if isinstance(value, Iterable):
        return value
    raise ValueError("expected an iterable")
