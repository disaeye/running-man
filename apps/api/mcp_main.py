"""Standalone Streamable HTTP MCP server entry point (ADR-0004, ADR-0010)."""

from __future__ import annotations

import os
from typing import Final

import uvicorn
from starlette.types import ASGIApp

from application.auth import agent_keys
from presentation.mcp.server import mcp_app

DEFAULT_HOST: Final = "127.0.0.1"
DEFAULT_PORT: Final = 31007
DEFAULT_ALLOWED_HOSTS: Final = "mcp:31007,127.0.0.1:31007,localhost:31007"


def allowed_hosts_from_env() -> list[str]:
    raw = os.environ.get("MCP_ALLOWED_HOSTS", DEFAULT_ALLOWED_HOSTS)
    return [host.strip() for host in raw.split(",") if host.strip()]


def create_app() -> ASGIApp:
    """Build the fail-closed authenticated MCP ASGI app from configured trust keys."""
    verifier = agent_keys.mcp_verifier()
    if verifier is None:
        raise RuntimeError(
            "MCP verification keys are not configured "
            "(set AGENT_SIGNING_KID/SEED or AGENT_WORKER_KID/PUBLIC_SEED)"
        )
    return mcp_app(verifier, allowed_hosts=allowed_hosts_from_env())


def main() -> None:
    host = os.environ.get("MCP_HOST", DEFAULT_HOST)
    port = int(os.environ.get("MCP_PORT", str(DEFAULT_PORT)))
    uvicorn.run(create_app(), host=host, port=port, proxy_headers=True)


if __name__ == "__main__":
    main()
