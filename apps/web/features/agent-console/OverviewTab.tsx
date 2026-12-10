"use client";

import { Badge } from "@shared/ui/Badge";
import { PageCard } from "@shared/ui/Card";
import { StatStrip } from "@shared/ui/StatStrip";
import type { ConsoleOverviewStats, ConsoleRunItem } from "@features/agent-console/types";

function runStatusVariant(status: ConsoleRunItem["status"]): "success" | "error" | "warning" | "info" | "neutral" {
  if (status === "completed" || status === "produced") return "success";
  if (status === "failed") return "error";
  if (status === "short_circuited" || status === "aborted" || status === "blocked" || status === "cancelled") {
    return "warning";
  }
  return "info";
}

export function OverviewTab({
  overview,
  runs,
}: {
  readonly overview: ConsoleOverviewStats | null;
  readonly runs: ReadonlyArray<ConsoleRunItem>;
}) {
  const guardrailHits = (overview?.guardrailShortCircuit24h ?? 0) + (overview?.guardrailDegrade24h ?? 0);

  return (
    <div className="space-y-4">
      <PageCard title="24 小时运行概览" subtitle="仅统计脱敏元数据，不展示用户对话正文">
        <StatStrip
          emphasis
          columns={6}
          items={[
            { key: "runs", label: "24h 调用数", value: overview ? String(overview.totalRuns24h) : "0", tone: "strain" },
            { key: "sessions", label: "活跃会话", value: overview ? String(overview.activeSessions) : "0", tone: "recovery" },
            { key: "latency", label: "平均耗时", value: overview ? `${overview.avgLatencyMs} ms` : "0 ms", tone: "sleep" },
            { key: "cost", label: "今日费用", value: overview ? `$${overview.todayCostUsd.toFixed(4)}` : "$0.0000", tone: "neutral" },
            { key: "guardrail", label: "护栏拦截/降级", value: String(guardrailHits), tone: "warm" },
            { key: "errors", label: "24h 异常数", value: overview ? String(overview.errorCount24h) : "0", tone: "warm" },
          ]}
        />
      </PageCard>

      <PageCard title="最近执行轨迹" subtitle="按时间倒序展示最近 30 条只读轨迹">
        {runs.length === 0 ? (
          <p className="text-subheadline text-text-muted">暂无运行轨迹记录</p>
        ) : (
          <div className="space-y-2">
            {runs.map((run) => (
              <div
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-subtle px-3.5 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge dot variant={runStatusVariant(run.status)}>
                      {run.status}
                    </Badge>
                    <span className="text-subheadline font-medium text-text-primary">
                      {run.provider_name ?? "guardrail"}/{run.model_id ?? run.route_kind}
                    </span>
                    {run.guardrail_category ? (
                      <span className="text-caption1 text-domain-warm">
                        安全策略: {run.guardrail_category}
                      </span>
                    ) : null}
                    {run.tool_names.length > 0 ? (
                      <span className="text-caption1 text-text-muted">
                        工具: {run.tool_names.join(", ")}
                      </span>
                    ) : null}
                  </div>
                  <p className="num text-caption1 text-text-muted">
                    {new Date(run.started_at).toLocaleString()} · trace {run.trace_id ?? "no-op"}
                    {run.error_summary ? ` · ${run.error_summary}` : ""}
                  </p>
                </div>
                <div className="num flex items-center gap-3 text-caption1 text-text-secondary">
                  <span>{run.latency_ms ?? 0} ms</span>
                  <span>{run.input_tokens + run.output_tokens} tok</span>
                  <span>${(run.cost_usd ?? 0).toFixed(4)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </PageCard>
    </div>
  );
}
