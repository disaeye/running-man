from __future__ import annotations

import sys
from pathlib import Path

# Thin CLI wrapper preserving the historical script path while keeping one scheduler path.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from application.integrations.scheduler import cli

if __name__ == "__main__":
    raise SystemExit(cli())
