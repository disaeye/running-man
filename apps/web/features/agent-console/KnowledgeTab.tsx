"use client";

import { useState } from "react";
import { BookOpen, Plus } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { InsetGroup, PageCard } from "@shared/ui/Card";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { EmptyState } from "@shared/ui/EmptyState";
import { InsetBlock } from "@shared/ui/InsetBlock";
import { Skeleton } from "@shared/ui/Skeleton";
import { formatShortTime } from "@features/agent-console/formatters";
import { KnowledgeImportDialog } from "@features/agent-console/KnowledgeImportDialog";
import type {
  ConsoleEmbeddingProfile,
  ConsoleKnowledgeChunk,
  ConsoleKnowledgeSource,
  KnowledgeIngestDraft,
} from "@features/agent-console/types";

interface KnowledgeTabProps {
  readonly sources: ReadonlyArray<ConsoleKnowledgeSource>;
  readonly activeProfile: ConsoleEmbeddingProfile | null;
  readonly chunksBySource: Record<string, ReadonlyArray<ConsoleKnowledgeChunk>>;
  readonly loading?: boolean;
  readonly busy: boolean;
  readonly onImportSource: (draft: KnowledgeIngestDraft) => Promise<boolean>;
  readonly onLoadChunks: (sourceId: string) => Promise<void>;
  readonly onWithdrawSource: (sourceId: string) => Promise<void>;
  readonly onReindex: () => Promise<void>;
}

export function KnowledgeTab({
  sources,
  activeProfile,
  chunksBySource,
  loading = false,
  busy,
  onImportSource,
  onLoadChunks,
  onWithdrawSource,
  onReindex,
}: KnowledgeTabProps) {
  const [importOpen, setImportOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState<ConsoleKnowledgeSource | null>(null);

  const toggleChunks = (sourceId: string) => {
    if (expandedId === sourceId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(sourceId);
    if (!chunksBySource[sourceId]) void onLoadChunks(sourceId);
  };

  const handleConfirmWithdraw = async () => {
    if (!confirmWithdraw) return;
    await onWithdrawSource(confirmWithdraw.source_id);
    setConfirmWithdraw(null);
  };

  return (
    <>
      <PageCard
        title="知识库与向量索引"
        subtitle={`共 ${sources.length} 篇资料；撤回后立即从检索与引用核验屏蔽`}
        action={
          <Button type="button" size="sm" onClick={() => setImportOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            <span>导入知识源</span>
          </Button>
        }
      >
        <div className="space-y-4">
          <InsetBlock
            tone="default"
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-caption1 font-medium text-text-secondary">向量索引状态</span>
                <Badge dot variant={activeProfile ? "success" : "warning"}>
                  {activeProfile ? "混合就绪" : "纯关键词"}
                </Badge>
              </div>
              <p className="num text-caption1 text-text-muted">
                {activeProfile
                  ? `${activeProfile.model_id} · ${activeProfile.dimensions} 维 · ${activeProfile.vector_count} 块`
                  : "未激活向量配置（当前仅使用 pg_trgm 关键词召回）"}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              className="w-full shrink-0 sm:w-auto"
              onClick={() => void onReindex()}
            >
              重建向量索引
            </Button>
          </InsetBlock>

          {loading && sources.length === 0 ? (
            <div className="space-y-2.5" aria-busy="true">
              <Skeleton variant="rectangular" height={64} />
              <Skeleton variant="rectangular" height={64} />
            </div>
          ) : sources.length === 0 ? (
            <EmptyState
              variant="inline"
              icon={<BookOpen aria-hidden="true" />}
              title="尚未导入运动科学资料"
              description="通过 Markdown 导入指南、文献或训练原则后，对话与主动建议会按循证等级引用其中片段。"
              action={
                <Button type="button" size="sm" onClick={() => setImportOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  <span>导入首篇知识源</span>
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-border-subtle">
              {sources.map((src) => {
                const chunks = chunksBySource[src.source_id];
                const isExpanded = expandedId === src.source_id;
                return (
                  <div key={src.source_id} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="min-w-0 break-words text-subheadline font-semibold text-text-primary">
                            {src.title}
                          </p>
                          <Badge dot variant={src.status === "active" ? "success" : "warning"}>
                            {src.status === "active" ? "生效中" : "已撤回"}
                          </Badge>
                          <Badge variant="info">L{src.evidence_level}</Badge>
                        </div>
                        <p className="num truncate text-caption1 text-text-muted">
                          {src.slug}
                          {src.doi ? ` · DOI ${src.doi}` : ""}
                          {` · ${formatShortTime(src.imported_at)}`}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => toggleChunks(src.source_id)}
                        >
                          {isExpanded ? "收起分块" : "预览分块"}
                        </Button>
                        {src.status === "active" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => setConfirmWithdraw(src)}
                          >
                            撤回来源
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {isExpanded ? (
                      <InsetGroup className="rounded-xl">
                        {chunks ? (
                          chunks.length === 0 ? (
                            <p className="text-caption1 text-text-muted">该知识源暂无可用分块</p>
                          ) : (
                            <div className="divide-y divide-border-subtle">
                              {chunks.map((c) => (
                                <div key={c.chunk_id} className="space-y-0.5 py-2 first:pt-0 last:pb-0 text-caption1 text-text-secondary">
                                  <p className="font-semibold text-text-primary">{c.section_path || "前言"}</p>
                                  <p className="line-clamp-3 leading-relaxed">{c.content}</p>
                                </div>
                              ))}
                            </div>
                          )
                        ) : (
                          <p className="text-caption1 text-text-muted">正在加载分块预览…</p>
                        )}
                      </InsetGroup>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </PageCard>

      <KnowledgeImportDialog
        key={importOpen ? "import-open" : "import-closed"}
        open={importOpen}
        busy={busy}
        onOpenChange={setImportOpen}
        onImportSource={onImportSource}
      />

      <ConfirmDialog
        open={confirmWithdraw !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmWithdraw(null);
        }}
        title={`撤回知识源「${confirmWithdraw?.title ?? ""}」？`}
        description="撤回后该文献下的所有分块会立即从 RAG 检索与引用核验中屏蔽。"
        confirmLabel="确认撤回"
        confirmVariant="destructive"
        loading={busy}
        onConfirm={() => void handleConfirmWithdraw()}
      />
    </>
  );
}
