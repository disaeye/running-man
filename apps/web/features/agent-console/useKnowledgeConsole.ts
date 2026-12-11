"use client";

import { useState } from "react";
import useSWR from "swr";
import { apiErrorMessage, apiFetch } from "@shared/lib/api";
import { useToast } from "@shared/ui/Toast";
import type {
  ConsoleEmbeddingProfile,
  ConsoleKnowledgeChunk,
  ConsoleKnowledgeSource,
  ConsoleRecallDebugResult,
  KnowledgeIngestDraft,
} from "@features/agent-console/types";

interface KnowledgeSourcesPayload {
  readonly sources: ReadonlyArray<ConsoleKnowledgeSource>;
  readonly activeProfile: ConsoleEmbeddingProfile | null;
  readonly profiles: ReadonlyArray<ConsoleEmbeddingProfile>;
}

export interface RecallDebugInput {
  readonly query: string;
  readonly sport_type?: string;
  readonly topic?: string;
  readonly injury_tag?: string;
  readonly max_evidence_level?: number;
  readonly top_k?: number;
}

export function useKnowledgeConsole(isAdmin: boolean) {
  const { toast } = useToast();
  const [chunksBySource, setChunksBySource] = useState<Record<string, ReadonlyArray<ConsoleKnowledgeChunk>>>({});
  const [recallResult, setRecallResult] = useState<ConsoleRecallDebugResult | null>(null);
  const [busy, setBusy] = useState(false);

  const sourcesQuery = useSWR(
    isAdmin ? "/agent/admin/knowledge/sources" : null,
    (key: string) => apiFetch<KnowledgeSourcesPayload>(key),
  );

  const importSource = async (draft: KnowledgeIngestDraft): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await apiFetch<{ chunkCount: number; reindexRequired: boolean }>(
        "/agent/admin/knowledge/sources",
        { method: "POST", body: JSON.stringify(draft) },
      );
      await sourcesQuery.mutate();
      toast(
        res.reindexRequired
          ? `已导入 ${res.chunkCount} 个文本块，检测到嵌入模型变更，请点击重建向量索引`
          : `已成功导入并切分为 ${res.chunkCount} 个文本块`,
        res.reindexRequired ? "info" : "success",
      );
      return true;
    } catch (err) {
      toast(apiErrorMessage(err, "导入知识源失败"), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const loadChunks = async (sourceId: string) => {
    try {
      const res = await apiFetch<{ chunks: ReadonlyArray<ConsoleKnowledgeChunk> }>(
        `/agent/admin/knowledge/sources/${sourceId}/chunks`,
      );
      setChunksBySource((prev) => ({ ...prev, [sourceId]: res.chunks }));
    } catch (err) {
      toast(apiErrorMessage(err, "读取分块预览失败"), "error");
    }
  };

  const withdrawSource = async (sourceId: string) => {
    setBusy(true);
    try {
      await apiFetch(`/agent/admin/knowledge/sources/${sourceId}/withdraw`, { method: "POST" });
      await sourcesQuery.mutate();
      toast("已撤回该知识源，检索与引用校验将立即过滤", "success");
    } catch (err) {
      toast(apiErrorMessage(err, "撤回失败"), "error");
    } finally {
      setBusy(false);
    }
  };

  const reindexKnowledge = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ chunkCount: number; profile: ConsoleEmbeddingProfile }>(
        "/agent/admin/knowledge/reindex",
        { method: "POST" },
      );
      await sourcesQuery.mutate();
      toast(`已完成 ${res.chunkCount} 个活跃块的向量重建（${res.profile.dimensions} 维）`, "success");
    } catch (err) {
      toast(apiErrorMessage(err, "重建向量索引失败"), "error");
    } finally {
      setBusy(false);
    }
  };

  const debugRecall = async (input: RecallDebugInput) => {
    setBusy(true);
    try {
      const res = await apiFetch<ConsoleRecallDebugResult>("/agent/admin/knowledge/debug", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setRecallResult(res);
    } catch (err) {
      toast(apiErrorMessage(err, "召回调试失败"), "error");
    } finally {
      setBusy(false);
    }
  };

  return {
    sources: sourcesQuery.data?.sources ?? [],
    activeProfile: sourcesQuery.data?.activeProfile ?? null,
    profiles: sourcesQuery.data?.profiles ?? [],
    chunksBySource,
    recallResult,
    error: sourcesQuery.error,
    loading: sourcesQuery.isLoading,
    refreshing: sourcesQuery.isValidating,
    busy,
    refresh: () => sourcesQuery.mutate(),
    importSource,
    loadChunks,
    withdrawSource,
    reindexKnowledge,
    debugRecall,
  };
}
