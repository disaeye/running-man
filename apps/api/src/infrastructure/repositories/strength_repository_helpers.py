from __future__ import annotations

from collections.abc import Mapping
from contextlib import nullcontext
from typing import cast

from psycopg import AsyncConnection
from psycopg.rows import DictRow

from infrastructure.db.pool import ConnectionContext, get_pool


def connect(conn: AsyncConnection[DictRow] | None = None) -> ConnectionContext:
    return nullcontext(conn) if conn is not None else get_pool().connection()


def row_dict(row: object) -> dict[str, object]:
    return dict(cast(Mapping[str, object], row))
