"use client";

import useSWR from "swr";
import { apiFetch } from "@shared/lib/api";
import type { AgentAccessState } from "@features/agent/types";

const DEFAULT_ACCESS: AgentAccessState = { enabled: false, is_admin: false };

export function useAgentAccess() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<AgentAccessState, unknown>(
    "/agent/access",
    (key: string) => apiFetch<AgentAccessState>(key),
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );
  return {
    access: data ?? DEFAULT_ACCESS,
    error,
    loading: isLoading,
    refreshing: isValidating,
    reload: mutate,
  };
}
