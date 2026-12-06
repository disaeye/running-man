"use client";

import { useEffect, useRef } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { SyncJobResponseOutput } from "@shared/api/generated/model/syncJobResponse.zod";
import { apiFetch } from "@shared/lib/api";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";
import type { IntegrationSource } from "./useIntegrations";

/** How often the job is re-read while it is queued or running. */
export const JOB_POLL_INTERVAL_MS = 2000;

export type SyncJobStatus =
  | "queued"
  | "running"
  | "success"
  | "partial"
  | "failed"
  | "cancelled";

export interface SyncJobError {
  activityId: string;
  message: string;
  /** The phase that failed, so a retry can target it alone. */
  kind: string | null;
}

export interface SyncJob {
  id: string;
  source: string;
  kind: "incremental" | "backfill";
  trigger: string;
  phase: "activities" | "streams" | "wellness" | "weather";
  status: SyncJobStatus;
  windowStart: string | null;
  windowEnd: string | null;
  windowsTotal: number;
  windowsDone: number;
  activitiesSeen: number;
  activitiesUpserted: number;
  activitiesDeduplicated: number;
  streamsInserted: number;
  wellnessDays: number;
  ghostsDeleted: number;
  errorsCount: number;
  errors: SyncJobError[];
  cancelRequested: boolean;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  heartbeatAt: string | null;
  createdAt: string;
}

const JOB_STATUSES: readonly SyncJobStatus[] = [
  "queued",
  "running",
  "success",
  "partial",
  "failed",
  "cancelled",
];
const PHASES: readonly SyncJob["phase"][] = ["activities", "streams", "wellness", "weather"];

export function isJobActive(job: SyncJob | null | undefined): boolean {
  return job?.status === "queued" || job?.status === "running";
}

export function mapJob(raw: SyncJobResponseOutput): SyncJob {
  return {
    id: raw.id,
    source: raw.source,
    kind: raw.kind === "backfill" ? "backfill" : "incremental",
    trigger: raw.trigger,
    phase: PHASES.includes(raw.phase as SyncJob["phase"])
      ? (raw.phase as SyncJob["phase"])
      : "activities",
    status: JOB_STATUSES.includes(raw.status as SyncJobStatus)
      ? (raw.status as SyncJobStatus)
      : "failed",
    windowStart: raw.window_start ?? null,
    windowEnd: raw.window_end ?? null,
    windowsTotal: raw.windows_total,
    windowsDone: raw.windows_done,
    activitiesSeen: raw.activities_seen,
    activitiesUpserted: raw.activities_upserted,
    activitiesDeduplicated: raw.activities_deduplicated,
    streamsInserted: raw.streams_inserted,
    wellnessDays: raw.wellness_days,
    ghostsDeleted: raw.ghosts_deleted,
    errorsCount: raw.errors_count,
    errors: (raw.errors ?? []).map((entry) => ({
      activityId: entry.activity_id,
      message: entry.message,
      kind: entry.kind ?? null,
    })),
    cancelRequested: raw.cancel_requested,
    error: raw.error ?? null,
    startedAt: raw.started_at ?? null,
    finishedAt: raw.finished_at ?? null,
    heartbeatAt: raw.heartbeat_at ?? null,
    createdAt: raw.created_at,
  };
}

export function syncJobKey(source: IntegrationSource) {
  return [`/integrations/${source}/jobs/current`, {}] as const;
}

/**
 * Latest job for a source, re-read every two seconds while one is active.
 *
 * Kept free of the generated Orval/Zod runtime bundle because `DashboardShell`
 * mounts it on every route including `/`.
 */
export function useSyncJob(source: IntegrationSource) {
  const { mutate: globalMutate } = useSWRConfig();
  const seenActiveIdRef = useRef<string | null>(null);
  const { data, error, isLoading, mutate } = useSWR<SyncJob | null>(
    syncJobKey(source),
    {
      shouldRetryOnError: false,
      revalidateOnFocus: true,
      refreshInterval: (job) => (isJobActive(job) ? JOB_POLL_INTERVAL_MS : 0),
      fetcher: () =>
        apiFetch<SyncJobResponseOutput | null>(`/integrations/${source}/jobs/current`).then(
          (raw) => (raw === null ? null : mapJob(raw)),
        ),
    },
  );

  useEffect(() => {
    if (!data) return;
    if (isJobActive(data)) {
      seenActiveIdRef.current = data.id;
      return;
    }
    if (seenActiveIdRef.current !== data.id) return;
    seenActiveIdRef.current = null;
    if (data.status === "success" || data.status === "partial") {
      void invalidateDataCards(globalMutate, source);
    }
  }, [data, globalMutate, source]);

  return {
    job: data ?? null,
    loading: isLoading,
    error: error?.message ?? null,
    reload: () => mutate(),
  };
}
