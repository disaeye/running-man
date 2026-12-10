"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@shared/ui/button";
import { Checkbox } from "@shared/ui/Checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@shared/ui/dialog";
import { Input } from "@shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/ui/select";
import type {
  ConsoleProviderItem,
  ModelCapability,
  ProviderProtocol,
} from "@features/agent-console/types";
import type { ProviderDraftInput } from "@features/agent-console/useAgentConsole";

interface ProviderFormDialogProps {
  readonly open: boolean;
  readonly initialProvider: ConsoleProviderItem | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSave: (draft: ProviderDraftInput) => Promise<boolean>;
}

function parseOptionalRate(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function ProviderFormDialog({
  open,
  initialProvider,
  onOpenChange,
  onSave,
}: ProviderFormDialogProps) {
  const isEdit = initialProvider !== null;
  const [name, setName] = useState(initialProvider?.name ?? "");
  const [protocol, setProtocol] = useState<ProviderProtocol>(initialProvider?.protocol ?? "openai");
  const [baseUrl, setBaseUrl] = useState(initialProvider?.base_url ?? "");
  const [apiKey, setApiKey] = useState("");
  const [inputCost, setInputCost] = useState(
    initialProvider?.input_cost_per_mtok != null ? String(initialProvider.input_cost_per_mtok) : "",
  );
  const [outputCost, setOutputCost] = useState(
    initialProvider?.output_cost_per_mtok != null ? String(initialProvider.output_cost_per_mtok) : "",
  );
  const [cacheCost, setCacheCost] = useState(
    initialProvider?.cache_read_cost_per_mtok != null ? String(initialProvider.cache_read_cost_per_mtok) : "",
  );
  const [chatCap, setChatCap] = useState(initialProvider ? initialProvider.capabilities.includes("chat") : true);
  const [decisionCap, setDecisionCap] = useState(
    initialProvider ? initialProvider.capabilities.includes("decision") : false,
  );
  const [embCap, setEmbCap] = useState(
    initialProvider ? initialProvider.capabilities.includes("embedding") : false,
  );
  const [submitting, setSubmitting] = useState(false);

  const capsCount =
    (chatCap ? 1 : 0) + (decisionCap ? 1 : 0) + (embCap && protocol !== "anthropic" ? 1 : 0);
  const canSubmit = Boolean(name.trim() && (isEdit || apiKey.trim()) && capsCount > 0 && !submitting);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const capabilities: ModelCapability[] = [];
    if (chatCap) capabilities.push("chat");
    if (decisionCap) capabilities.push("decision");
    if (embCap && protocol !== "anthropic") capabilities.push("embedding");
    if (!name.trim() || (!isEdit && !apiKey.trim()) || capabilities.length === 0) return;

    setSubmitting(true);
    const ok = await onSave({
      ...(initialProvider ? { id: initialProvider.id } : {}),
      name: name.trim(),
      protocol,
      base_url: baseUrl.trim(),
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      capabilities,
      input_cost_per_mtok: parseOptionalRate(inputCost),
      output_cost_per_mtok: parseOptionalRate(outputCost),
      cache_read_cost_per_mtok: parseOptionalRate(cacheCost),
    });
    setSubmitting(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent mobileSheet>
        <DialogHeader>
          <DialogTitle>{isEdit ? `编辑提供商 · ${initialProvider.name}` : "添加模型提供商"}</DialogTitle>
          <DialogDescription>
            支持 OpenAI / Anthropic / Gemini 协议；密钥经 AES-256-GCM 加密保存。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>名称</span>
              <Input
                placeholder="如 DeepSeek / OpenAI"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
              <span>接口协议</span>
              <Select value={protocol} onValueChange={(v) => setProtocol(v as ProviderProtocol)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="协议" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="openai">OpenAI / 兼容</SelectItem>
                  <SelectItem value="anthropic">Anthropic</SelectItem>
                  <SelectItem value="gemini">Gemini</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
            <span>Base URL（可选，官方默认留空）</span>
            <Input
              placeholder="https://api.example.com/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-caption1 text-text-secondary">
            <span>{isEdit ? "更新 API Key（留空保留原密钥）" : "API Key"}</span>
            <Input
              type="password"
              placeholder={isEdit ? `当前尾号 ${initialProvider.api_key_last4}` : "sk-..."}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required={!isEdit}
            />
          </label>

          <fieldset className="space-y-2">
            <legend className="text-caption1 text-text-secondary">支持能力用途（至少选一项）</legend>
            <div className="flex flex-wrap items-center gap-4 rounded-xl bg-surface-subtle px-3 py-1.5">
              <label className="flex min-h-11 cursor-pointer items-center gap-1.5 text-subheadline text-text-primary lg:min-h-10">
                <Checkbox checked={chatCap} onChange={setChatCap} ariaLabel="支持对话" />
                <span>对话</span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-1.5 text-subheadline text-text-primary lg:min-h-10">
                <Checkbox checked={decisionCap} onChange={setDecisionCap} ariaLabel="支持决策" />
                <span>决策</span>
              </label>
              {protocol !== "anthropic" ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-1.5 text-subheadline text-text-primary lg:min-h-10">
                  <Checkbox checked={embCap} onChange={setEmbCap} ariaLabel="支持嵌入" />
                  <span>嵌入</span>
                </label>
              ) : null}
            </div>
          </fieldset>

          <div className="space-y-2 border-t border-border-subtle pt-3">
            <p className="text-caption1 font-medium text-text-secondary">
              每百万 Token 单价 · USD（可选，用于精确计费与日限额熔断）
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-caption1 text-text-muted">
                <span>输入单价</span>
                <Input
                  type="number"
                  min={0}
                  step="0.001"
                  placeholder="如 0.14"
                  value={inputCost}
                  onChange={(e) => setInputCost(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-caption1 text-text-muted">
                <span>输出单价</span>
                <Input
                  type="number"
                  min={0}
                  step="0.001"
                  placeholder="如 0.28"
                  value={outputCost}
                  onChange={(e) => setOutputCost(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-caption1 text-text-muted">
                <span>缓存读单价</span>
                <Input
                  type="number"
                  min={0}
                  step="0.001"
                  placeholder="可选"
                  value={cacheCost}
                  onChange={(e) => setCacheCost(e.target.value)}
                />
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? "保存中…" : isEdit ? "保存修改" : "添加提供商"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
