"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { Checkbox } from "@shared/ui/Checkbox";
import { Input } from "@shared/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@shared/ui/select";
import type { ConsoleProviderItem, ModelCapability, ProviderProtocol } from "@features/agent-console/types";
import type { ProviderDraftInput } from "@features/agent-console/useAgentConsole";

interface ProviderEditorCardProps {
  readonly providers: ReadonlyArray<ConsoleProviderItem>;
  readonly onSave: (draft: ProviderDraftInput) => Promise<void>;
  readonly onDelete: (id: string) => Promise<void>;
  readonly onTest: (id: string, payload: { purpose: "chat" | "decision" | "embedding"; model_id: string; dimensions?: number }) => Promise<void>;
}

function parseOptionalRate(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function formatPricingTag(item: ConsoleProviderItem): string | null {
  if (item.input_cost_per_mtok == null && item.output_cost_per_mtok == null) return null;
  const iRate = item.input_cost_per_mtok ?? "-";
  const oRate = item.output_cost_per_mtok ?? "-";
  const cRate = item.cache_read_cost_per_mtok != null ? ` · cache $${item.cache_read_cost_per_mtok}` : "";
  return `$${iRate}/$${oRate} per 1M${cRate}`;
}

export function ProviderEditorCard({ providers, onSave, onDelete, onTest }: ProviderEditorCardProps) {
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<ProviderProtocol>("openai");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [inputCost, setInputCost] = useState("");
  const [outputCost, setOutputCost] = useState("");
  const [cacheCost, setCacheCost] = useState("");
  const [chatCap, setChatCap] = useState(true);
  const [decisionCap, setDecisionCap] = useState(false);
  const [embCap, setEmbCap] = useState(false);
  const [probeModelId, setProbeModelId] = useState<Record<string, string>>({});

  const submitProvider = (e: React.FormEvent) => {
    e.preventDefault();
    const caps: ModelCapability[] = [];
    if (chatCap) caps.push("chat");
    if (decisionCap) caps.push("decision");
    if (embCap && protocol !== "anthropic") caps.push("embedding");
    if (!name.trim() || !apiKey.trim() || caps.length === 0) return;
    void onSave({
      name: name.trim(), protocol, base_url: baseUrl.trim(), api_key: apiKey.trim(), capabilities: caps,
      input_cost_per_mtok: parseOptionalRate(inputCost),
      output_cost_per_mtok: parseOptionalRate(outputCost),
      cache_read_cost_per_mtok: parseOptionalRate(cacheCost),
    });
    setName(""); setBaseUrl(""); setApiKey(""); setInputCost(""); setOutputCost(""); setCacheCost("");
  };

  return (
    <PageCard title="模型提供商与密钥池" subtitle="支持 OpenAI / Anthropic / Gemini 协议；密钥 AES-256-GCM 加密落库，可配每百万 Token 单价以精准控制日费用熔断">
      <div className="space-y-4">
        <div className="space-y-2">
          {providers.map((item) => {
            const testModel = probeModelId[item.id] ?? "";
            const rateTag = formatPricingTag(item);
            return (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle p-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-subheadline font-semibold text-text-primary">{item.name}</span>
                    <Badge variant="info">{item.protocol}</Badge>
                    {item.capabilities.map((c) => <Badge key={c} variant="neutral">{c}</Badge>)}
                    <span className="num text-caption1 text-text-muted">****{item.api_key_last4}</span>
                    {rateTag ? <span className="num text-caption1 text-text-secondary">{rateTag}</span> : null}
                  </div>
                  {item.base_url ? <p className="text-caption1 text-text-muted">{item.base_url}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="w-40" placeholder="测试 model_id" value={testModel} onChange={(e) => setProbeModelId((prev) => ({ ...prev, [item.id]: e.target.value }))} />
                  {item.capabilities.includes("chat") ? (
                    <Button type="button" size="sm" variant="outline" disabled={!testModel.trim()} onClick={() => void onTest(item.id, { purpose: "chat", model_id: testModel.trim() })}>测对话</Button>
                  ) : null}
                  {item.capabilities.includes("decision") ? (
                    <Button type="button" size="sm" variant="outline" disabled={!testModel.trim()} onClick={() => void onTest(item.id, { purpose: "decision", model_id: testModel.trim() })}>测决策</Button>
                  ) : null}
                  {item.protocol !== "anthropic" && item.capabilities.includes("embedding") ? (
                    <Button type="button" size="sm" variant="outline" disabled={!testModel.trim()} onClick={() => void onTest(item.id, { purpose: "embedding", model_id: testModel.trim(), dimensions: 1536 })}>测嵌入</Button>
                  ) : null}
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`删除 ${item.name}`} onClick={() => void onDelete(item.id)}>
                    <Trash2 className="size-4 text-error" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            );
          })}
          {providers.length === 0 ? <p className="text-subheadline text-text-muted">尚未添加任何模型提供商</p> : null}
        </div>

        <form onSubmit={submitProvider} className="space-y-3 border-t border-border-subtle pt-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input placeholder="名称 (如 DeepSeek)" value={name} onChange={(e) => setName(e.target.value)} required />
            <Select value={protocol} onValueChange={(v) => setProtocol(v as ProviderProtocol)}>
              <SelectTrigger className="w-full"><SelectValue placeholder="协议" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="openai">OpenAI / 兼容</SelectItem>
                <SelectItem value="anthropic">Anthropic</SelectItem>
                <SelectItem value="gemini">Gemini</SelectItem>
              </SelectContent>
            </Select>
            <Input placeholder="Base URL (可选)" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            <Input type="password" placeholder="API Key" value={apiKey} onChange={(e) => setApiKey(e.target.value)} required />
          </div>
          <div className="grid items-center gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input type="number" min={0} step="0.001" placeholder="输入单价 $/1M (可选)" value={inputCost} onChange={(e) => setInputCost(e.target.value)} />
            <Input type="number" min={0} step="0.001" placeholder="输出单价 $/1M (可选)" value={outputCost} onChange={(e) => setOutputCost(e.target.value)} />
            <Input type="number" min={0} step="0.001" placeholder="缓存读单价 $/1M (可选)" value={cacheCost} onChange={(e) => setCacheCost(e.target.value)} />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-caption1 text-text-secondary">
                <label className="flex items-center gap-1.5"><Checkbox checked={chatCap} onChange={setChatCap} ariaLabel="支持对话" /><span>对话</span></label>
                <label className="flex items-center gap-1.5"><Checkbox checked={decisionCap} onChange={setDecisionCap} ariaLabel="支持决策" /><span>决策</span></label>
                {protocol !== "anthropic" ? <label className="flex items-center gap-1.5"><Checkbox checked={embCap} onChange={setEmbCap} ariaLabel="支持嵌入" /><span>嵌入</span></label> : null}
              </div>
              <Button type="submit" size="sm">添加</Button>
            </div>
          </div>
        </form>
      </div>
    </PageCard>
  );
}
