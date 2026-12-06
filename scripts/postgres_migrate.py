#!/usr/bin/env python3
"""Move the Running Man databases from the 1Panel PostgreSQL container to the
compose-managed one in ``infra/docker`` (pgvector/pgvector:pg18).

Every database access runs inside a container over its local socket (this host
has no client tools; no password on a command line). Standard library only.

    python3 scripts/postgres_migrate.py {dump|restore|test-db|verify|all|switch}

dump/restore move ``wind_runner`` (gzipped under backups/postgres_migrate/),
test-db moves ``wind_runner_test`` as it was, both end at alembic head; verify
compares old and new table by table; switch edits apps/api/.env (``--apply``
writes it, ``--revert`` restores the backup). Cut-over order and the reasons
are in docs/postgres-migration.md; ``verify`` passes only with the services
stopped, because the old cluster takes writes until then.
"""

from __future__ import annotations

import gzip
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Final
from urllib.parse import urlsplit, urlunsplit

ROOT: Final = Path(__file__).resolve().parent.parent
API_DIR: Final = ROOT / "apps" / "api"
API_ENV: Final = API_DIR / ".env"
DUMP_DIR: Final = ROOT / "backups" / "postgres_migrate"
OLD_CONTAINER: Final = os.environ.get("OLD_PG_CONTAINER", "1Panel-postgresql-2bm6")
NEW_CONTAINER: Final = "running-man-postgres"
APP_ROLE: Final = "wind_runner"
APP_DB: Final = "wind_runner"
TEST_DB: Final = "wind_runner_test"
NEW_PORT: Final = 5433
COPY_CHUNK: Final = 4 << 20
_COUNTS_SQL: Final = """
SELECT table_name, (xpath('/row/cnt/text()', query_to_xml(
    format('select count(*) as cnt from %I', table_name), false, true, '')))[1]::text::bigint
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1
"""
_ALEMBIC_SQL: Final = "SELECT version_num FROM alembic_version ORDER BY 1"
_EXT_SQL: Final = "SELECT extname || '@' || extversion FROM pg_extension ORDER BY 1"
_HEAD_PATTERN: Final = re.compile(r'^HEAD_REVISION: Final = "([0-9a-f]+)"', re.M)


@dataclass(frozen=True)
class Facts:
    tables: dict[str, int]
    alembic: list[str]
    extensions: list[str]


def _log(message: str) -> None:
    print(f"[{datetime.now(UTC):%H:%M:%S}] {message}", flush=True)


def _mask(url: str) -> str:
    parts = urlsplit(url)
    netloc = f"{parts.username}:***@{parts.hostname}:{parts.port}"
    return urlunsplit((parts.scheme, netloc, *parts[2:]))


def _with(url: str, port: int, database: str) -> str:
    parts = urlsplit(url)
    netloc = f"{parts.username}:{parts.password}@{parts.hostname}:{port}"
    return urlunsplit((parts.scheme, netloc, f"/{database}", "", ""))


def current_url() -> str:
    """DATABASE_URL as the API reads it (process env first, then apps/api/.env)."""
    if env := os.environ.get("DATABASE_URL"):
        return env
    match = re.search(r"^DATABASE_URL=(.+)$", API_ENV.read_text(encoding="utf-8"), re.M)
    if match is None:
        raise SystemExit(f"no DATABASE_URL in {API_ENV}")
    return match.group(1).strip()


def new_url(database: str) -> str:
    return _with(current_url(), NEW_PORT, database)


def _docker(argv: list[str]) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["sudo", "-n", "docker", *argv], capture_output=True, check=False
    )


def _psql(container: str, user: str, database: str, sql: str) -> str:
    """One statement in a container over its local socket; returns the ``-qAt`` output."""
    proc = _docker(
        ["exec", container, "psql", "-v", "ON_ERROR_STOP=1", "-qAt",
         "-U", user, "-d", database, "-c", sql]
    )
    if proc.returncode != 0:
        err = proc.stderr.decode(errors="replace").strip()
        raise SystemExit(f"{container}: psql failed: {err}")
    return proc.stdout.decode()


def _admin(sql: str) -> None:
    _psql(NEW_CONTAINER, "postgres", "postgres", sql)


def _head_revision() -> str:
    catalog = ROOT / "scripts" / "fresh_schema_catalog.py"
    match = _HEAD_PATTERN.search(catalog.read_text(encoding="utf-8"))
    if match is None:
        raise SystemExit(f"no HEAD_REVISION in {catalog}")
    return match.group(1)


def _alembic(command: str, database: str) -> None:
    """alembic from the API venv against ``database`` on the new cluster."""
    url = new_url(database)
    _log(f"alembic {command} on {database} ({_mask(url)})")
    alembic = API_DIR / ".venv" / "bin" / "alembic"
    proc = subprocess.run(
        [str(alembic), command, "head"],
        cwd=API_DIR, env={**os.environ, "DATABASE_URL": url},  # alembic reads the env first
        capture_output=True, text=True, check=False,
    )
    if proc.returncode != 0:
        raise SystemExit(f"alembic {command} failed: {proc.stderr[-2000:]}")


def _dump_target(database: str) -> Path:
    DUMP_DIR.mkdir(parents=True, exist_ok=True)
    return DUMP_DIR / f"{database}-{datetime.now(UTC):%Y%m%dT%H%M%SZ}.sql.gz"


def _dump_to(container: str, database: str, target: Path) -> None:
    """pg_dump inside ``container`` over its local socket, gzipped to ``target``."""
    proc = subprocess.Popen(
        ["sudo", "-n", "docker", "exec", container,
         "pg_dump", "-U", APP_ROLE, "--no-owner", "-d", database],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    assert proc.stdout is not None and proc.stderr is not None
    with gzip.open(target, "wb", compresslevel=4) as out:
        shutil.copyfileobj(proc.stdout, out, length=COPY_CHUNK)
    err = proc.stderr.read().decode(errors="replace")
    if proc.wait() != 0:
        target.unlink(missing_ok=True)
        raise SystemExit(f"pg_dump {database} failed: {err.strip()}")


def _restore_into(path: Path, database: str) -> None:
    """psql inside the new container, reading the gzipped dump on stdin."""
    with gzip.open(path, "rb") as source:
        proc = subprocess.Popen(
            ["sudo", "-n", "docker", "exec", "-i", NEW_CONTAINER,
             "psql", "-q", "-v", "ON_ERROR_STOP=1", "-U", APP_ROLE, "-d", database],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        assert proc.stdin is not None and proc.stderr is not None
        shutil.copyfileobj(source, proc.stdin, length=COPY_CHUNK)
        proc.stdin.close()
        err = proc.stderr.read().decode(errors="replace")
        if proc.wait() != 0:
            raise SystemExit(f"restore into {database} failed: {err.strip()[-2000:]}")


def _move(database: str) -> None:
    """Dump ``database`` from the old container, recreate it on the new one, restore."""
    target = _dump_target(database)
    _log(f"dumping {OLD_CONTAINER}/{database} -> {target.relative_to(ROOT)}")
    _dump_to(OLD_CONTAINER, database, target)
    _admin(f"DROP DATABASE IF EXISTS {database} WITH (FORCE)")
    _admin(f"CREATE DATABASE {database} OWNER {APP_ROLE}")
    size = target.stat().st_size / 1e6
    _log(f"restoring {target.name} ({size:.1f} MB) -> {NEW_CONTAINER}/{database}")
    _restore_into(target, database)
    _alembic("upgrade", database)


def restore(path: Path) -> None:
    _log(f"restoring {path.name} -> {NEW_CONTAINER}/{APP_DB} (database recreated)")
    _admin(f"DROP DATABASE IF EXISTS {APP_DB} WITH (FORCE)")
    _admin(f"CREATE DATABASE {APP_DB} OWNER {APP_ROLE}")
    _restore_into(path, APP_DB)
    _alembic("upgrade", APP_DB)
    _log("restore ok")


def test_db() -> None:
    """wind_runner_test moves as it was, then to head like the application database.

    The suite depends on reference rows (sport, metric and source definitions,
    the exercise library) that no migration creates; a schema-only clone of the
    application database fails dozens of foreign keys. The old test database is
    the environment the gates were green in, so it is dumped and restored whole.
    """
    _move(TEST_DB)
    _log("test-db ok")


def dump() -> Path:
    target = _dump_target(APP_DB)
    _log(f"dumping {OLD_CONTAINER}/{APP_DB} -> {target.relative_to(ROOT)}")
    _dump_to(OLD_CONTAINER, APP_DB, target)
    _log(f"dump ok: {target.stat().st_size / 1e6:.1f} MB")
    return target


def latest_dump() -> Path:
    dumps = sorted(DUMP_DIR.glob(f"{APP_DB}-*.sql.gz"))
    if not dumps:
        raise SystemExit(f"no dump in {DUMP_DIR}; run dump first")
    return dumps[-1]


def _facts(container: str) -> Facts:
    rows = _psql(container, APP_ROLE, APP_DB, _COUNTS_SQL).splitlines()
    tables = {name: int(count) for name, count in (line.split("|") for line in rows)}
    alembic = _psql(container, APP_ROLE, APP_DB, _ALEMBIC_SQL).split()
    extensions = _psql(container, APP_ROLE, APP_DB, _EXT_SQL).split()
    return Facts(tables, alembic, extensions)


def verify() -> bool:
    old, new = _facts(OLD_CONTAINER), _facts(NEW_CONTAINER)
    missing = sorted(old.tables.keys() - new.tables.keys())
    extra = sorted(new.tables.keys() - old.tables.keys())
    drifted = {
        t: (old.tables[t], new.tables[t]) for t in old.tables.keys() & new.tables.keys()
        if old.tables[t] != new.tables[t]
    }
    _log(f"tables: old={len(old.tables)} new={len(new.tables)} missing={missing} extra={extra}")
    for table, (o, n) in sorted(drifted.items()):
        _log(f"  count differs: {table} old={o} new={n}")
    at_head = new.alembic == [_head_revision()]
    _log(f"alembic: old={old.alembic} new={new.alembic} new_at_head={at_head}")
    _log(f"extensions: old={old.extensions} new={new.extensions}")
    same_ext = old.extensions == new.extensions
    same = not missing and not extra and not drifted and at_head and same_ext
    note = "identical" if same else "DIFFERENT (expected while the old cluster takes writes)"
    _log(f"verify: {note}")
    return same


def switch(apply: bool, revert: bool) -> None:
    before = API_ENV.with_name(".env.before-pg-switch")
    if revert:
        if not before.exists():
            raise SystemExit(f"no backup at {before}")
        shutil.copyfile(before, API_ENV)
        before.unlink()
        _log(f"reverted {API_ENV.name} -> {_mask(current_url())}")
        return
    text = API_ENV.read_text(encoding="utf-8")
    target = re.sub(r"^(DATABASE_URL=.+):5432(/|$)", rf"\1:{NEW_PORT}\2", text, count=1, flags=re.M)
    if target == text:
        _log("nothing to change (already switched?)")
        return
    after = _mask(_with(current_url(), NEW_PORT, APP_DB))
    _log(f"{API_ENV.name}: {_mask(current_url())} -> {after}")
    if not apply:
        _log("dry run; pass --apply to write, then restart running-man-api and "
             "running-man-auto-sync")
        return
    shutil.copyfile(API_ENV, before)
    before.chmod(0o600)
    API_ENV.write_text(target, encoding="utf-8")
    _log("written; backup at apps/api/.env.before-pg-switch (undo with: switch --revert)")


def main(argv: list[str]) -> int:
    command = argv[0] if argv else "help"
    if command == "dump":
        dump()
    elif command == "restore":
        restore(Path(argv[1]) if len(argv) > 1 else latest_dump())
    elif command == "test-db":
        test_db()
    elif command == "verify":
        return 0 if verify() else 1
    elif command == "all":
        restore(dump())
        test_db()
        return 0 if verify() else 1
    elif command == "switch":
        switch(apply="--apply" in argv, revert="--revert" in argv)
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
