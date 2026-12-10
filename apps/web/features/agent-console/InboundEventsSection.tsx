"use client";

import { Inbox } from "lucide-react";
import { NO_VALUE } from "@shared/lib/use-data-state";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { DataTable, type DataColumn } from "@shared/ui/DataTable";
import { EmptyState } from "@shared/ui/EmptyState";
import {
  EVENT_STATUS_META,
  EVENT_TYPE_LABEL,
  formatShortId,
  formatShortTime,
} from "@features/agent-console/formatters";
import type { ConsoleInboundEvent } from "@features/agent-console/types";

interface InboundEventsSectionProps {
  readonly events: ReadonlyArray<ConsoleInboundEvent>;
  readonly busyKey: string | null;
  readonly onReplay: (eventId: string) => void;
  readonly onReplayHandlerExists: boolean;
}

export function InboundEventsSection({
  events,
  busyKey,
  onReplay,
  onReplayHandlerExists,
}: InboundEventsSectionProps) {
  const columns: ReadonlyArray<DataColumn<ConsoleInboundEvent>> = [
    {
      key: "event_type",
      header: "事件类型",
      sortValue: (row) => row.event_type,
      render: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-text-primary">{EVENT_TYPE_LABEL[row.event_type] ?? row.event_type}</p>
          <p className="num truncate text-caption1 text-text-muted">{row.event_type}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "状态",
      sortValue: (row) => EVENT_STATUS_META[row.status].label,
      render: (row) => {
        const meta = EVENT_STATUS_META[row.status];
        return <Badge dot variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      key: "subject",
      header: "事件 / 主体",
      render: (row) => (
        <span className="num text-caption1 text-text-secondary">
          {formatShortId(row.event_id)} · {formatShortId(row.subject_id)}
        </span>
      ),
    },
    {
      key: "received_at",
      header: "接收时间",
      align: "right",
      sortValue: (row) => row.received_at,
      render: (row) => <span className="num whitespace-nowrap text-caption1 text-text-muted">{formatShortTime(row.received_at)}</span>,
    },
    {
      key: "action",
      header: "操作",
      align: "right",
      render: (row) =>
        row.status === "failed" && onReplayHandlerExists ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busyKey === row.event_id}
            onClick={() => onReplay(row.event_id)}
          >
            重投事件
          </Button>
        ) : (
          <span className="text-caption1 text-text-muted">{NO_VALUE}</span>
        ),
    },
  ];

  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-callout font-semibold text-text-primary">入站领域事件日志</h2>
        <p className="text-caption1 text-text-muted">
          来自 Python Outbox 与 Horizon 的事件投递状态；下游作业失败请使用上方队列「重试」，不靠重投相同事件新建作业
        </p>
      </div>
      <DataTable
        rows={events}
        rowKey={(row) => row.event_id}
        columns={[...columns]}
        initialSortKey="received_at"
        initialSortDir="desc"
        renderMobileRow={(ev) => {
          const meta = EVENT_STATUS_META[ev.status];
          return (
            <div className="flex items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-subheadline font-semibold text-text-primary">
                    {EVENT_TYPE_LABEL[ev.event_type] ?? ev.event_type}
                  </p>
                  <Badge dot variant={meta.variant}>{meta.label}</Badge>
                </div>
                <p className="num truncate text-caption1 text-text-muted">
                  {formatShortId(ev.event_id)} · 主体 {formatShortId(ev.subject_id)} · {formatShortTime(ev.received_at)}
                </p>
              </div>
              {ev.status === "failed" && onReplayHandlerExists ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyKey === ev.event_id}
                  onClick={() => onReplay(ev.event_id)}
                >
                  重投事件
                </Button>
              ) : null}
            </div>
          );
        }}
        empty={
          <PageCard>
            <EmptyState
              variant="inline"
              icon={<Inbox aria-hidden="true" />}
              title="暂无入站领域事件记录"
              description="训练同步、课表提交或时间窗口事件到达后会实时记录在此。"
            />
          </PageCard>
        }
      />
    </section>
  );
}
