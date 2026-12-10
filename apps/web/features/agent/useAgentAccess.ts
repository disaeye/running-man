"use client";

import useSWR from "swr";
import { apiFetch } from "@shared/lib/api";
import type { AgentAccessState } from "@features/agent/types";

const DEFAULT_ACCESS: AgentAccessState = { enabled: false, is_admin: false };

async function fetchAgentAccess(): Promise<AgentAccessState> {
  try {
    return await apiFetch<AgentAccessState>("/agent/access");
  } catch {
    return DEFAULT_ACCESS;
  }
}

export function useAgentAccess() {
  const { data, isLoading, mutate } = useSWR<AgentAccessState>(
    "/agent/access",
    fetchAgentAccess,
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    },
  );
  return {
    access: data ?? DEFAULT_ACCESS,
    loading: isLoading,
    reload: mutate,
  };
}
