"use client";

import { useState } from "react";
import { Badge } from "@shared/ui/Badge";
import { Button } from "@shared/ui/button";
import { PageCard } from "@shared/ui/Card";
import { EmptyState } from "@shared/ui/EmptyState";
import { Skeleton } from "@shared/ui/Skeleton";
import { JOB_MODE_LABEL } from "@features/agent-console/formatters";
import { InboundEventsSection } from "@features/agent-console/InboundEventsSection";
import { QueueRunsSection } from "@features/agent-console/QueueRunsSection";
import type {
  ConsoleInboundEvent,
  ConsoleJobItem,
  ConsoleQueueRunItem,
} from "@features/agent-console/types";

const TRIGGERABLE_JOBS = new Set(["hitl-reconciler", "horizon-evaluator", "eval-sampler", "event-purger"]);

export function JobsEventsTab({
  jobs,
  events,
  queueRuns = [],
  loading = false,
  onTriggerJob,
  onRetryJob,
  onReplayEvent,
}: {
  readonly jobs: ReadonlyArray<ConsoleJobItem>;
  readonly events: ReadonlyArray<ConsoleInboundEvent>;
  readonly queueRuns?: ReadonlyArray<ConsoleQueueRunItem>;
  readonly loading?: boolean;
  readonly onTriggerJob?: (jobName: string) => Promise<void>;
  readonly onRetryJob?: (jobId: string) => Promise<void>;
  readonly onReplayEvent?: (eventId: string) => Promise<void>;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const runAction = async (key: string, fn: (() => Promise<void>) | undefined) => {
    if (!fn) return;
    setBusyKey(key);
    await fn();
    setBusyKey(null);
  };

  return (
    <div className="space-y-4">
      <PageCard title="作业目录与后台调度" subtitle="支持周期巡检、HITL 对账与自动抽样评测的手动触发">
        {loading && jobs.length === 0 ? (
          <Skeleton variant="rectangular" height={120} />
        ) : jobs.length === 0 ? (
          <EmptyState variant="inline" title="暂无后台作业目录" />
        ) : (
          <div className="divide-y divide-border-subtle">
            {jobs.map((job) => (
              <div
                key={job.key}
                className="flex flex-col gap-2.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-subheadline font-semibold text-text-primary">{job.label}</p>
                    <Badge variant={job.status === "active" ? "success" : "neutral"} dot>
                      {JOB_MODE_LABEL[job.mode] ?? job.mode}
                    </Badge>
                  </div>
                  <p className="text-caption1 text-text-secondary">{job.description}</p>
                </div>
                {TRIGGERABLE_JOBS.has(job.key) && onTriggerJob ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyKey === job.key}
                    className="w-full shrink-0 sm:w-auto"
                    onClick={() => void runAction(job.key, () => onTriggerJob(job.key))}
                  >
                    手动触发
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </PageCard>

      <QueueRunsSection
        queueRuns={queueRuns}
        busyKey={busyKey}
        onRetryHandlerExists={Boolean(onRetryJob)}
        onRetry={(id) => void runAction(id, onRetryJob ? () => onRetryJob(id) : undefined)}
      />

      <InboundEventsSection
        events={events}
        busyKey={busyKey}
        onReplayHandlerExists={Boolean(onReplayEvent)}
        onReplay={(eventId) => void runAction(eventId, onReplayEvent ? () => onReplayEvent(eventId) : undefined)}
      />
    </div>
  );
}
