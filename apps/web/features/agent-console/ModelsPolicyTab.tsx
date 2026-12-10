"use client";

import { useState } from "react";
import { Button } from "@shared/ui/button";
import { InsetBlock } from "@shared/ui/InsetBlock";
import { PageCard } from "@shared/ui/Card";
import { Input } from "@shared/ui/input";
import { Skeleton } from "@shared/ui/Skeleton";
import { formatShortTime } from "@features/agent-console/formatters";
import { ModelBindingsCard } from "@features/agent-console/ModelBindingsCard";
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
  readonly loading?: boolean;
  readonly onSaveProvider: (draft: ProviderDraftInput) => Promise<boolean>;
  readonly onDeleteProvider: (id: string) => Promise<void>;
  readonly onTestProvider: (
    id: string,
    payload: { purpose: "chat" | "decision" | "embedding"; model_id: string; dimensions?: number },
  ) => Promise<void>;
  readonly onSaveBinding: (binding: BindingDraftInput) => Promise<boolean>;
  readonly onDeleteBinding: (purpose: ModelPurpose) => Promise<void>;
  readonly onPatchConfig: (patch: Partial<ConsoleRuntimeConfig>) => Promise<boolean>;
}

function RuntimePolicyForm({
  config,
  onPatch,
}: {
  readonly config: ConsoleRuntimeConfig;
  readonly onPatch: (patch: Partial<ConsoleRuntimeConfig>) => Promise<boolean>;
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
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await onPatch({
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
    });
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      <InsetBlock tone="default" className="text-caption1 text-text-secondary">
        基础医学红线词表（胸痛、晕厥、呼吸困难、骨折与心悸复核，来自契约 guardrails.yaml）默认强制生效且不可关闭；下方支持追加自定义高风险短接词。
      </InsetBlock>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>单用户日 Token 上限</span>
          <Input type="number" min={1000} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>单用户日费用熔断 (USD)</span>
          <Input type="number" min={0.1} step="0.1" value={costCap} onChange={(e) => setCostCap(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>单轮最多工具调用次数</span>
          <Input type="number" min={1} max={20} value={toolCap} onChange={(e) => setToolCap(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
          <span>恢复回顾默认窗口 (天)</span>
          <Input type="number" min={1} max={90} value={q12Days} onChange={(e) => setQ12Days(e.target.value)} />
        </label>
      </div>

      <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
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

      <div className="flex flex-col-reverse gap-2 border-t border-border-subtle pt-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="num text-caption1 text-text-muted">
          最近更新 · {formatShortTime(config.updated_at)}
        </p>
        <Button type="button" disabled={saving} className="w-full sm:w-auto" onClick={() => void handleSave()}>
          {saving ? "保存中…" : "保存运行策略"}
        </Button>
      </div>
    </div>
  );
}

export function ModelsPolicyTab({
  providers,
  bindings,
  config,
  loading = false,
  onSaveProvider,
  onDeleteProvider,
  onTestProvider,
  onSaveBinding,
  onDeleteBinding,
  onPatchConfig,
}: ModelsPolicyTabProps) {
  return (
    <div className="space-y-4">
      <ProviderEditorCard
        providers={providers}
        onSave={onSaveProvider}
        onDelete={onDeleteProvider}
        onTest={onTestProvider}
      />

      <ModelBindingsCard
        providers={providers}
        bindings={bindings}
        onSaveBinding={onSaveBinding}
        onDeleteBinding={onDeleteBinding}
      />

      <PageCard title="运行策略与默认阈值" subtitle="保存后通过 PG NOTIFY 热生效">
        {config ? (
          <RuntimePolicyForm key={config.updated_at} config={config} onPatch={onPatchConfig} />
        ) : loading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton variant="rectangular" height={56} />
            <Skeleton variant="rectangular" height={96} />
          </div>
        ) : (
          <p className="text-subheadline text-text-muted">正在加载策略配置…</p>
        )}
      </PageCard>
    </div>
  );
}
