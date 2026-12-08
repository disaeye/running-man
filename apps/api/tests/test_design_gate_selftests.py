"""The design gates self-test their own detection logic.

They used to run on every ``make check``; now they only run here, with the
rest of the pytest suite, so the fast static gate stays fast.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).parents[3] / "scripts"

pytestmark = pytest.mark.no_db


@pytest.mark.parametrize(
    "script",
    [
        "check_web_tokens_selftest.py",
        "check_contrast_selftest.py",
        "check_surface_ladder_selftest.py",
    ],
)
def test_design_gate_selftest_passes(script: str) -> None:
    result = subprocess.run(
        [sys.executable, str(SCRIPTS / script)],
        check=False,
        capture_output=True,
        text=True,
    )

    assert result.returncode == 0, f"{script} failed:\n{result.stdout}{result.stderr}"
