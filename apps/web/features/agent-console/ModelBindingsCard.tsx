"use client";

import { useState } from "react";
import { Badge, type BadgeVariant } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { Input } from "@shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/ui/select";
import { PROTOCOL_LABEL } from "@features/agent-console/formatters";
import type {
  ConsoleBindingItem,
  ConsoleProviderItem,
  ModelPurpose,
} from "@features/agent-console/types";
import type { BindingDraftInput } from "@features/agent-console/useAgentConsole";

interface ModelBindingsCardProps {
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly bindings: ReadonlyArray<ConsoleBindingItem>;
  readonly onSaveBinding: (binding: BindingDraftInput) => Promise<boolean>;
  readonly onDeleteBinding: (purpose: ModelPurpose) => Promise<void>;
}

interface BindingSlotSpec {
  readonly purpose: ModelPurpose;
  readonly label: string;
  readonly subtitle: string;
  readonly isEmbedding: boolean;
  readonly unboundStatus: { readonly label: string; readonly variant: BadgeVariant };
  readonly matchesProvider: (provider: ConsoleProviderItem) => boolean;
}

const BINDING_SLOTS: ReadonlyArray<BindingSlotSpec> = [
  {
    purpose: "chat_primary",
    label: "主对话模型 (chat_primary)",
    subtitle: "用于多轮对话、训练分析与排课生成",
    isEmbedding: false,
    unboundStatus: { label: "待配置", variant: "warning" },
    matchesProvider: (p) => p.capabilities.includes("chat"),
  },
  {
    purpose: "chat_fast",
    label: "快速模型 (chat_fast)",
    subtitle: "用于闲聊、摘要与未配决策模型时的自动回退",
    isEmbedding: false,
    unboundStatus: { label: "待配置", variant: "warning" },
    matchesProvider: (p) => p.capabilities.includes("chat"),
  },
  {
    purpose: "decision",
    label: "决策模型 (decision · 可选)",
    subtitle: "用于护栏复核、引用核验与记忆判定；未绑定时自动回退快速模型",
    isEmbedding: false,
    unboundStatus: { label: "自动回退快速模型", variant: "info" },
    matchesProvider: (p) => p.capabilities.includes("decision") || p.capabilities.includes("chat"),
  },
  {
    purpose: "embedding",
    label: "嵌入向量模型 (embedding)",
    subtitle: "用于知识库与长期记忆语义检索（支持 OpenAI / Gemini）",
    isEmbedding: true,
    unboundStatus: { label: "未启用（纯关键词）", variant: "neutral" },
    matchesProvider: (p) => p.protocol !== "anthropic" && p.capabilities.includes("embedding"),
  },
];

function BindingRow({
  slot,
  current,
  providers,
  onSave,
  onDelete,
}: {
  readonly slot: BindingSlotSpec;
  readonly current: ConsoleBindingItem | undefined;
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly onSave: (binding: BindingDraftInput) => Promise<boolean>;
  readonly onDelete: (purpose: ModelPurpose) => Promise<void>;
}) {
  const candidates = providers.filter(slot.matchesProvider);
  const [providerId, setProviderId] = useState(current?.provider_id ?? "");
  const [modelId, setModelId] = useState(current?.model_id ?? "");
  const [dimensions, setDimensions] = useState(current?.dimensions ? String(current.dimensions) : "1536");
  const [saving, setSaving] = useState(false);
  const [unbinding, setUnbinding] = useState(false);

  const handleSave = async () => {
    if (!providerId || !modelId.trim()) return;
    setSaving(true);
    await onSave({
      purpose: slot.purpose,
      provider_id: providerId,
      model_id: modelId.trim(),
      dimensions: slot.isEmbedding ? Number.parseInt(dimensions, 10) || 1536 : null,
    });
    setSaving(false);
  };

  const handleDelete = async () => {
    setUnbinding(true);
    await onDelete(slot.purpose);
    setUnbinding(false);
  };

  const statusMeta = current ? { label: "已绑定", variant: "success" as const } : slot.unboundStatus;

  return (
    <div className="space-y-3 py-3.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-subheadline font-semibold text-text-primary">{slot.label}</p>
          <p className="text-caption1 text-text-muted">{slot.subtitle}</p>
        </div>
        <Badge dot variant={statusMeta.variant}>
          {statusMeta.label}
        </Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-12 md:items-end">
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary md:col-span-3">
          <span>提供商</span>
          <Select value={providerId} onValueChange={setProviderId}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder={candidates.length > 0 ? "选择提供商" : "暂无可用提供商"} />
            </SelectTrigger>
            <SelectContent>
              {candidates.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} ({PROTOCOL_LABEL[p.protocol]})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <div className="grid gap-2.5 sm:grid-cols-12 md:col-span-6">
          <label
            className={`flex flex-col gap-1.5 text-caption1 text-text-secondary ${
              slot.isEmbedding ? "sm:col-span-8" : "sm:col-span-12"
            }`}
          >
            <span>模型 ID</span>
            <Input
              placeholder="model_id"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
            />
          </label>
          {slot.isEmbedding ? (
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary sm:col-span-4">
              <span>向量维度</span>
              <Input
                type="number"
                min={1}
                placeholder="1536"
                value={dimensions}
                onChange={(e) => setDimensions(e.target.value)}
              />
            </label>
          ) : null}
        </div>

        <div className="flex gap-2 md:col-span-3 md:justify-end">
          {current ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={unbinding || saving}
              aria-label={`解绑 ${slot.purpose}`}
              className="flex-1 md:flex-none"
              onClick={() => void handleDelete()}
            >
              解绑
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={!providerId || !modelId.trim() || saving || unbinding}
            className="flex-1 md:flex-none"
            onClick={() => void handleSave()}
          >
            {saving ? "保存中…" : "保存绑定"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ModelBindingsCard({
  providers,
  bindings,
  onSaveBinding,
  onDeleteBinding,
}: ModelBindingsCardProps) {
  const byPurpose = new Map(bindings.map((b) => [b.purpose, b]));

  return (
    <PageCard
      title="模型用途绑定（对话 / 决策 / 嵌入）"
      subtitle="按用途独立绑定提供商与模型；决策模型未绑定时自动回退至快速模型"
    >
      <div className="divide-y divide-border-subtle">
        {BINDING_SLOTS.map((slot) => {
          const current = byPurpose.get(slot.purpose);
          return (
            <BindingRow
              key={`${slot.purpose}-${current?.updated_at ?? "unbound"}`}
              slot={slot}
              current={current}
              providers={providers}
              onSave={onSaveBinding}
              onDelete={onDeleteBinding}
            />
          );
        })}
      </div>
    </PageCard>
  );
}
