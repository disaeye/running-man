"use client";

import useSWR from "swr";
import { callOrvalValidated } from "@shared/api/orval-adapter";
import {
  backfillIntegrationApiV1IntegrationsSourceBackfillPost,
  cancelSyncJobApiV1IntegrationsSourceJobsJobIdCancelPost,
  syncJobByIdApiV1IntegrationsSourceJobsJobIdGet,
  resyncActivityStreamsApiV1ActivitiesActivityIdStreamsSyncPost,
  resyncIntegrationApiV1IntegrationsSourceResyncPost,
  sourceCoverageApiV1IntegrationsSourceCoverageGet,
} from "@shared/api/generated/clients";
import type { BackfillRequest } from "@shared/api/generated/model/backfillRequest.zod";
import { ActivityStreamSyncResponse } from "@shared/api/generated/model/activityStreamSyncResponse.zod";
import { SourceCoverageResponse } from "@shared/api/generated/model/sourceCoverageResponse.zod";
import { SyncJobResponse } from "@shared/api/generated/model/syncJobResponse.zod";
import type { IntegrationSource } from "./useIntegrations";
import {
  isJobActive,
  JOB_POLL_INTERVAL_MS,
  mapJob,
  syncJobKey,
  useSyncJob,
  type SyncJob,
  type SyncJobError,
  type SyncJobStatus,
} from "./useSyncJobPoll";

export {
  isJobActive,
  JOB_POLL_INTERVAL_MS,
  mapJob,
  syncJobKey,
  useSyncJob,
  type SyncJob,
  type SyncJobError,
  type SyncJobStatus,
};

export interface SourceCoverage {
  firstActivityDate: string | null;
  lastActivityDate: string | null;
  activityCount: number;
}

export function jobKey(source: IntegrationSource, jobId: string) {
  return [`/integrations/${source}/jobs/${jobId}`, {}] as const;
}

export function sourceCoverageKey(source: IntegrationSource) {
  return [`/integrations/${source}/coverage`, {}] as const;
}

/**
 * One job, read by the id a trigger returned: the same numbers whether or not a
 * newer job has since become the current one. Re-read every two seconds while active.
 */
export function useSyncJobById(source: IntegrationSource, jobId: string) {
  const { data, error, isLoading, mutate } = useSWR<SyncJob>(
    jobKey(source, jobId),
    {
      shouldRetryOnError: false,
      refreshInterval: (job) => (isJobActive(job) ? JOB_POLL_INTERVAL_MS : 0),
      fetcher: () =>
        callOrvalValidated(
          (f) => syncJobByIdApiV1IntegrationsSourceJobsJobIdGet(source, jobId, {}, f),
          SyncJobResponse,
        ).then(mapJob),
    },
  );
  return {
    job: data ?? null,
    loading: isLoading,
    error: error?.message ?? null,
    reload: () => mutate(),
  };
}

export function useSourceCoverage(source: IntegrationSource) {
  const { data, error, isLoading } = useSWR<SourceCoverage>(
    sourceCoverageKey(source),
    {
      shouldRetryOnError: false,
      fetcher: () =>
        callOrvalValidated(
          (f) => sourceCoverageApiV1IntegrationsSourceCoverageGet(source, {}, f),
          SourceCoverageResponse,
        ).then((raw) => ({
          firstActivityDate: raw.first_activity_date ?? null,
          lastActivityDate: raw.last_activity_date ?? null,
          activityCount: raw.activity_count,
        })),
    },
  );

  return {
    coverage: data ?? null,
    loading: isLoading,
    error: error?.message ?? null,
  };
}

/** Queue a history import; the caller watches the job for progress. */
export async function startBackfill(
  source: IntegrationSource,
  fromDate: string,
): Promise<SyncJob> {
  const body: BackfillRequest = { from_date: fromDate };
  const raw = await callOrvalValidated(
    (f) => backfillIntegrationApiV1IntegrationsSourceBackfillPost(source, body, {}, f),
    SyncJobResponse,
  );
  return mapJob(raw);
}

/** Clear the source's imported data and re-import the athlete's full history. */
export async function resyncIntegration(
  source: IntegrationSource,
): Promise<SyncJob> {
  const raw = await callOrvalValidated(
    (f) => resyncIntegrationApiV1IntegrationsSourceResyncPost(source, {}, f),
    SyncJobResponse,
  );
  return mapJob(raw);
}

/** Ask the running job to stop at its next phase boundary. */
export async function cancelSyncJob(
  source: IntegrationSource,
  jobId: string,
): Promise<SyncJob> {
  const raw = await callOrvalValidated(
    (f) => cancelSyncJobApiV1IntegrationsSourceJobsJobIdCancelPost(source, jobId, {}, f),
    SyncJobResponse,
  );
  return mapJob(raw);
}

/** Re-download one activity's streams; used by the retry action on a failed row. */
export async function retryActivityStreams(activityId: string): Promise<number> {
  const result = await callOrvalValidated(
    (f) =>
      resyncActivityStreamsApiV1ActivitiesActivityIdStreamsSyncPost(activityId, {}, f),
    ActivityStreamSyncResponse,
  );
  return result.streams_inserted;
}
