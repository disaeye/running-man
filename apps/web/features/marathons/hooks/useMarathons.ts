"use client";

import useSWR from "swr";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import type {
  DistanceCategory,
  MarathonEvent,
  MarathonRefreshResult,
  MarathonPassport,
  MarathonSyncStatus,
} from "@shared/types/marathons";

export interface MarathonQuery {
  q?: string;
  series?: string;
  certification?: string;
  distance?: string;
  upcoming_only?: boolean;
}

export function useMarathons(query: MarathonQuery = {}) {
  const params: Record<string, string> = {};
  if (query.q?.trim()) params.q = query.q.trim();
  if (query.series) params.series = query.series;
  if (query.certification) params.certification = query.certification;
  if (query.distance) params.distance = query.distance;
  if (query.upcoming_only) params.upcoming_only = "true";

  const key = ["/marathons", JSON.stringify(params)] as const;
  const { data, error, isLoading, mutate } = useSWR<MarathonEvent[]>(
    key,
    () => apiFetch<MarathonEvent[]>("/marathons", { params }),
    { revalidateOnFocus: false },
  );
  return {
    events: data ?? [],
    loading: isLoading,
    error: error ? apiErrorMessage(error) : null,
    refresh: async () => {
      await mutate();
    },
  };
}

export function useMarathonSyncStatus() {
  const { data, error, isLoading, mutate } = useSWR<MarathonSyncStatus>(
    "/marathons/sync-status",
    () => apiFetch<MarathonSyncStatus>("/marathons/sync-status"),
    { revalidateOnFocus: false },
  );
  return {
    syncStatus: data ?? null,
    loading: isLoading,
    error: error ? apiErrorMessage(error) : null,
    refresh: async () => {
      await mutate();
    },
  };
}

export async function refreshMarathonEvent(eventKey: string): Promise<MarathonRefreshResult> {
  return apiFetch<MarathonRefreshResult>(`/marathons/${encodeURIComponent(eventKey)}/refresh`, {
    method: "POST",
  });
}

export async function triggerMarathonSync(): Promise<{
  status: string;
  events_upserted: number;
  editions_upserted: number;
}> {
  return apiFetch("/marathons/sync", { method: "POST" });
}

export function useMarathonPassport() {
  const { data, error, isLoading, mutate } = useSWR<MarathonPassport>(
    "/passport",
    () => apiFetch<MarathonPassport>("/passport"),
    { revalidateOnFocus: false },
  );
  return {
    passport: data ?? null,
    loading: isLoading,
    error: error ? apiErrorMessage(error) : null,
    refresh: async () => {
      await mutate();
    },
  };
}

export interface CreateStampPayload {
  event_name: string;
  distance_category: DistanceCategory;
  time_s: number;
  race_date: string;
  a1_certified?: boolean;
  activity_id?: string | null;
  marathon_event_key?: string | null;
  marathon_edition_id?: string | null;
  bib_number?: string | null;
  gun_time_s?: number | null;
  notes?: string | null;
}

export async function createPassportStamp(payload: CreateStampPayload) {
  return apiFetch("/race-results", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deletePassportStamp(resultId: string) {
  return apiFetch(`/race-results/${resultId}`, { method: "DELETE" });
}
