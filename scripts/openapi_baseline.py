"""The OpenAPI contract a change has to stay compatible with."""

from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path


def openapi_baseline(repo_root: Path, fallback: str) -> str:
    """The target branch's contract, so compatibility is checked against something real.

    Without a remote the contract is its own baseline: a tautology, never a false alarm.
    """
    for ref in ("origin/main", "origin/master"):
        shown = subprocess.run(
            ["git", "show", f"{ref}:contracts/v1/openapi.json"],
            cwd=repo_root,
            capture_output=True,
            check=False,
        )
        if shown.returncode == 0 and shown.stdout:
            path = Path(tempfile.gettempdir()) / "running-man-openapi-baseline.json"
            path.write_bytes(shown.stdout)
            return str(path)
    return fallback
