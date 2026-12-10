"use client";

import { useState } from "react";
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
import type {
  ConsoleBindingItem,
  ConsoleProviderItem,
  ModelPurpose,
} from "@features/agent-console/types";
import type { BindingDraftInput } from "@features/agent-console/useAgentConsole";

interface ModelBindingsCardProps {
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly bindings: ReadonlyArray<ConsoleBindingItem>;
  readonly onSaveBinding: (binding: BindingDraftInput) => Promise<void>;
  readonly onDeleteBinding: (purpose: ModelPurpose) => Promise<void>;
}

interface BindingSlotSpec {
  readonly purpose: ModelPurpose;
  readonly label: string;
  readonly subtitle: string;
  readonly isEmbedding: boolean;
  readonly matchesProvider: (provider: ConsoleProviderItem) => boolean;
}

const BINDING_SLOTS: ReadonlyArray<BindingSlotSpec> = [
  {
    purpose: "chat_primary",
    label: "主对话模型 (chat_primary)",
    subtitle: "用于多轮对话、训练分析与排课生成",
    isEmbedding: false,
    matchesProvider: (p) => p.capabilities.includes("chat"),
  },
  {
    purpose: "chat_fast",
    label: "快速模型 (chat_fast)",
    subtitle: "用于闲聊、摘要与未配决策模型时的自动回退",
    isEmbedding: false,
    matchesProvider: (p) => p.capabilities.includes("chat"),
  },
  {
    purpose: "decision",
    label: "决策模型 (decision · 可选)",
    subtitle: "用于护栏复核、引用核验与记忆判定；未配置时自动回退快速模型",
    isEmbedding: false,
    matchesProvider: (p) => p.capabilities.includes("decision") || p.capabilities.includes("chat"),
  },
  {
    purpose: "embedding",
    label: "嵌入向量模型 (embedding)",
    subtitle: "仅限 OpenAI / Gemini 嵌入向量",
    isEmbedding: true,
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
  readonly onSave: (binding: BindingDraftInput) => Promise<void>;
  readonly onDelete: (purpose: ModelPurpose) => Promise<void>;
}) {
  const candidates = providers.filter(slot.matchesProvider);
  const [providerId, setProviderId] = useState(current?.provider_id ?? "");
  const [modelId, setModelId] = useState(current?.model_id ?? "");
  const [dimensions, setDimensions] = useState(current?.dimensions ? String(current.dimensions) : "1536");

  return (
    <div className="grid items-center gap-2 rounded-xl bg-surface-subtle p-3 sm:grid-cols-4">
      <div>
        <p className="text-subheadline font-semibold text-text-primary">{slot.label}</p>
        <p className="text-caption1 text-text-muted">{slot.subtitle}</p>
      </div>
      <Select value={providerId} onValueChange={setProviderId}>
        <SelectTrigger className="w-full"><SelectValue placeholder="选择提供商" /></SelectTrigger>
        <SelectContent>
          {candidates.map((p) => (
            <SelectItem key={p.id} value={p.id}>{p.name} ({p.protocol})</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex gap-2">
        <Input placeholder="model_id" value={modelId} onChange={(e) => setModelId(e.target.value)} />
        {slot.isEmbedding ? (
          <Input
            type="number"
            min={1}
            className="w-24"
            placeholder="维度"
            value={dimensions}
            onChange={(e) => setDimensions(e.target.value)}
          />
        ) : null}
      </div>
      <div className="flex justify-end gap-2">
        {current ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`解绑 ${slot.purpose}`}
            onClick={() => void onDelete(slot.purpose)}
          >
            解绑
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          disabled={!providerId || !modelId.trim()}
          onClick={() =>
            void onSave({
              purpose: slot.purpose,
              provider_id: providerId,
              model_id: modelId.trim(),
              dimensions: slot.isEmbedding ? Number.parseInt(dimensions, 10) || 1536 : null,
            })
          }
        >
          保存绑定
        </Button>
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
      <div className="space-y-2.5">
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
