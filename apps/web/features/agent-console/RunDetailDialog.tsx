"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@shared/ui/dialog";
import { InsetBlock } from "@shared/ui/InsetBlock";
import {
  formatCostUsd,
  formatFullTime,
  ROUTE_KIND_LABEL,
  RUN_STATUS_META,
} from "@features/agent-console/formatters";
import type { ConsoleRunItem } from "@features/agent-console/types";

interface RunDetailDialogProps {
  readonly run: ConsoleRunItem | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

const TRIGGER_LABEL: Record<ConsoleRunItem["trigger_type"], string> = {
  chat: "对话请求",
  event: "领域事件",
  job: "后台作业",
};

export function RunDetailDialog({ run, open, onOpenChange }: RunDetailDialogProps) {
  const [copied, setCopied] = useState(false);

  if (!run) return null;

  const statusMeta = RUN_STATUS_META[run.status];
  const routeLabel = ROUTE_KIND_LABEL[run.route_kind] ?? run.route_kind;
  const modelLabel = run.provider_name
    ? `${run.provider_name} / ${run.model_id ?? routeLabel}`
    : (run.model_id ?? routeLabel);

  const handleCopyTrace = () => {
    if (!run.trace_id || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(run.trace_id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent mobileSheet>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge dot variant={statusMeta.variant}>
              {statusMeta.label}
            </Badge>
            <Badge variant="neutral">{TRIGGER_LABEL[run.trigger_type]}</Badge>
          </div>
          <DialogTitle className="mt-1">{modelLabel}</DialogTitle>
          <DialogDescription className="num">
            {routeLabel} · {formatFullTime(run.started_at)}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 rounded-xl bg-surface-subtle p-3 sm:grid-cols-3">
          <div className="min-w-0">
            <p className="text-caption1 text-text-muted">执行耗时</p>
            <p className="num text-subheadline font-semibold text-text-primary">
              {run.latency_ms != null ? `${run.latency_ms} ms` : NO_VALUE}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-caption1 text-text-muted">Tokens (入/出)</p>
            <p className="num text-subheadline font-semibold text-text-primary">
              {run.input_tokens} / {run.output_tokens}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-caption1 text-text-muted">估算费用</p>
            <p className="num text-subheadline font-semibold text-text-primary">
              {formatCostUsd(run.cost_usd)}
            </p>
          </div>
        </div>

        {run.guardrail_category || run.guardrail_action ? (
          <InsetBlock tone="warn" className="space-y-1 text-caption1">
            <p className="font-semibold text-domain-warm">安全护栏触发记录</p>
            <p className="text-text-secondary">
              策略动作：{run.guardrail_action ?? NO_VALUE} · 分类：{run.guardrail_category ?? NO_VALUE}
            </p>
          </InsetBlock>
        ) : null}

        {run.tool_names.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-caption1 font-medium text-text-secondary">工具调用记录</p>
            <div className="flex flex-wrap gap-1.5">
              {run.tool_names.map((tool) => (
                <Badge key={tool} variant="neutral">
                  {tool}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption1 font-medium text-text-secondary">Trace ID</span>
            {run.trace_id ? (
              <Button type="button" size="xs" variant="ghost" onClick={handleCopyTrace}>
                {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                <span>{copied ? "已复制" : "复制"}</span>
              </Button>
            ) : null}
          </div>
          <p className="num break-all rounded-lg bg-surface-subtle px-3 py-2 text-caption1 text-text-secondary">
            {run.trace_id ?? "未启用外部 OTel 上报 (no-op)"}
          </p>
        </div>

        {run.error_code || run.error_summary ? (
          <InsetBlock tone="warn" className="space-y-1 text-caption1">
            <p className="font-semibold text-error">
              错误详情{run.error_code ? ` (${run.error_code})` : ""}
            </p>
            <p className="break-words text-text-secondary">{run.error_summary ?? NO_VALUE}</p>
          </InsetBlock>
        ) : null}

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
