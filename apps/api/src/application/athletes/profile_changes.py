"""Write a profile edit and its threshold step in one transaction."""

from collections.abc import Mapping
from uuid import UUID

from application.computation.invalidation import record_invalidation
from domain.derived_scopes import ALL_SCOPES, THRESHOLD_CHANGE_SCOPES
from domain.time import today_in_zone
from infrastructure.db.pool import get_pool, open_pool
from infrastructure.repositories.athlete_profiles import AthleteProfileRepo
from infrastructure.repositories.thresholds import ThresholdRepo


async def update_profile(
    athlete_id: UUID,
    profile_values: Mapping[str, object],
    threshold_values: Mapping[str, object],
) -> int:
    if not profile_values and not threshold_values:
        return 0

    await open_pool()
    profiles = AthleteProfileRepo()
    thresholds = ThresholdRepo()
    async with get_pool().connection() as conn:
        if profile_values:
            profile = await profiles.update(athlete_id, profile_values, conn)
            zone = profile.get("timezone") if profile is not None else None
        else:
            # Read the current zone under the same row lock a profile edit takes.
            zone = await profiles.timezone_for_update(athlete_id, conn)

        day_from = None
        if threshold_values:
            effective_from = today_in_zone(zone if isinstance(zone, str) else None)
            await thresholds.upsert(athlete_id, effective_from, threshold_values, conn=conn)
            backfilled = await thresholds.backfill_earlier_gaps(
                athlete_id, effective_from, threshold_values, conn
            )
            # Earlier steps changed too. Conservatively invalidate all history.
            if not backfilled:
                day_from = effective_from

        if "timezone" in profile_values:
            return await record_invalidation(conn, athlete_id, ALL_SCOPES, "profile:timezone")
        if threshold_values:
            return await record_invalidation(
                conn, athlete_id, THRESHOLD_CHANGE_SCOPES, "thresholds", day_from=day_from
            )
        return 0
