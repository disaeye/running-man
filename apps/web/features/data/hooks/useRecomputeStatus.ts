"use client";

import { useEffect, useRef } from "react";
import useSWR, { useSWRConfig } from "swr";
import type { RecomputeJobStatusResponseOutput } from "@shared/api/generated/model/recomputeJobStatusResponse.zod";
import { apiFetch } from "@shared/lib/api";
import { invalidateDataCards } from "@features/data/lib/invalidate-after-sync";

export const RECOMPUTE_ACTIVE_POLL_MS = 2_000;
export const RECOMPUTE_IDLE_POLL_MS = 30_000;

export function recomputePollInterval(data?: RecomputeJobStatusResponseOutput): number {
  return data?.status === "pending" || data?.status === "running"
    ? RECOMPUTE_ACTIVE_POLL_MS
    : RECOMPUTE_IDLE_POLL_MS;
}

export function useRecomputeStatus() {
  const { mutate: globalMutate } = useSWRConfig();
  const completedKey = useRef<string | null>(null);
  const { data, error, isLoading, mutate } = useSWR<RecomputeJobStatusResponseOutput>(
    ["/data/recompute-status", {}],
    () => apiFetch<RecomputeJobStatusResponseOutput>("/data/recompute-status"),
    { refreshInterval: recomputePollInterval, revalidateOnFocus: true },
  );

  useEffect(() => {
    if (data?.status !== "succeeded" || !data.finished_at || !data.generation) return;
    const key = `${data.generation}:${data.finished_at}`;
    if (completedKey.current === key) return;
    completedKey.current = key;
    void invalidateDataCards(globalMutate);
  }, [data?.finished_at, data?.generation, data?.status, globalMutate]);

  return {
    status: data?.status ?? null,
    requestedAt: data?.requested_at ?? null,
    finishedAt: data?.finished_at ?? null,
    attempts: data?.attempts ?? 0,
    generation: data?.generation ?? null,
    lastError: data?.last_error ?? null,
    error: error?.message ?? null,
    loading: isLoading,
    reload: () => void mutate(),
  };
}
