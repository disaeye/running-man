#!/usr/bin/env python3
"""Reconcile contracts/agent/v1/{mcp-tools,agent-http}.yaml with Python & TS endpoints."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Final

import yaml
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

REPO_ROOT: Final = Path(__file__).resolve().parents[1]
API_SRC: Final = REPO_ROOT / "apps" / "api" / "src"
TS_HTTP_ROUTES_PATH: Final = REPO_ROOT / "apps" / "agent" / "src" / "gateway" / "http-routes.ts"
CONTRACT_PATH: Final = REPO_ROOT / "contracts" / "agent" / "v1" / "mcp-tools.yaml"
HTTP_CONTRACT_PATH: Final = REPO_ROOT / "contracts" / "agent" / "v1" / "agent-http.yaml"


def _ensure_api_on_path() -> None:
    if str(API_SRC) not in sys.path:
        sys.path.insert(0, str(API_SRC))


def load_contract(path: Path = CONTRACT_PATH) -> list[dict[str, Any]]:
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or raw.get("version") != 1:
        raise ValueError(f"{path}: expected version: 1")
    tools = raw.get("mcp_tools")
    if not isinstance(tools, list) or not tools:
        raise ValueError(f"{path}: mcp_tools must be a non-empty list")
    return tools


def _extract_ts_array(source: str, symbol: str) -> list[Any]:
    pattern = rf"export const {re.escape(symbol)}[^=]*=\s*(\[[\s\S]*?\]);"
    match = re.search(pattern, source)
    if not match:
        raise ValueError(f"{TS_HTTP_ROUTES_PATH}: missing {symbol} export")
    cleaned = re.sub(r",(\s*[\]}])", r"\1", match.group(1))
    parsed = json.loads(cleaned)
    if not isinstance(parsed, list):
        raise ValueError(f"{TS_HTTP_ROUTES_PATH}: {symbol} must be an array")
    return parsed


def check_http_drift(http_path: Path = HTTP_CONTRACT_PATH, ts_path: Path = TS_HTTP_ROUTES_PATH) -> list[str]:
    _ensure_api_on_path()
    from presentation.agent.proxy_routes import PROXY_ROUTES

    raw = yaml.safe_load(http_path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or raw.get("version") != 1 or not isinstance(raw.get("proxy_routes"), list):
        return [f"{http_path}: invalid proxy_routes contract"]
    errors: list[str] = []
    expected_proxy = {str(r["path"]): frozenset(str(m) for m in r["methods"]) for r in raw["proxy_routes"]}
    actual_py = {path: frozenset(methods) for path, methods in PROXY_ROUTES}
    if expected_proxy != actual_py:
        errors.append(f"agent-http proxy_routes Python drift: expected={sorted(expected_proxy)} actual={sorted(actual_py)}")

    ts_src = ts_path.read_text(encoding="utf-8")
    actual_ts_proxy = {str(row[0]): frozenset(str(m) for m in row[1]) for row in _extract_ts_array(ts_src, "AGENT_PROXY_ROUTES")}
    if expected_proxy != actual_ts_proxy:
        errors.append(f"agent-http proxy_routes TS drift: expected={sorted(expected_proxy)} actual={sorted(actual_ts_proxy)}")

    expected_svc = {
        str(r["path"]): (frozenset(str(m) for m in r["methods"]), str(r["auth"]))
        for r in raw.get("service_endpoints", [])
    }
    actual_ts_svc = {
        str(row[0]): (frozenset(str(m) for m in row[1]), str(row[2]))
        for row in _extract_ts_array(ts_src, "AGENT_SERVICE_ENDPOINTS")
    }
    if expected_svc != actual_ts_svc:
        errors.append(f"agent-http service_endpoints TS drift: expected={sorted(expected_svc)} actual={sorted(actual_ts_svc)}")
    return errors


def check_drift(path: Path = CONTRACT_PATH, http_path: Path = HTTP_CONTRACT_PATH) -> list[str]:
    _ensure_api_on_path()
    from application.auth.agent_tokens import AgentTokenPolicy, AgentTokenVerifier, AgentVerifierKey
    from application.auth.service_tokens import SCOPE_READ
    from presentation.mcp.server import build_mcp_server

    contract_tools = load_contract(path)
    errors = check_http_drift(http_path)
    exposed_expected: set[str] = set()
    plan_write_tools: set[str] = set()
    for entry in contract_tools:
        name = str(entry.get("name", ""))
        if entry.get("write_class") == "plan":
            plan_write_tools.add(name)
            if entry.get("exposed_to_model") is not False:
                errors.append(f"{name}: write_class=plan tool must have exposed_to_model=false")
        if entry.get("exposed_to_model") is True:
            exposed_expected.add(name)
        params = entry.get("parameters") or {}
        if "user_id" in params or "athlete_id" in params:
            errors.append(f"{name}: contract parameters must not expose user_id/athlete_id")

    pub = Ed25519PrivateKey.generate().public_key()
    policy = AgentTokenPolicy("running-man-api", "mcp", "api-server", frozenset({SCOPE_READ}))
    verifier = AgentTokenVerifier({"check-1": AgentVerifierKey(pub, policy)}, "mcp")
    server = build_mcp_server(verifier)
    live_tools = server._tool_manager.list_tools()  # noqa: SLF001
    live_names = {tool.name for tool in live_tools}
    if live_names != exposed_expected:
        errors.append(f"MCP exposed tool surface mismatch: contract={sorted(exposed_expected)} live={sorted(live_names)}")
    if live_names & plan_write_tools:
        errors.append(f"Plan-write tool registered on MCP server: {sorted(live_names & plan_write_tools)}")
    for tool in live_tools:
        props = (tool.parameters or {}).get("properties", {})
        if "user_id" in props or "athlete_id" in props:
            errors.append(f"{tool.name}: live schema must not expose user_id/athlete_id")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    _ = parser.add_argument("--contract", type=Path, default=CONTRACT_PATH)
    _ = parser.add_argument("--http-contract", type=Path, default=HTTP_CONTRACT_PATH)
    args = parser.parse_args()
    errors = check_drift(args.contract, args.http_contract)
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1
    print(f"Agent contracts OK: {args.contract}, {args.http_contract}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
