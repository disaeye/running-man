"use client";

import { useMemo, useState } from "react";
import { Activity, ChevronRight } from "lucide-react";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { DataTable, type DataColumn } from "@shared/ui/DataTable";
import { EmptyState } from "@shared/ui/EmptyState";
import {
  formatCostUsd,
  formatShortTime,
  ROUTE_KIND_LABEL,
  RUN_STATUS_META,
} from "@features/agent-console/formatters";
import { RunDetailDialog } from "@features/agent-console/RunDetailDialog";
import type { ConsoleRunItem } from "@features/agent-console/types";

type TraceFilter = "all" | "errors" | "guardrail";

function isErrorRun(run: ConsoleRunItem): boolean {
  return run.status === "failed" || Boolean(run.error_code);
}

function isGuardrailRun(run: ConsoleRunItem): boolean {
  return Boolean(run.guardrail_category) || run.status === "short_circuited" || run.status === "blocked";
}

function buildColumns(onSelect: (run: ConsoleRunItem) => void): ReadonlyArray<DataColumn<ConsoleRunItem>> {
  return [
    {
      key: "status",
      header: "状态",
      sortValue: (row) => RUN_STATUS_META[row.status].label,
      render: (row) => {
        const meta = RUN_STATUS_META[row.status];
        return <Badge dot variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      key: "model",
      header: "模型与工具",
      sortValue: (row) => row.model_id ?? row.route_kind,
      render: (row) => {
        const routeLabel = ROUTE_KIND_LABEL[row.route_kind] ?? row.route_kind;
        const primary = row.provider_name
          ? `${row.provider_name} / ${row.model_id ?? routeLabel}`
          : (row.model_id ?? routeLabel);
        return (
          <div className="min-w-0 max-w-64 space-y-0.5">
            <p className="truncate font-medium text-text-primary">{primary}</p>
            <p className="truncate text-caption1 text-text-muted">
              {routeLabel}
              {row.guardrail_category ? ` · 护栏 ${row.guardrail_category}` : ""}
              {row.tool_names.length > 0 ? ` · ${row.tool_names.join(", ")}` : " · 纯推理"}
            </p>
          </div>
        );
      },
    },
    {
      key: "latency",
      header: "耗时",
      align: "right",
      sortValue: (row) => row.latency_ms ?? -1,
      render: (row) => (
        <span className="num whitespace-nowrap text-text-secondary">
          {row.latency_ms != null ? `${row.latency_ms} ms` : NO_VALUE}
        </span>
      ),
    },
    {
      key: "cost",
      header: "用量 / 费用",
      align: "right",
      sortValue: (row) => row.cost_usd ?? 0,
      render: (row) => (
        <div className="num whitespace-nowrap text-right">
          <p className="font-medium text-text-primary">{formatCostUsd(row.cost_usd)}</p>
          <p className="text-caption1 text-text-muted">{row.input_tokens + row.output_tokens} tok</p>
        </div>
      ),
    },
    {
      key: "started_at",
      header: "时间",
      align: "right",
      sortValue: (row) => row.started_at,
      render: (row) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(row);
          }}
          aria-label={`查看 ${row.model_id ?? row.route_kind} 详情`}
          className="focus-ring inline-flex min-h-10 items-center gap-1 rounded-lg px-1.5 text-caption1 text-text-muted hover:bg-surface-overlay hover:text-text-primary"
        >
          <span className="num whitespace-nowrap">{formatShortTime(row.started_at)}</span>
          <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
        </button>
      ),
    },
  ];
}

export function OverviewTracesSection({
  runs,
}: {
  readonly runs: ReadonlyArray<ConsoleRunItem>;
}) {
  const [filter, setFilter] = useState<TraceFilter>("all");
  const [selectedRun, setSelectedRun] = useState<ConsoleRunItem | null>(null);

  const errorRunCount = useMemo(() => runs.filter(isErrorRun).length, [runs]);
  const guardrailRunCount = useMemo(() => runs.filter(isGuardrailRun).length, [runs]);

  const visibleRuns = useMemo(() => {
    if (filter === "errors") return runs.filter(isErrorRun);
    if (filter === "guardrail") return runs.filter(isGuardrailRun);
    return runs;
  }, [runs, filter]);

  const columns = useMemo(() => buildColumns(setSelectedRun), []);

  const filterButtons: ReadonlyArray<{ readonly key: TraceFilter; readonly label: string; readonly count: number }> = [
    { key: "all", label: "全部", count: runs.length },
    { key: "errors", label: "异常", count: errorRunCount },
    { key: "guardrail", label: "护栏触发", count: guardrailRunCount },
  ];

  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h2 className="text-callout font-semibold text-text-primary">最近执行轨迹</h2>
          <p className="text-caption1 text-text-muted">按时间倒序展示最近 30 条只读轨迹，点击查看 Trace 与报错详情</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {filterButtons.map((opt) => (
            <Button
              key={opt.key}
              type="button"
              size="sm"
              variant={filter === opt.key ? "default" : "outline"}
              onClick={() => setFilter(opt.key)}
            >
              {opt.label} ({opt.count})
            </Button>
          ))}
        </div>
      </div>

      <DataTable
        rows={visibleRuns}
        rowKey={(row) => row.id}
        columns={[...columns]}
        initialSortKey="started_at"
        initialSortDir="desc"
        onRowClick={setSelectedRun}
        renderMobileRow={(run) => {
          const meta = RUN_STATUS_META[run.status];
          const routeLabel = ROUTE_KIND_LABEL[run.route_kind] ?? run.route_kind;
          const title = run.provider_name
            ? `${run.provider_name}/${run.model_id ?? routeLabel}`
            : (run.model_id ?? routeLabel);
          return (
            <button
              type="button"
              onClick={() => setSelectedRun(run)}
              className="focus-ring tactile flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge dot variant={meta.variant}>{meta.label}</Badge>
                  <span className="truncate text-subheadline font-medium text-text-primary">{title}</span>
                </div>
                <div className="num flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-caption1 text-text-muted">
                  <span>{formatShortTime(run.started_at)}</span>
                  <span>{run.latency_ms != null ? `${run.latency_ms} ms` : NO_VALUE}</span>
                  <span>{run.input_tokens + run.output_tokens} tok</span>
                  <span>{formatCostUsd(run.cost_usd)}</span>
                </div>
                {run.guardrail_category ? (
                  <p className="truncate text-caption1 font-medium text-domain-warm">
                    安全策略: {run.guardrail_category}
                  </p>
                ) : run.error_summary ? (
                  <p className="truncate text-caption1 text-error">{run.error_summary}</p>
                ) : null}
              </div>
              <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            </button>
          );
        }}
        empty={
          <PageCard>
            <EmptyState
              variant="inline"
              icon={<Activity aria-hidden="true" />}
              title="暂无运行轨迹记录"
              description={filter === "all" ? "当用户发起对话或后台触发任务后，脱敏执行摘要会显示在这里。" : "当前筛选条件下没有匹配的运行轨迹。"}
            />
          </PageCard>
        }
      />

      <RunDetailDialog
        run={selectedRun}
        open={selectedRun !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedRun(null);
        }}
      />
    </section>
  );
}
