"use client";

import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import type {
  ConsoleInboundEvent,
  ConsoleJobItem,
  ConsoleQueueRunItem,
} from "@features/agent-console/types";

const TRIGGERABLE_JOBS = new Set(["hitl-reconciler", "horizon-evaluator", "eval-sampler", "event-purger"]);

function eventVariant(status: ConsoleInboundEvent["status"]): "success" | "error" | "info" | "neutral" {
  if (status === "processed") return "success";
  if (status === "failed") return "error";
  if (status === "received") return "info";
  return "neutral";
}

function queueVariant(status: ConsoleQueueRunItem["status"]): "success" | "error" | "warning" | "info" | "neutral" {
  if (status === "completed") return "success";
  if (status === "failed") return "error";
  if (status === "cancelled") return "warning";
  if (status === "running") return "info";
  return "neutral";
}

export function JobsEventsTab({
  jobs,
  events,
  queueRuns = [],
  onTriggerJob,
  onRetryJob,
  onReplayEvent,
}: {
  readonly jobs: ReadonlyArray<ConsoleJobItem>;
  readonly events: ReadonlyArray<ConsoleInboundEvent>;
  readonly queueRuns?: ReadonlyArray<ConsoleQueueRunItem>;
  readonly onTriggerJob?: (jobName: string) => Promise<void>;
  readonly onRetryJob?: (jobId: string) => Promise<void>;
  readonly onReplayEvent?: (eventId: string) => Promise<void>;
}) {
  return (
    <div className="space-y-4">
      <PageCard title="作业目录与后台调度" subtitle="支持周期巡检、HITL 对账与自动抽样评测的手动触发">
        <div className="space-y-2">
          {jobs.map((job) => (
            <div
              key={job.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5"
            >
              <div className="space-y-0.5">
                <p className="text-subheadline font-semibold text-text-primary">{job.label}</p>
                <p className="text-caption1 text-text-secondary">{job.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={job.status === "active" ? "success" : "neutral"} dot>
                  {job.mode}
                </Badge>
                {TRIGGERABLE_JOBS.has(job.key) && onTriggerJob ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => void onTriggerJob(job.key)}>
                    手动触发
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </PageCard>

      <PageCard title="后台队列执行与死信重试" subtitle="展示最近后台任务状态，失败或取消任务支持一键重新入队">
        {queueRuns.length === 0 ? (
          <p className="text-subheadline text-text-muted">暂无后台队列运行记录</p>
        ) : (
          <div className="space-y-2">
            {queueRuns.map((run) => (
              <div
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5"
              >
                <div className="space-y-0.5">
                  <p className="text-subheadline font-medium text-text-primary">{run.job_name}</p>
                  <p className="num text-caption1 text-text-muted">
                    {run.id} · 尝试 {run.attempts}/{run.max_attempts}
                    {run.last_error ? ` · ${run.last_error}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge dot variant={queueVariant(run.status)}>
                    {run.status}
                  </Badge>
                  {(run.status === "failed" || run.status === "cancelled") && onRetryJob ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => void onRetryJob(run.id)}>
                      重试
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </PageCard>

      <PageCard title="入站领域事件日志" subtitle="来自 Python Outbox 与 Horizon 的事件投递状态；下游作业终态失败请使用上方队列「重试」，不靠重投相同事件新建作业">
        {events.length === 0 ? (
          <p className="text-subheadline text-text-muted">暂无入站领域事件记录</p>
        ) : (
          <div className="space-y-2">
            {events.map((ev) => (
              <div
                key={ev.event_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5"
              >
                <div className="space-y-0.5">
                  <p className="text-subheadline font-medium text-text-primary">{ev.event_type}</p>
                  <p className="num text-caption1 text-text-muted">
                    {ev.event_id} · subject {ev.subject_id}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="num text-caption1 text-text-muted">
                    {new Date(ev.received_at).toLocaleString()}
                  </span>
                  <Badge dot variant={eventVariant(ev.status)}>
                    {ev.status}
                  </Badge>
                  {ev.status === "failed" && onReplayEvent ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => void onReplayEvent(ev.event_id)}>
                      重投事件
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </PageCard>
    </div>
  );
}
