#!/usr/bin/env python3
"""Idempotently bootstrap Agent environment secrets in .env and database role/DB.

Never prints secret values to stdout. Intended for `make agent-init`,
`make up-agent`, and `make up-build-agent`.
"""

from __future__ import annotations

import argparse
import base64
import os
import secrets
import shutil
import subprocess
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

ROOT_DIR = Path(__file__).resolve().parents[1]
DEFAULT_ENV_PATH = ROOT_DIR / ".env"


def _parse_env(lines: list[str]) -> dict[str, str]:
    parsed: dict[str, str] = {}
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, val = stripped.split("=", 1)
        parsed[key.strip()] = val.strip()
    return parsed


def _ensure_ed25519_pair(
    values: dict[str, str], kid_key: str, kid_default: str, seed_key: str, pub_key: str,
) -> list[str]:
    changed: list[str] = []
    if not values.get(kid_key):
        values[kid_key] = kid_default
        changed.append(kid_key)
    seed_b64 = values.get(seed_key, "")
    if not seed_b64:
        priv = Ed25519PrivateKey.generate()
        seed_b64 = base64.b64encode(priv.private_bytes_raw()).decode("ascii")
        values[seed_key] = seed_b64
        changed.append(seed_key)
    else:
        priv = Ed25519PrivateKey.from_private_bytes(base64.b64decode(seed_b64))
    expected_pub = base64.b64encode(priv.public_key().public_bytes_raw()).decode("ascii")
    if values.get(pub_key) != expected_pub:
        values[pub_key] = expected_pub
        changed.append(pub_key)
    return changed


def _ensure_no_proxy(values: dict[str, str]) -> bool:
    raw = values.get("NO_PROXY") or "localhost,127.0.0.1,postgres,api,web,host.docker.internal"
    items = [part.strip() for part in raw.split(",") if part.strip()]
    added = False
    for host in ("agent-api", "mcp"):
        if host not in items:
            items.append(host)
            added = True
    if added or not values.get("NO_PROXY"):
        values["NO_PROXY"] = ",".join(items)
        return True
    return False


def _upsert_env_lines(orig_lines: list[str], target: dict[str, str], order: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for raw in orig_lines:
        stripped = raw.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in target:
                out.append(f"{key}={target[key]}\n")
                seen.add(key)
                continue
        out.append(raw if raw.endswith("\n") else f"{raw}\n")
    missing = [key for key in order if key not in seen]
    if missing:
        if out and out[-1].strip():
            out.append("\n")
        out.append("# --- agent (auto-initialized) ---\n")
        for key in missing:
            out.append(f"{key}={target[key]}\n")
    return out


def bootstrap_env(env_path: Path) -> list[str]:
    if not env_path.exists():
        example = ROOT_DIR / ".env.example"
        shutil.copy2(example, env_path)
    lines = env_path.read_text(encoding="utf-8").splitlines(keepends=True)
    values = _parse_env(lines)
    changed: list[str] = []

    defaults = {
        "AGENT_DATABASE_URL": "postgresql://agent_app@postgres:5432/running_man_agent",
        "AGENT_API_URL": "http://agent-api:31005",
        "AGENT_INTERNAL_URL": "http://agent-api:31005/internal/events",
        "AGENT_ADMIN_EMAILS": "disaeye@gmail.com,admin@running.man",
    }
    for key, val in defaults.items():
        if not values.get(key):
            values[key] = val
            changed.append(key)

    for key, gen in (
        ("AGENT_DB_PASSWORD", lambda: secrets.token_urlsafe(24)),
        ("AGENT_SECRETS_KEY", lambda: base64.b64encode(secrets.token_bytes(32)).decode("ascii")),
        ("AGENT_EVENTS_SECRET", lambda: secrets.token_hex(32)),
    ):
        if not values.get(key):
            values[key] = gen()
            changed.append(key)

    changed += _ensure_ed25519_pair(
        values, "AGENT_SIGNING_KID", "api-1", "AGENT_SIGNING_SEED", "AGENT_SIGNING_PUBLIC_KEY",
    )
    changed += _ensure_ed25519_pair(
        values,
        "AGENT_ADMIN_SIGNING_KID",
        "api-admin-1",
        "AGENT_ADMIN_SIGNING_SEED",
        "AGENT_ADMIN_SIGNING_PUBLIC_KEY",
    )
    if not values.get("AGENT_WORKER_KID"):
        values["AGENT_WORKER_KID"] = "worker-1"
        changed.append("AGENT_WORKER_KID")
    if not values.get("AGENT_WORKER_SEED"):
        worker_seed = base64.b64encode(Ed25519PrivateKey.generate().private_bytes_raw()).decode("ascii")
        values["AGENT_WORKER_SEED"] = worker_seed
        values["AGENT_WORKER_PUBLIC_SEED"] = worker_seed
        changed += ["AGENT_WORKER_SEED", "AGENT_WORKER_PUBLIC_SEED"]
    elif not values.get("AGENT_WORKER_PUBLIC_SEED"):
        values["AGENT_WORKER_PUBLIC_SEED"] = values["AGENT_WORKER_SEED"]
        changed.append("AGENT_WORKER_PUBLIC_SEED")

    if _ensure_no_proxy(values):
        changed.append("NO_PROXY")

    ordered = [
        "AGENT_DATABASE_URL", "AGENT_DB_PASSWORD", "AGENT_API_URL", "AGENT_INTERNAL_URL",
        "AGENT_EVENTS_SECRET", "AGENT_SECRETS_KEY", "AGENT_SIGNING_KID", "AGENT_SIGNING_SEED",
        "AGENT_SIGNING_PUBLIC_KEY", "AGENT_ADMIN_SIGNING_KID", "AGENT_ADMIN_SIGNING_SEED",
        "AGENT_ADMIN_SIGNING_PUBLIC_KEY", "AGENT_WORKER_KID", "AGENT_WORKER_SEED",
        "AGENT_WORKER_PUBLIC_SEED", "AGENT_ADMIN_EMAILS", "NO_PROXY",
    ]
    new_text = "".join(_upsert_env_lines(lines, values, ordered))
    env_path.write_text(new_text, encoding="utf-8")
    os.chmod(env_path, 0o600)
    return changed


def _docker_cmd() -> list[str]:
    probe = subprocess.run(["docker", "info"], capture_output=True, check=False)
    return ["docker"] if probe.returncode == 0 else ["sudo", "-n", "docker"]


def bootstrap_db(env_path: Path, container: str) -> None:
    values = _parse_env(env_path.read_text(encoding="utf-8").splitlines(keepends=True))
    pg_user = values.get("POSTGRES_USER") or "postgres"
    pg_db = values.get("POSTGRES_DB") or "postgres"
    agent_pw = values.get("AGENT_DB_PASSWORD") or values.get("WIND_RUNNER_PASSWORD")
    if not agent_pw:
        raise RuntimeError("Missing AGENT_DB_PASSWORD or WIND_RUNNER_PASSWORD in .env")
    docker = _docker_cmd()
    sql = "\n".join([
        "SELECT format('CREATE ROLE agent_app LOGIN PASSWORD %L', :'pw')",
        "WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agent_app') \\gexec",
        "SELECT format('ALTER ROLE agent_app WITH LOGIN PASSWORD %L', :'pw') \\gexec",
        "SELECT 'CREATE DATABASE running_man_agent OWNER agent_app'",
        "WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'running_man_agent') \\gexec",
    ])
    subprocess.run(
        [*docker, "exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", pg_user, "-d", pg_db, "-v", f"pw={agent_pw}"],
        input=sql, text=True, check=True, stdout=subprocess.DEVNULL,
    )
    subprocess.run(
        [*docker, "exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", pg_user, "-d", "running_man_agent"],
        input="CREATE EXTENSION IF NOT EXISTS pgcrypto;\nCREATE EXTENSION IF NOT EXISTS vector;\nCREATE EXTENSION IF NOT EXISTS pg_trgm;\n",
        text=True, check=True, stdout=subprocess.DEVNULL,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap Agent env keys and database")
    parser.add_argument("action", choices=["env", "db"])
    parser.add_argument("--env-file", type=Path, default=DEFAULT_ENV_PATH)
    parser.add_argument("--container", default="running-man-postgres-1")
    args = parser.parse_args()
    if args.action == "env":
        changed = bootstrap_env(args.env_file)
        print("updated:" if changed else "unchanged", ", ".join(changed) if changed else "all agent keys present")
    else:
        bootstrap_db(args.env_file, args.container)
        print(f"initialized running_man_agent database on {args.container}")


if __name__ == "__main__":
    main()
