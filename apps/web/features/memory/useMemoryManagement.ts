"use client";

import useSWR from "swr";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { useToast } from "@shared/ui/Toast";
import type {
  AgentTone,
  MemoryCategory,
  MemoryStatus,
  MemoryType,
  UserMemoryRecord,
  UserPreferencesRecord,
} from "@features/memory/types";

export function useMemoryManagement() {
  const { toast } = useToast();

  const prefsQuery = useSWR("/agent/preferences", (url: string) => apiFetch<UserPreferencesRecord>(url));
  const memoriesQuery = useSWR("/agent/memories", (url: string) =>
    apiFetch<{ memories: ReadonlyArray<UserMemoryRecord> }>(url),
  );

  const savePreferences = async (patch: {
    readonly agent_tone: AgentTone;
    readonly extra_constraints: ReadonlyArray<string>;
    readonly expected_version?: number;
  }) => {
    try {
      await apiFetch("/agent/preferences", { method: "PATCH", body: JSON.stringify(patch) });
      await prefsQuery.mutate();
      toast("长期沟通偏好已更新", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "保存偏好失败"), "error");
    }
  };

  const addMemory = async (input: {
    readonly memory_type: MemoryType;
    readonly category: MemoryCategory;
    readonly content: string;
  }): Promise<boolean> => {
    try {
      await apiFetch("/agent/memories", { method: "POST", body: JSON.stringify(input) });
      await memoriesQuery.mutate();
      toast("已保存记忆条目", "success");
      return true;
    } catch (err) {
      toast(apiErrorMessage(err, "保存记忆失败"), "error");
      return false;
    }
  };

  const updateMemory = async (
    id: string,
    patch: {
      readonly content?: string;
      readonly category?: MemoryCategory;
      readonly status?: MemoryStatus;
      readonly expected_version?: number;
    },
  ): Promise<boolean> => {
    try {
      await apiFetch(`/agent/memories/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      await memoriesQuery.mutate();
      toast(patch.status === "active" ? "已确认并采纳该长期约束" : "记忆条目已更新", "success");
      return true;
    } catch (err) {
      toast(apiErrorMessage(err, "更新记忆失败"), "error");
      return false;
    }
  };

  const confirmProposed = (id: string, version: number) =>
    updateMemory(id, { status: "active", expected_version: version });

  const removeMemory = async (id: string) => {
    try {
      await apiFetch(`/agent/memories/${id}`, { method: "DELETE" });
      await memoriesQuery.mutate();
      toast("已删除记忆条目", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "删除失败"), "error");
    }
  };

  return {
    preferences: prefsQuery.data ?? null,
    memories: memoriesQuery.data?.memories ?? [],
    loading: prefsQuery.isLoading || memoriesQuery.isLoading,
    savePreferences,
    addMemory,
    updateMemory,
    confirmProposed,
    removeMemory,
  };
}
