"use client";

import { useRecomputeStatus } from "@features/data/hooks/useRecomputeStatus";
import { useSyncJob } from "@features/data/hooks/useSyncJobPoll";

/**
 * Lives in the signed-in shell, so every surface learns when data changes.
 *
 * The sync job hook follows a job until it settles and refreshes data-dependent
 * subscriptions once it has published; the recompute hook does the same each
 * time a new result generation is published. Revalidating on focus lets a sync
 * the scheduler started be found when the athlete returns to the tab.
 */
export function DataCompletionListeners() {
  useSyncJob("intervals_icu");
  useRecomputeStatus();
  return null;
}
