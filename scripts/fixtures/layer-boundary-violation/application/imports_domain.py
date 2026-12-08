"""Downward and intra-layer imports are allowed: nothing here may be flagged."""

from domain.time import today_in_zone  # type: ignore
from infrastructure.db.pool import get_pool  # type: ignore
from . import leaks_to_presentation  # noqa: F401  (relative, same layer)

today_in_zone
get_pool
