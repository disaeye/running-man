"use client";

import { useState } from "react";
import { Button } from "@shared/ui/button";
import { InsetBlock } from "@shared/ui/InsetBlock";
import { PageCard } from "@shared/ui/Card";
import { Input } from "@shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/ui/select";
import { PacingPolicySection } from "@features/agent-console/PacingPolicySection";
import { ProviderEditorCard } from "@features/agent-console/ProviderEditorCard";
import type {
  ConsoleBindingItem,
  ConsoleProviderItem,
  ConsoleRuntimeConfig,
  ModelPurpose,
} from "@features/agent-console/types";
import type { BindingDraftInput, ProviderDraftInput } from "@features/agent-console/useAgentConsole";

interface ModelsPolicyTabProps {
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly bindings: ReadonlyArray<ConsoleBindingItem>;
  readonly config: ConsoleRuntimeConfig | null;
  readonly onSaveProvider: (draft: ProviderDraftInput) => Promise<void>;
  readonly onDeleteProvider: (id: string) => Promise<void>;
  readonly onTestProvider: (id: string, payload: { purpose: "chat" | "embedding"; model_id: string; dimensions?: number }) => Promise<void>;
  readonly onSaveBinding: (binding: BindingDraftInput) => Promise<void>;
  readonly onPatchConfig: (patch: Partial<ConsoleRuntimeConfig>) => Promise<void>;
}

function BindingRow({
  purpose,
  label,
  isEmbedding,
  current,
  providers,
  onSave,
}: {
  readonly purpose: ModelPurpose;
  readonly label: string;
  readonly isEmbedding: boolean;
  readonly current: ConsoleBindingItem | undefined;
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly onSave: (binding: BindingDraftInput) => Promise<void>;
}) {
  const candidates = providers.filter((p) =>
    isEmbedding ? p.protocol !== "anthropic" && p.capabilities.includes("embedding") : p.capabilities.includes("chat"),
  );
  const [providerId, setProviderId] = useState(current?.provider_id ?? "");
  const [modelId, setModelId] = useState(current?.model_id ?? "");
  const [dimensions, setDimensions] = useState(current?.dimensions ? String(current.dimensions) : "1536");

  return (
    <div className="grid items-center gap-2 rounded-xl bg-surface-subtle p-3 sm:grid-cols-4">
      <div>
        <p className="text-subheadline font-semibold text-text-primary">{label}</p>
        <p className="text-caption1 text-text-muted">{isEmbedding ? "仅限 OpenAI / Gemini 嵌入向量" : "用于多轮对话与推理"}</p>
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
        {isEmbedding ? (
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
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={!providerId || !modelId.trim()}
          onClick={() =>
            void onSave({
              purpose,
              provider_id: providerId,
              model_id: modelId.trim(),
              dimensions: isEmbedding ? Number.parseInt(dimensions, 10) || 1536 : null,
            })
          }
        >
          保存绑定
        </Button>
      </div>
    </div>
  );
}

function RuntimePolicyForm({
  config,
  onPatch,
}: {
  readonly config: ConsoleRuntimeConfig;
  readonly onPatch: (patch: Partial<ConsoleRuntimeConfig>) => Promise<void>;
}) {
  const [budget, setBudget] = useState(String(config.default_daily_budget_tokens));
  const [costCap, setCostCap] = useState(String(config.daily_cost_cap_usd ?? 3.0));
  const [toolCap, setToolCap] = useState(String(config.max_tool_calls_per_turn));
  const [q12Days, setQ12Days] = useState(String(config.q12_daily_window_days));
  const [redlines, setRedlines] = useState(config.custom_redline_terms.join(", "));
  const [dailyCap, setDailyCap] = useState(String(config.pacing_json?.daily_cap ?? 2));
  const [quietStart, setQuietStart] = useState(String(config.pacing_json?.quiet_hours?.[0] ?? 22));
  const [quietEnd, setQuietEnd] = useState(String(config.pacing_json?.quiet_hours?.[1] ?? 7));
  const [minGapMinutes, setMinGapMinutes] = useState(String(config.pacing_json?.min_gap_minutes ?? 180));

  return (
    <div className="space-y-4">
      <InsetBlock tone="default" className="text-caption1 text-text-secondary">
        基础医学红线词表（胸痛、晕厥、呼吸困难、骨折与心悸复核，来自契约 guardrails.yaml）默认强制生效且不可关闭；下方仅支持追加自定义高风险短接词。
      </InsetBlock>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>单用户日 Token 上限</span>
          <Input type="number" min={1000} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>单用户日费用熔断 (USD)</span>
          <Input type="number" min={0.1} step="0.1" value={costCap} onChange={(e) => setCostCap(e.target.value)} />
        </label>
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>单轮最多工具调用次数</span>
          <Input type="number" min={1} max={20} value={toolCap} onChange={(e) => setToolCap(e.target.value)} />
        </label>
        <label className="space-y-1 text-caption1 text-text-secondary">
          <span>Q12 默认恢复回顾窗口（天）</span>
          <Input type="number" min={1} max={90} value={q12Days} onChange={(e) => setQ12Days(e.target.value)} />
        </label>
      </div>
      <label className="block space-y-1 text-caption1 text-text-secondary">
        <span>自定义医学红线短接词（英文逗号分隔）</span>
        <Input value={redlines} onChange={(e) => setRedlines(e.target.value)} placeholder="如 胸闷, 晕倒" />
      </label>
      <PacingPolicySection
        dailyCap={dailyCap}
        quietStart={quietStart}
        quietEnd={quietEnd}
        minGapMinutes={minGapMinutes}
        onDailyCapChange={setDailyCap}
        onQuietStartChange={setQuietStart}
        onQuietEndChange={setQuietEnd}
        onMinGapMinutesChange={setMinGapMinutes}
      />
      <div className="flex justify-end">
        <Button
          type="button"
          onClick={() =>
            void onPatch({
              default_daily_budget_tokens: Number.parseInt(budget, 10) || 120000,
              daily_cost_cap_usd: Number.parseFloat(costCap) || 3.0,
              max_tool_calls_per_turn: Number.parseInt(toolCap, 10) || 6,
              q12_daily_window_days: Number.parseInt(q12Days, 10) || 14,
              custom_redline_terms: redlines.split(",").map((s) => s.trim()).filter(Boolean),
              pacing_json: {
                daily_cap: Math.min(10, Math.max(1, Number.parseInt(dailyCap, 10) || 2)),
                quiet_hours: [
                  Math.min(23, Math.max(0, Number.parseInt(quietStart, 10) || 22)),
                  Math.min(23, Math.max(0, Number.parseInt(quietEnd, 10) || 7)),
                ],
                min_gap_minutes: Math.min(1440, Math.max(1, Number.parseInt(minGapMinutes, 10) || 180)),
              },
            })
          }
        >
          保存运行策略
        </Button>
      </div>
    </div>
  );
}

export function ModelsPolicyTab({
  providers,
  bindings,
  config,
  onSaveProvider,
  onDeleteProvider,
  onTestProvider,
  onSaveBinding,
  onPatchConfig,
}: ModelsPolicyTabProps) {
  const byPurpose = new Map(bindings.map((b) => [b.purpose, b]));

  return (
    <div className="space-y-4">
      <ProviderEditorCard providers={providers} onSave={onSaveProvider} onDelete={onDeleteProvider} onTest={onTestProvider} />

      <PageCard title="模型用途绑定（对话 / 嵌入严格分离）" subtitle="不同用途独立绑定提供商与模型，互不混用">
        <div className="space-y-2.5">
          <BindingRow key={`cp-${byPurpose.get("chat_primary")?.updated_at ?? "0"}`} purpose="chat_primary" label="主对话模型 (chat_primary)" isEmbedding={false} current={byPurpose.get("chat_primary")} providers={providers} onSave={onSaveBinding} />
          <BindingRow key={`cf-${byPurpose.get("chat_fast")?.updated_at ?? "0"}`} purpose="chat_fast" label="快速模型 (chat_fast)" isEmbedding={false} current={byPurpose.get("chat_fast")} providers={providers} onSave={onSaveBinding} />
          <BindingRow key={`em-${byPurpose.get("embedding")?.updated_at ?? "0"}`} purpose="embedding" label="嵌入向量模型 (embedding)" isEmbedding current={byPurpose.get("embedding")} providers={providers} onSave={onSaveBinding} />
        </div>
      </PageCard>

      <PageCard title="运行策略与默认阈值" subtitle="保存后通过 PG NOTIFY 热生效">
        {config ? (
          <RuntimePolicyForm key={config.updated_at} config={config} onPatch={onPatchConfig} />
        ) : (
          <p className="text-subheadline text-text-muted">正在加载策略配置…</p>
        )}
      </PageCard>
    </div>
  );
}
