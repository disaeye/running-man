"use client";

import { Clock } from "lucide-react";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { DataTable, type DataColumn } from "@shared/ui/DataTable";
import { EmptyState } from "@shared/ui/EmptyState";
import {
  formatShortId,
  formatShortTime,
  QUEUE_STATUS_META,
} from "@features/agent-console/formatters";
import type { ConsoleQueueRunItem } from "@features/agent-console/types";

interface QueueRunsSectionProps {
  readonly queueRuns: ReadonlyArray<ConsoleQueueRunItem>;
  readonly busyKey: string | null;
  readonly onRetry: (jobId: string) => void;
  readonly onRetryHandlerExists: boolean;
}

export function QueueRunsSection({
  queueRuns,
  busyKey,
  onRetry,
  onRetryHandlerExists,
}: QueueRunsSectionProps) {
  const columns: ReadonlyArray<DataColumn<ConsoleQueueRunItem>> = [
    {
      key: "job_name",
      header: "作业名",
      sortValue: (row) => row.job_name,
      render: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-text-primary">{row.job_name}</p>
          <p className="num text-caption1 text-text-muted">{formatShortId(row.id)}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "状态",
      sortValue: (row) => QUEUE_STATUS_META[row.status].label,
      render: (row) => {
        const meta = QUEUE_STATUS_META[row.status];
        return <Badge dot variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      key: "attempts",
      header: "重试次数",
      align: "right",
      sortValue: (row) => row.attempts,
      render: (row) => <span className="num">{row.attempts}/{row.max_attempts}</span>,
    },
    {
      key: "last_error",
      header: "错误信息",
      render: (row) => (
        <span className={row.last_error ? "block max-w-64 truncate text-caption1 text-error" : "text-caption1 text-text-muted"}>
          {row.last_error ?? NO_VALUE}
        </span>
      ),
    },
    {
      key: "updated_at",
      header: "更新时间",
      align: "right",
      sortValue: (row) => row.updated_at,
      render: (row) => <span className="num whitespace-nowrap text-caption1 text-text-muted">{formatShortTime(row.updated_at)}</span>,
    },
    {
      key: "action",
      header: "操作",
      align: "right",
      render: (row) =>
        (row.status === "failed" || row.status === "cancelled") && onRetryHandlerExists ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busyKey === row.id}
            onClick={() => onRetry(row.id)}
          >
            重试
          </Button>
        ) : (
          <span className="text-caption1 text-text-muted">{NO_VALUE}</span>
        ),
    },
  ];

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-callout font-semibold text-text-primary">后台队列执行与死信重试</h2>
        <p className="text-caption1 text-text-muted">展示最近后台任务状态，失败或取消任务支持一键重新入队</p>
      </div>
      <DataTable
        rows={queueRuns}
        rowKey={(row) => row.id}
        columns={[...columns]}
        initialSortKey="updated_at"
        initialSortDir="desc"
        renderMobileRow={(run) => {
          const meta = QUEUE_STATUS_META[run.status];
          return (
            <div className="space-y-2 px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-subheadline font-semibold text-text-primary">{run.job_name}</p>
                    <Badge dot variant={meta.variant}>{meta.label}</Badge>
                  </div>
                  <p className="num text-caption1 text-text-muted">
                    {formatShortId(run.id)} · 尝试 {run.attempts}/{run.max_attempts} · {formatShortTime(run.updated_at)}
                  </p>
                </div>
                {(run.status === "failed" || run.status === "cancelled") && onRetryHandlerExists ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyKey === run.id}
                    onClick={() => onRetry(run.id)}
                  >
                    重试
                  </Button>
                ) : null}
              </div>
              {run.last_error ? (
                <p className="break-words text-caption1 text-error">{run.last_error}</p>
              ) : null}
            </div>
          );
        }}
        empty={
          <PageCard>
            <EmptyState
              variant="inline"
              icon={<Clock aria-hidden="true" />}
              title="暂无后台队列运行记录"
              description="周期巡检或手动触发任务入队后，执行与重试记录会展示在这里。"
            />
          </PageCard>
        }
      />
    </section>
  );
}
