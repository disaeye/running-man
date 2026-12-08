"""Recursive JSON document type shared by API contracts and repositories."""

from __future__ import annotations

from typing_extensions import TypeAliasType

JsonDocument = TypeAliasType(
    "JsonDocument",
    "dict[str, JsonDocument] | list[JsonDocument] | str | int | float | bool | None",
)
