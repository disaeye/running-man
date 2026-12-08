"""Database models and Base.

``Base`` is resolved lazily (PEP 562). ``sqlalchemy.orm`` costs ~250 ms to
import and is only needed by the ORM models and Alembic; the runtime path
(``infrastructure.db.pool``, every repository) uses raw psycopg and never
touches it. Importing it eagerly here made every ``import infrastructure.db.*``
pay that cost, so it is deferred until ``Base`` is actually requested.

The real class lives in a separate module so models and Alembic share one
``MetaData`` and static checkers see the same base as runtime callers.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from infrastructure.db._base import Base


def __getattr__(name: str) -> type[Base]:
    """Resolve ``Base`` on first access so SQLAlchemy is not imported eagerly."""
    if name == "Base":
        from infrastructure.db._base import Base  # noqa: PLC0415 — preserve lazy ORM import

        return Base
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = ["Base"]
