"""Value objects shared by the activity repositories and the upload pipeline.

Split out of ``activity.py`` to keep that module under the 250 LOC cap, the
same way ``sync_jobs_types.py`` holds the sync job shapes.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class ActivitySyncStats:
    upserted: int = 0
    deduplicated: int = 0
    total_processed: int = 0

    def __add__(self, other: "ActivitySyncStats") -> "ActivitySyncStats":
        return ActivitySyncStats(
            upserted=self.upserted + other.upserted,
            deduplicated=self.deduplicated + other.deduplicated,
            total_processed=self.total_processed + other.total_processed,
        )


@dataclass(frozen=True, slots=True)
class UploadRow:
    """The upserted activity plus the local days the upload may have changed.

    ``previous_local_day`` is set only when the upsert replaced an existing
    activity: the day that row was on before. Together with ``local_day`` it
    bounds the invalidation to the one or two days involved instead of the
    whole history. Both stay out of ``row`` so response models never see them.
    """

    row: dict[str, object]
    local_day: date | None
    previous_local_day: date | None
