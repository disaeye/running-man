"use client";

import { useState } from "react";
import { Pencil, PlugZap, Plus, Server, Trash2 } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { InsetGroup, PageCard } from "@shared/ui/Card";
import { ConfirmDialog } from "@shared/ui/ConfirmDialog";
import { EmptyState } from "@shared/ui/EmptyState";
import { Input } from "@shared/ui/input";
import { CAPABILITY_LABEL, PROTOCOL_LABEL } from "@features/agent-console/formatters";
import { ProviderFormDialog } from "@features/agent-console/ProviderFormDialog";
import type { ConsoleProviderItem } from "@features/agent-console/types";
import type { ProviderDraftInput } from "@features/agent-console/useAgentConsole";

interface ProviderEditorCardProps {
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly onSave: (draft: ProviderDraftInput) => Promise<boolean>;
  readonly onDelete: (id: string) => Promise<void>;
  readonly onTest: (
    id: string,
    payload: { purpose: "chat" | "decision" | "embedding"; model_id: string; dimensions?: number },
  ) => Promise<void>;
}

function formatPricingTag(item: ConsoleProviderItem): string | null {
  if (item.input_cost_per_mtok == null && item.output_cost_per_mtok == null) return null;
  const iRate = item.input_cost_per_mtok ?? "-";
  const oRate = item.output_cost_per_mtok ?? "-";
  const cRate = item.cache_read_cost_per_mtok != null ? ` · 缓存 $${item.cache_read_cost_per_mtok}` : "";
  return `$${iRate}/$${oRate} per 1M${cRate}`;
}

export function ProviderEditorCard({
  providers,
  onSave,
  onDelete,
  onTest,
}: ProviderEditorCardProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ConsoleProviderItem | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [probeModelId, setProbeModelId] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState<ConsoleProviderItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (provider: ConsoleProviderItem) => {
    setEditing(provider);
    setFormOpen(true);
  };

  const runProbe = async (
    id: string,
    payload: { purpose: "chat" | "decision" | "embedding"; model_id: string; dimensions?: number },
  ) => {
    setProbingId(id);
    await onTest(id, payload);
    setProbingId(null);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    await onDelete(confirmDelete.id);
    setDeleting(false);
    setConfirmDelete(null);
  };

  return (
    <>
      <PageCard
        title="模型提供商与密钥池"
        subtitle="支持 OpenAI / Anthropic / Gemini 协议；密钥加密存储并按单价统计费用"
        action={
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            <span>添加提供商</span>
          </Button>
        }
      >
        {providers.length === 0 ? (
          <EmptyState
            variant="inline"
            icon={<Server aria-hidden="true" />}
            title="尚未配置模型提供商"
            description="先添加一个 OpenAI、Anthropic 或 Gemini 兼容服务，再将对话、决策与嵌入能力绑定到对应模型。"
            action={
              <Button type="button" size="sm" onClick={openCreate}>
                <Plus className="size-4" aria-hidden="true" />
                <span>添加提供商</span>
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border-subtle">
            {providers.map((item) => {
              const isTesting = testingId === item.id;
              const isProbing = probingId === item.id;
              const testModel = probeModelId[item.id] ?? "";
              const rateTag = formatPricingTag(item);

              return (
                <div key={item.id} className="space-y-3 py-3.5 first:pt-0 last:pb-0">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-subheadline font-semibold text-text-primary">{item.name}</span>
                        <Badge variant="info">{PROTOCOL_LABEL[item.protocol]}</Badge>
                        {item.capabilities.map((cap) => (
                          <Badge key={cap} variant="neutral">
                            {CAPABILITY_LABEL[cap]}
                          </Badge>
                        ))}
                        <span className="num text-caption1 text-text-muted">••••{item.api_key_last4}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption1 text-text-muted">
                        {item.base_url ? <span className="truncate">{item.base_url}</span> : <span>官方默认端点</span>}
                        {rateTag ? <span className="num text-text-secondary">{rateTag}</span> : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={isTesting ? "secondary" : "outline"}
                        onClick={() => setTestingId(isTesting ? null : item.id)}
                      >
                        <PlugZap className="size-3.5" aria-hidden="true" />
                        <span>连通测试</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`编辑 ${item.name}`}
                        onClick={() => openEdit(item)}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        <span>编辑</span>
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`删除 ${item.name}`}
                        onClick={() => setConfirmDelete(item)}
                      >
                        <Trash2 className="size-4 text-error" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  {isTesting ? (
                    <InsetGroup className="rounded-xl space-y-2.5">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <label className="flex min-w-0 flex-1 flex-col gap-1 text-caption1 text-text-secondary">
                          <span>测试模型 ID</span>
                          <Input
                            placeholder="测试 model_id"
                            value={testModel}
                            onChange={(e) =>
                              setProbeModelId((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                          />
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          {item.capabilities.includes("chat") ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!testModel.trim() || isProbing}
                              onClick={() =>
                                void runProbe(item.id, { purpose: "chat", model_id: testModel.trim() })
                              }
                            >
                              测对话
                            </Button>
                          ) : null}
                          {item.capabilities.includes("decision") ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!testModel.trim() || isProbing}
                              onClick={() =>
                                void runProbe(item.id, { purpose: "decision", model_id: testModel.trim() })
                              }
                            >
                              测决策
                            </Button>
                          ) : null}
                          {item.protocol !== "anthropic" && item.capabilities.includes("embedding") ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!testModel.trim() || isProbing}
                              onClick={() =>
                                void runProbe(item.id, {
                                  purpose: "embedding",
                                  model_id: testModel.trim(),
                                  dimensions: 1536,
                                })
                              }
                            >
                              测嵌入
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </InsetGroup>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </PageCard>

      <ProviderFormDialog
        key={`${formOpen ? "open" : "closed"}-${editing?.id ?? "new"}`}
        open={formOpen}
        initialProvider={editing}
        onOpenChange={setFormOpen}
        onSave={onSave}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
        title={`删除提供商「${confirmDelete?.name ?? ""}」？`}
        description="若该提供商当前正绑定到任意用途模型，请先在下方解除绑定后再删除。"
        confirmLabel="确认删除"
        confirmVariant="destructive"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
      />
    </>
  );
}
