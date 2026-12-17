import os
from contextlib import AbstractAsyncContextManager
from typing import Any, cast

from psycopg import AsyncConnection
from psycopg.rows import DictRow, dict_row

from infrastructure.auth.settings import settings

_pool: Any = None
_sync_pool: Any = None
ConnectionContext = AbstractAsyncContextManager[AsyncConnection[DictRow]]


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_max_idle() -> float | None:
    raw = os.environ.get("DB_POOL_MAX_IDLE_SECONDS", "").strip()
    if not raw:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if value > 0 else None


def get_pool() -> Any:
    global _pool
    if _pool is None:
        from psycopg_pool import AsyncConnectionPool

        pool_kwargs: dict[str, Any] = {
            "conninfo": settings.database_url,
            "min_size": _env_int("DB_POOL_MIN_SIZE", 2),
            "max_size": 15,
            "timeout": 10,
            "max_lifetime": 600,
            "max_idle": _env_max_idle() or 60.0,
            "kwargs": {
                "row_factory": cast(Any, dict_row),
                "prepare_threshold": None,
                "context": None,
            },
            "open": False,
        }
        _pool = AsyncConnectionPool(**pool_kwargs)
    return _pool


def get_sync_pool() -> Any:
    global _sync_pool
    if _sync_pool is None:
        from psycopg_pool import ConnectionPool

        sync_kwargs: dict[str, Any] = {
            "conninfo": settings.database_url,
            "min_size": _env_int("DB_SYNC_POOL_MIN_SIZE", 1),
            "max_size": 3,
            "timeout": 10,
            "max_lifetime": 600,
            "max_idle": _env_max_idle() or 60.0,
            "kwargs": {
                "prepare_threshold": None,
            },
            "open": True,
        }
        _sync_pool = ConnectionPool(**sync_kwargs)
    return _sync_pool


async def open_pool() -> None:
    pool = get_pool()
    if pool.closed:
        await pool.open()


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def close_sync_pool() -> None:
    global _sync_pool
    if _sync_pool is not None:
        _sync_pool.close()
        _sync_pool = None


async def get_conn() -> AsyncConnection[DictRow]:
    pool = get_pool()
    return await pool.getconn()
