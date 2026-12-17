#!/usr/bin/env python3
"""Start the API and the MCP sidecar in one container for Railway.

Free-plan Railway allows three services, so the MCP server that the agent
needs shares the API container instead of taking its own service. It listens
on ``MCP_PORT`` (default 31007), reachable from the agent over Railway's
private network only; the public domain targets ``PORT`` (31001).
"""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import time

_STATE: dict[str, bool] = {"shutdown": False}


def _handle_signal(_signum: int, _frame: object) -> None:
    _STATE["shutdown"] = True


def _terminate(processes: list[subprocess.Popen[bytes]]) -> None:
    for process in processes:
        if process.poll() is None:
            process.terminate()
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        if all(process.poll() is not None for process in processes):
            return
        time.sleep(0.2)
    for process in processes:
        if process.poll() is None:
            process.kill()


def main() -> int:
    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    env = os.environ.copy()
    env.setdefault("PYTHONUNBUFFERED", "1")
    api_port = env.get("PORT", "31001")
    mcp_port = env.get("MCP_PORT", "31007")
    forwarded = env.get("FORWARDED_ALLOW_IPS", "*")
    env.setdefault("MCP_HOST", "0.0.0.0")
    env.setdefault("MCP_PORT", mcp_port)

    mcp = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "mcp_main:create_app",
            "--factory",
            "--host",
            "0.0.0.0",
            "--port",
            mcp_port,
            "--proxy-headers",
        ],
        env=env,
    )
    api = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "main:app",
            "--host",
            "0.0.0.0",
            "--port",
            api_port,
            "--proxy-headers",
            "--forwarded-allow-ips",
            forwarded,
        ],
        env=env,
    )
    processes = [api, mcp]
    code = 0
    while not _STATE["shutdown"]:
        for process in processes:
            result = process.poll()
            if result is not None:
                code = result or 0
                _terminate(processes)
                return code
        time.sleep(0.5)
    _terminate(processes)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
