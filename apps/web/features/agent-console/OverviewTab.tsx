"use client";

import { NO_VALUE } from "@shared/lib/use-data-state";
import { PageCard } from "@shared/ui/Card";
import { Skeleton } from "@shared/ui/Skeleton";
import { StatStrip } from "@shared/ui/StatStrip";
import { formatCostUsd } from "@features/agent-console/formatters";
import { OverviewTracesSection } from "@features/agent-console/OverviewTracesSection";
import type { ConsoleOverviewStats, ConsoleRunItem } from "@features/agent-console/types";

export function OverviewTab({
  overview,
  runs,
  loading = false,
}: {
  readonly overview: ConsoleOverviewStats | null;
  readonly runs: ReadonlyArray<ConsoleRunItem>;
  readonly loading?: boolean;
}) {
  const guardrailHits = (overview?.guardrailShortCircuit24h ?? 0) + (overview?.guardrailDegrade24h ?? 0);

  return (
    <div className="space-y-4">
      <PageCard title="24 小时运行概览" subtitle="仅统计脱敏元数据，不展示用户对话正文">
        {loading && !overview ? (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-busy="true">
            <Skeleton variant="rectangular" height={64} />
            <Skeleton variant="rectangular" height={64} />
            <Skeleton variant="rectangular" height={64} />
            <Skeleton variant="rectangular" height={64} />
          </div>
        ) : (
          <StatStrip
            bordered={false}
            columns={4}
            items={[
              {
                key: "runs",
                label: "24h 调用数",
                value: overview ? String(overview.totalRuns24h) : "0",
                detail: overview ? (
                  <span className="num mt-0.5 text-caption1 text-text-muted">
                    活跃会话 {overview.activeSessions}
                  </span>
                ) : null,
                tone: "strain",
              },
              {
                key: "latency",
                label: "平均耗时",
                value: overview && overview.totalRuns24h > 0 ? `${overview.avgLatencyMs} ms` : NO_VALUE,
                detail: overview ? (
                  <span className="num mt-0.5 text-caption1 text-text-muted">
                    总 Tokens {overview.totalTokens24h.toLocaleString()}
                  </span>
                ) : null,
                tone: "sleep",
              },
              {
                key: "guardrail",
                label: "护栏拦截 / 降级",
                value: String(guardrailHits),
                detail: overview ? (
                  <span className="num mt-0.5 text-caption1 text-text-muted">
                    短接 {overview.guardrailShortCircuit24h} · 降级 {overview.guardrailDegrade24h}
                  </span>
                ) : null,
                tone: "warm",
              },
              {
                key: "errors",
                label: "24h 异常数",
                value: overview ? String(overview.errorCount24h) : "0",
                detail: (
                  <span className="num mt-0.5 text-caption1 text-text-muted">
                    今日 {formatCostUsd(overview?.todayCostUsd ?? 0)}
                  </span>
                ),
                tone: "warm",
              },
            ]}
          />
        )}
      </PageCard>

      <OverviewTracesSection runs={runs} />
    </div>
  );
}
