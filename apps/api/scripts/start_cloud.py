#!/usr/bin/env python3
"""Run the API and the MCP sidecar in one Python process for Railway.

Free-plan Railway allows three services with 512 MB RAM each. Running both
ASGI apps on two ports (``PORT`` and ``MCP_PORT``) inside a single Python
process and asyncio loop keeps port/network isolation intact while cutting
duplicate interpreter and DB pool overhead in half.
"""

from __future__ import annotations

import asyncio
import logging
import os
import signal
import sys
from collections.abc import Mapping
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1]
for _path in (APP_DIR, APP_DIR / "src"):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

import uvicorn  # noqa: E402

from infrastructure.db.pool import close_pool, close_sync_pool, open_pool  # noqa: E402

logger = logging.getLogger(__name__)


class _NoSignalServer(uvicorn.Server):
    """Disable Uvicorn's own signal handlers so one loop coordinates both servers."""

    def install_signal_handlers(self) -> None:
        return None


def build_servers(env: Mapping[str, str] | None = None) -> tuple[uvicorn.Server, uvicorn.Server]:
    """Construct the API and MCP Uvicorn servers sharing this process."""
    cfg = os.environ if env is None else env
    api_port = int(cfg.get("PORT", "31001"))
    mcp_port = int(cfg.get("MCP_PORT", "31007"))
    forwarded = cfg.get("FORWARDED_ALLOW_IPS", "*")

    import main as api_main  # noqa: PLC0415
    import mcp_main  # noqa: PLC0415

    api_config = uvicorn.Config(
        api_main.app,
        host="0.0.0.0",
        port=api_port,
        proxy_headers=True,
        forwarded_allow_ips=forwarded,
    )
    mcp_config = uvicorn.Config(
        mcp_main.create_app(),
        host="0.0.0.0",
        port=mcp_port,
        proxy_headers=True,
    )
    return _NoSignalServer(api_config), _NoSignalServer(mcp_config)


async def _serve_both(api_server: uvicorn.Server, mcp_server: uvicorn.Server) -> int:
    shutdown_requested = False

    def _request_shutdown() -> None:
        nonlocal shutdown_requested
        shutdown_requested = True
        api_server.should_exit = True
        mcp_server.should_exit = True

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            loop.add_signal_handler(sig, _request_shutdown)
        except NotImplementedError:
            signal.signal(sig, lambda *_args: _request_shutdown())

    await open_pool()
    try:
        api_task = asyncio.create_task(api_server.serve(), name="uvicorn-api")
        mcp_task = asyncio.create_task(mcp_server.serve(), name="uvicorn-mcp")
        done, pending = await asyncio.wait(
            {api_task, mcp_task}, return_when=asyncio.FIRST_COMPLETED
        )
        api_server.should_exit = True
        mcp_server.should_exit = True
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)

        exit_code = 0
        for task in done:
            exc = task.exception()
            if exc is not None:
                logger.error("server %s crashed: %s", task.get_name(), exc)
                exit_code = 1
            elif not shutdown_requested:
                logger.error("server %s exited unexpectedly", task.get_name())
                exit_code = 1
        return exit_code
    finally:
        close_sync_pool()
        await close_pool()


def main() -> int:
    os.environ.setdefault("PYTHONUNBUFFERED", "1")
    mcp_port = os.environ.get("MCP_PORT", "31007")
    os.environ.setdefault("MCP_HOST", "0.0.0.0")
    os.environ.setdefault("MCP_PORT", mcp_port)
    api_server, mcp_server = build_servers()
    return asyncio.run(_serve_both(api_server, mcp_server))


if __name__ == "__main__":
    raise SystemExit(main())
