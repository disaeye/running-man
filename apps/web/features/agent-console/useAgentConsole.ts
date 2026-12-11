"use client";

import { useCallback } from "react";
import useSWR from "swr";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { useToast } from "@shared/ui/Toast";
import type {
  ConsoleBindingItem,
  ConsoleEvalItem,
  ConsoleEvalSummary,
  ConsoleInboundEvent,
  ConsoleJobItem,
  ConsoleOverviewStats,
  ConsoleProviderItem,
  ConsoleQueueRunItem,
  ConsoleRunItem,
  ConsoleRuntimeConfig,
  EvalReviewStatus,
  ModelCapability,
  ModelPurpose,
  ProviderProtocol,
} from "@features/agent-console/types";

export interface ProviderDraftInput {
  readonly id?: string;
  readonly name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key?: string;
  readonly capabilities: ReadonlyArray<ModelCapability>;
  readonly input_cost_per_mtok?: number | null;
  readonly output_cost_per_mtok?: number | null;
  readonly cache_read_cost_per_mtok?: number | null;
  readonly enabled?: boolean;
}

export interface BindingDraftInput {
  readonly purpose: ModelPurpose;
  readonly provider_id: string;
  readonly model_id: string;
  readonly dimensions: number | null;
}

export function useAgentConsole(isAdmin: boolean) {
  const { toast } = useToast();

  const runsQuery = useSWR(
    isAdmin ? "/agent/admin/runs?limit=30" : null,
    (k: string) => apiFetch<{ overview: ConsoleOverviewStats; runs: ConsoleRunItem[] }>(k),
  );
  const modelsQuery = useSWR(
    isAdmin ? "/agent/admin/models" : null,
    (k: string) => apiFetch<{ providers: ConsoleProviderItem[]; bindings: ConsoleBindingItem[] }>(k),
  );
  const configQuery = useSWR(
    isAdmin ? "/agent/admin/config" : null,
    (k: string) => apiFetch<ConsoleRuntimeConfig>(k),
  );
  const jobsQuery = useSWR(
    isAdmin ? "/agent/admin/jobs?limit=30" : null,
    (k: string) =>
      apiFetch<{ jobs: ConsoleJobItem[]; events: ConsoleInboundEvent[]; queueRuns?: ConsoleQueueRunItem[] }>(k),
  );
  const evalsQuery = useSWR(
    isAdmin ? "/agent/admin/evals?limit=40" : null,
    (k: string) => apiFetch<{ summary: ConsoleEvalSummary; evals: ConsoleEvalItem[] }>(k),
  );

  const saveProvider = async (draft: ProviderDraftInput): Promise<boolean> => {
    try {
      const endpoint = draft.id ? `/agent/admin/models/${draft.id}` : "/agent/admin/models";
      await apiFetch(endpoint, { method: draft.id ? "PUT" : "POST", body: JSON.stringify(draft) });
      await modelsQuery.mutate();
      toast("模型提供商已保存", "success");
      return true;
    } catch (err) {
      toast(apiErrorMessage(err, "保存提供商失败"), "error");
      return false;
    }
  };

  const removeProvider = async (id: string) => {
    try {
      await apiFetch(`/agent/admin/models/${id}`, { method: "DELETE" });
      await modelsQuery.mutate();
      toast("已删除提供商", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "删除失败（请先解绑）"), "error");
    }
  };

  const testProvider = async (
    id: string,
    payload: { purpose: "chat" | "decision" | "embedding"; model_id: string; dimensions?: number },
  ) => {
    try {
      const res = await apiFetch<{ detail?: string }>(`/agent/admin/models/${id}/test`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      toast(res.detail ?? "连通性测试通过", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "连通性测试失败"), "error");
    }
  };

  const saveBinding = async (binding: BindingDraftInput): Promise<boolean> => {
    try {
      await apiFetch("/agent/admin/models/bindings", {
        method: "PUT",
        body: JSON.stringify(binding),
      });
      await modelsQuery.mutate();
      toast("模型绑定已更新", "success");
      return true;
    } catch (err) {
      toast(apiErrorMessage(err, "更新绑定失败"), "error");
      return false;
    }
  };

  const removeBinding = async (purpose: ModelPurpose) => {
    try {
      await apiFetch(`/agent/admin/models/bindings/${purpose}`, { method: "DELETE" });
      await modelsQuery.mutate();
      toast("已解除模型绑定", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "解绑模型失败"), "error");
    }
  };

  const patchConfig = async (patch: Partial<ConsoleRuntimeConfig>): Promise<boolean> => {
    try {
      await apiFetch("/agent/admin/config", { method: "PATCH", body: JSON.stringify(patch) });
      await configQuery.mutate();
      toast("运行策略已保存", "success");
      return true;
    } catch (err) {
      toast(apiErrorMessage(err, "保存策略失败"), "error");
      return false;
    }
  };

  const triggerJob = async (jobName: string) => {
    try {
      await apiFetch("/agent/admin/jobs/trigger", {
        method: "POST",
        body: JSON.stringify({ job_name: jobName, payload: {} }),
      });
      await jobsQuery.mutate();
      toast(`已加入执行队列: ${jobName}`, "success");
    } catch (err) {
      toast(apiErrorMessage(err, "触发作业失败"), "error");
    }
  };

  const retryJob = async (jobId: string) => {
    try {
      await apiFetch(`/agent/admin/jobs/${jobId}/retry`, { method: "POST" });
      await jobsQuery.mutate();
      toast("死信作业已重新入队", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "重投作业失败"), "error");
    }
  };

  const replayEvent = async (eventId: string) => {
    try {
      await apiFetch(`/agent/admin/events/${eventId}/replay`, { method: "POST" });
      await jobsQuery.mutate();
      toast("失败事件已重投分发", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "重投事件失败"), "error");
    }
  };

  const updateEvalReview = async (evalId: string, reviewStatus: EvalReviewStatus, reviewerNote?: string | null) => {
    try {
      await apiFetch(`/agent/admin/evals/${evalId}`, {
        method: "PATCH",
        body: JSON.stringify({
          review_status: reviewStatus,
          ...(reviewerNote !== undefined ? { reviewer_note: reviewerNote } : {}),
        }),
      });
      await evalsQuery.mutate();
      toast("评测审核状态已更新", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "更新评测状态失败"), "error");
    }
  };

  const refreshAll = useCallback(async () => {
    await Promise.all([
      runsQuery.mutate(),
      modelsQuery.mutate(),
      configQuery.mutate(),
      jobsQuery.mutate(),
      evalsQuery.mutate(),
    ]);
  }, [runsQuery, modelsQuery, configQuery, jobsQuery, evalsQuery]);

  return {
    overview: runsQuery.data?.overview ?? null,
    runs: runsQuery.data?.runs ?? [],
    providers: modelsQuery.data?.providers ?? [],
    bindings: modelsQuery.data?.bindings ?? [],
    config: configQuery.data ?? null,
    jobs: jobsQuery.data?.jobs ?? [],
    events: jobsQuery.data?.events ?? [],
    queueRuns: jobsQuery.data?.queueRuns ?? [],
    evalSummary: evalsQuery.data?.summary ?? null,
    evals: evalsQuery.data?.evals ?? [],
    errors: { overview: runsQuery.error, models: modelsQuery.error ?? configQuery.error, jobs: jobsQuery.error, evals: evalsQuery.error },
    loading: {
      overview: runsQuery.isLoading,
      models: modelsQuery.isLoading,
      config: configQuery.isLoading,
      jobs: jobsQuery.isLoading,
      evals: evalsQuery.isLoading,
    },
    refreshing:
      runsQuery.isValidating ||
      modelsQuery.isValidating ||
      configQuery.isValidating ||
      jobsQuery.isValidating ||
      evalsQuery.isValidating,
    refreshAll,
    saveProvider,
    removeProvider,
    testProvider,
    saveBinding,
    removeBinding,
    patchConfig,
    triggerJob,
    retryJob,
    replayEvent,
    updateEvalReview,
  };
}
